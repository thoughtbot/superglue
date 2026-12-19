/**
 * The Turbo navigator: Superglue pages and plain Turbo pages in one app.
 *
 * Turbo Drive owns navigation. Every GET (links, GET forms, GET `visit()`,
 * hover prefetch) is a Turbo visit, so Hotwire Native sees each proposal.
 * A Superglue page response is an HTML "envelope": the layout with the page
 * JSON in `<script type="application/json" id="superglue-page">`. Any other
 * HTML page (ERB) is left to Turbo.
 *
 * `turbo:before-render` decides per visit, from the next body and whether
 * React is mounted:
 *
 * | next body              | React mounted          | React not mounted          |
 * |------------------------|------------------------|----------------------------|
 * | envelope               | save JSON, in place    | Turbo swaps, save, mount   |
 * | snapshot, page stored  | activate, in place     | Turbo swaps, hydrate       |
 * | snapshot, page evicted | Turbo swaps, unmount,  | Turbo swaps, refresh visit |
 * |                        | refresh visit          |                            |
 * | anything else          | Turbo swaps, unmount   | Turbo only                 |
 *
 * Non-GET visits and form submits inside the React root are Superglue's own
 * JSON requests: not redirected saves in place; redirected is handed to
 * Turbo as a pre-loaded, self-contained envelope; an HTML answer is handed
 * to Turbo as is. `data-turbo-action="sg:remote"` on links and forms makes a
 * Superglue `remote` instead of a visit.
 *
 * restoreStrategy maps onto Turbo's cache: `fromCacheOnly` restores the
 * snapshot, `fromCacheAndRevisitInBackground` restores it and then refreshes
 * with a replace visit, and `revisitOnly` keeps the page out of the cache so
 * Back fetches it.
 */
import React, { ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { createRoot, hydrateRoot, Root } from 'react-dom/client'
import { Provider as ReduxProvider, useSelector } from 'react-redux'
import { createStore } from '../../store'
import {
  urlToPageKey,
  needsRefresh,
  hasPropsAt,
  removePropsAt,
} from '../../utils'
import { saveAndProcessPage, visit as visitThunk } from '../../action_creators'
import { webRemote } from '../../action_creators/web'
import {
  setActivePage,
  copyPage,
  removePage,
  setCSRFToken,
  receiveResponse,
  historyChange,
} from '../../actions'
import {
  NavigationContext,
  NavigationOutlet,
} from '../../components/Navigation'
import { CableContext, StreamActions } from '../../hooks/useStreamSource'
import {
  ApplicationVisit,
  ApplicationRemote,
  BeforeSave,
  NavigateTo,
  CopyTo,
  PageResponse,
  RootState,
  VisitProps,
  VisitResult,
} from '../../types'
import {
  APP_ATTRIBUTE,
  REMOTE_ACTION,
  SAVED_PAGE_ATTRIBUTE,
  buildSyntheticEnvelope,
  denormalizePage,
  envelopeScriptIn,
} from './envelope'
import {
  CreateAppArgs,
  CreateAppResult,
  TurboVisitAction,
  VisitErrorHandler,
} from './types'

export * from './types'
export { ENVELOPE_SCRIPT_ID, REMOTE_ACTION } from './envelope'

type WithTitle = { title?: string }

/**
 * GET errors reload the URL: the browser shows the server's error page with
 * its real status. Other methods are left to the caller, so a failed submit
 * doesn't resubmit.
 */
const defaultVisitError: VisitErrorHandler = ({ url, method }) => {
  if (method === 'GET') window.location.href = url
}

type PendingVisit = { pageKey: string; beforeSave?: BeforeSave<any> } // eslint-disable-line @typescript-eslint/no-explicit-any

type RenderElement = (
  currentBody: HTMLElement,
  newBody: HTMLElement
) => void | Promise<void>

type TurboRenderDetail = { newBody: HTMLElement; render: RenderElement }

type TurboClickDetail = { url: string; originalEvent: MouseEvent }

type Dataset = { [name: string]: string | undefined }

/** What the next body is, as far as Superglue is concerned. */
type BodyKind = 'envelope' | 'snapshot' | 'evictedSnapshot' | 'foreign'

const nextTick = () => new Promise((resolve) => setTimeout(resolve, 0))

export function createApp({
  baseUrl,
  mapping,
  cable,
  devTools,
  Turbo,
  Layout = React.Fragment,
  rootElementId = 'app',
  onVisitError = defaultVisitError,
}: CreateAppArgs): CreateAppResult {
  const { store, extra } = createStore(devTools)
  extra.config.baseUrl = baseUrl

  let reactRoot: Root | null = null
  let pendingVisit: PendingVisit | null = null

  const currentPageKey = () => store.getState().superglue.currentPageKey
  const locationPageKey = () => urlToPageKey(window.location.href)
  const hasPage = (pageKey: string) => !!store.getState().pages[pageKey]
  const titleFor = (pageKey: string) =>
    (store.getState().pages[pageKey] as WithTitle | undefined)?.title ||
    document.title
  const rootElement = () =>
    reactRoot ? document.getElementById(rootElementId) : null
  const isInsideReactRoot = (element: Element) =>
    !!rootElement()?.contains(element)

  // ---------------------------------------------------------------- pages

  /**
   * Makes a stored page the current one and tells Turbo how to cache it on
   * the way out: pages that revisit stay out of the cache, so Back fetches
   * them; the rest are cached for restores but never shown as previews.
   */
  const activatePage = (pageKey: string) => {
    store.dispatch(setActivePage({ pageKey }))
    const { restoreStrategy } = store.getState().pages[pageKey]
    const restoresFromCache =
      restoreStrategy === 'fromCacheOnly' ||
      restoreStrategy === 'fromCacheAndRevisitInBackground'

    if (restoresFromCache) {
      Turbo.cache.exemptPageFromPreview()
    } else {
      Turbo.cache.exemptPageFromCache()
    }
  }

  /** A refresh visit for the current URL, once the current visit is done. */
  const refreshAfterLoad = () => {
    document.addEventListener(
      'turbo:load',
      () => Turbo.visit(window.location.href, { action: 'replace' }),
      { once: true }
    )
  }

  /** A page restored from Turbo's snapshot. */
  const restorePage = (pageKey: string) => {
    activatePage(pageKey)
    const { restoreStrategy } = store.getState().pages[pageKey]

    if (restoreStrategy !== 'fromCacheOnly') {
      refreshAfterLoad()
    }
  }

  /**
   * Saves the page in an envelope (fetched, or synthetic) and makes it
   * current. Turbo has changed history already, so the URL is the page key.
   */
  const saveEnvelope = (script: HTMLScriptElement) => {
    const savedPageKey = script.getAttribute(SAVED_PAGE_ATTRIBUTE)

    if (savedPageKey && hasPage(savedPageKey)) {
      activatePage(savedPageKey)
    } else {
      const page = JSON.parse(script.textContent || '{}') as PageResponse
      const pageKey = savedPageKey || locationPageKey()
      const { assets } = store.getState().superglue
      const hasReceivedPage = assets.length > 0
      const pending = pendingVisit
      pendingVisit = null
      const beforeSave =
        pending && pending.pageKey === pageKey ? pending.beforeSave : undefined

      if (hasReceivedPage && needsRefresh(assets, page.assets)) {
        window.location.reload()
      } else {
        store.dispatch(receiveResponse({ pageKey, response: page }))
        store.dispatch(saveAndProcessPage(pageKey, page, { beforeSave }))
        if ('csrfToken' in page && page.csrfToken) {
          store.dispatch(setCSRFToken({ csrfToken: page.csrfToken }))
        }
        activatePage(pageKey)
      }
    }
  }

  /**
   * After a redirect Turbo renders under the requested URL and then replaces
   * it without rendering again; move the page to the URL it ended up at.
   */
  const followRedirectedLocation = () => {
    const pageKey = currentPageKey()
    const locationKey = locationPageKey()
    const landedElsewhere =
      !!reactRoot && pageKey !== locationKey && hasPage(pageKey)

    if (landedElsewhere) {
      store.dispatch(copyPage({ from: pageKey, to: locationKey }))
      activatePage(locationKey)
      store.dispatch(removePage({ pageKey }))
    }
  }

  // ---------------------------------------------------------------- React

  function App() {
    return (
      <Provider>
        <Layout>
          <Outlet />
        </Layout>
      </Provider>
    )
  }

  /**
   * Mounts React into a Superglue body: hydrates when the root element has
   * content (a Turbo snapshot of the React DOM, or SSR), else renders
   * synchronously so the empty root is never painted.
   */
  const mount = (body: HTMLElement) => {
    let container = body.querySelector<HTMLElement>(`#${rootElementId}`)
    if (!container) {
      container = document.createElement('div')
      container.id = rootElementId
      body.prepend(container)
    }
    body.setAttribute(APP_ATTRIBUTE, '')
    // Its JSON is in the store now; snapshots shouldn't carry a stale page.
    envelopeScriptIn(body)?.remove()
    const hasContent = container.childNodes.length > 0
    const mode = hasContent ? 'hydrate' : 'create'

    if (hasContent) {
      reactRoot = hydrateRoot(container, <App />)
    } else {
      const root = createRoot(container)
      reactRoot = root
      flushSync(() => root.render(<App />))
    }
    document.dispatchEvent(
      new CustomEvent('superglue:mount', { detail: { mode } })
    )
  }

  /**
   * Turbo clones the outgoing body for its cache on a timer it set before
   * rendering. Unmount after it, so the snapshot keeps the React DOM.
   */
  const unmountAfterSnapshot = () => {
    const root = reactRoot
    reactRoot = null
    setTimeout(() => root?.unmount(), 0)
  }

  // ---------------------------------------------------------------- Turbo

  const classifyBody = (body: HTMLElement): BodyKind => {
    const isSnapshot = body.hasAttribute(APP_ATTRIBUTE)

    if (envelopeScriptIn(body)) {
      return 'envelope'
    } else if (isSnapshot && hasPage(locationPageKey())) {
      return 'snapshot'
    } else if (isSnapshot) {
      return 'evictedSnapshot'
    } else {
      return 'foreign'
    }
  }

  // React is mounted: the Superglue page renders into the live root.
  const renderInPlace = async (kind: BodyKind, newBody: HTMLElement) => {
    // Let Turbo clone the outgoing page for its cache before React changes it.
    await nextTick()
    flushSync(() => {
      if (kind === 'snapshot') {
        restorePage(locationPageKey())
      } else {
        saveEnvelope(envelopeScriptIn(newBody) as HTMLScriptElement)
      }
    })
  }

  // React isn't mounted: Turbo swaps the body in, then React mounts on it.
  const swapAndMount = async (
    kind: BodyKind,
    defaultRender: RenderElement,
    currentBody: HTMLElement,
    newBody: HTMLElement
  ) => {
    const script = envelopeScriptIn(newBody)
    await defaultRender(currentBody, newBody)

    if (kind === 'snapshot') {
      restorePage(locationPageKey())
    } else {
      saveEnvelope(script as HTMLScriptElement)
    }
    mount(newBody)
  }

  const onBeforeRender = (event: Event) => {
    const detail = (event as CustomEvent<TurboRenderDetail>).detail
    const { newBody } = detail
    const defaultRender = detail.render
    const kind = classifyBody(newBody)
    const isMounted = reactRoot !== null
    const isSuperglue = kind === 'envelope' || kind === 'snapshot'

    if (isSuperglue && isMounted) {
      detail.render = () => renderInPlace(kind, newBody)
    } else if (isSuperglue) {
      detail.render = (currentBody, nextBody) =>
        swapAndMount(kind, defaultRender, currentBody, nextBody)
    } else if (isMounted) {
      detail.render = async (currentBody, nextBody) => {
        await defaultRender(currentBody, nextBody)
        unmountAfterSnapshot()
      }
    }

    if (kind === 'evictedSnapshot') {
      // Show the snapshot as it was, then fetch the page.
      refreshAfterLoad()
    }
  }

  const linkWantsRemote = (link: Element) =>
    link.getAttribute('data-turbo-action') === REMOTE_ACTION &&
    isInsideReactRoot(link)

  // `data-turbo-action="sg:remote"` links: a remote, not a visit. Turbo only
  // prevents the click's default when it follows the link, so prevent both.
  const onTurboClick = (event: Event) => {
    const link = event.target as Element
    const { url, originalEvent } = (event as CustomEvent<TurboClickDetail>)
      .detail

    if (linkWantsRemote(link)) {
      event.preventDefault()
      originalEvent.preventDefault()
      void remote(url, {
        pageKey: currentPageKey(),
        dataset: { ...(link as HTMLElement).dataset },
      }).catch(() => undefined)
    }
  }

  const onBeforePrefetch = (event: Event) => {
    if (linkWantsRemote(event.target as Element)) {
      event.preventDefault()
    }
  }

  // ---------------------------------------------------------------- visits

  /** Hands Turbo a stored page as a self-contained envelope. */
  const turboVisit = (pageKey: string, action: TurboVisitAction) =>
    new Promise<void>((resolve) => {
      document.addEventListener('turbo:load', () => resolve(), { once: true })
      Turbo.visit(pageKey, {
        action,
        response: {
          statusCode: 200,
          redirected: false,
          responseHTML: buildEnvelopeFor(pageKey),
        },
      })
    })

  /** A GET navigation: Turbo proposes, then fetches the envelope itself. */
  const turboGet = (url: string, action: TurboVisitAction) =>
    new Promise<VisitResult>((resolve) => {
      document.addEventListener(
        'turbo:load',
        () =>
          resolve({
            hasError: false,
            pageKey: currentPageKey(),
          } as unknown as VisitResult),
        { once: true }
      )
      Turbo.visit(url, { action })
    })

  /** A non-envelope HTML answer to a Superglue request: Turbo renders it. */
  const turboVisitWithHTML = async (
    response: Response,
    action: TurboVisitAction
  ) => {
    const responseHTML = await response.text()
    const url = new URL(urlToPageKey(response.url), baseUrl).toString()

    await new Promise<void>((resolve) => {
      document.addEventListener('turbo:load', () => resolve(), { once: true })
      Turbo.visit(url, {
        action,
        response: {
          statusCode: response.status,
          redirected: response.redirected,
          responseHTML,
        },
      })
    })
  }

  /**
   * An explicit advance/replace wins; otherwise a redirect back to the
   * current URL replaces it, as Turbo does for its own form submissions.
   */
  const visitActionFor = (url: string, dataset?: Dataset): TurboVisitAction => {
    const requested = dataset?.turboAction
    const isSameLocation =
      new URL(url, baseUrl).href === new URL(window.location.href).href

    if (requested === 'advance' || requested === 'replace') {
      return requested
    } else if (dataset?.sgReplace || isSameLocation) {
      return 'replace'
    } else {
      return 'advance'
    }
  }

  const visitWithGet = async (
    visitPath: string,
    options: NonNullable<Parameters<ApplicationVisit>[1]>
  ) => {
    const { placeholderKey, beforeSave, body, dataset } = options
    const placeholder = urlToPageKey(placeholderKey || currentPageKey())
    const isPlaceholderVisit = hasPropsAt(visitPath) && hasPage(placeholder)
    const url = new URL(visitPath, baseUrl)
    if (body instanceof FormData || body instanceof URLSearchParams) {
      new URLSearchParams(body as URLSearchParams).forEach((value, key) =>
        url.searchParams.set(key, value)
      )
    }
    const isReplace = !!dataset?.sgReplace || dataset?.turboAction === 'replace'
    const action = isReplace ? 'replace' : 'advance'

    if (isPlaceholderVisit) {
      // Show the placeholder under the clean URL first (no request until
      // native starts the visit), then graft the subtree with JSON.
      const nextPageKey = urlToPageKey(url.toString())
      if (nextPageKey !== placeholder) {
        store.dispatch(copyPage({ from: placeholder, to: nextPageKey }))
      }
      await turboVisit(nextPageKey, action)
      await webRemote(store, url.toString(), {
        pageKey: nextPageKey,
        beforeSave,
      })
      return { hasError: false, pageKey: nextPageKey } as VisitResult
    } else {
      const cleanUrl = hasPropsAt(visitPath)
        ? removePropsAt(url.toString())
        : url.toString()
      pendingVisit = { pageKey: urlToPageKey(cleanUrl), beforeSave }
      return turboGet(cleanUrl, action)
    }
  }

  const visit: ApplicationVisit = async (visitPath, options = {}) => {
    const method = (options.method || 'GET').toUpperCase()

    if (method === 'GET') {
      return visitWithGet(visitPath, options)
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { dataset, ...visitOptions } = options
    const result = (await store.dispatch(
      visitThunk(visitPath, visitOptions as VisitProps)
    )) as VisitResult & { response?: Response }

    if (result.hasError) {
      const { response } = result
      const contentType = response?.headers.get('content-type') || ''
      const isHTMLAnswer =
        !!response && response.ok && contentType.startsWith('text/html')

      if (isHTMLAnswer) {
        const url = new URL(urlToPageKey(response.url), baseUrl).toString()
        await turboVisitWithHTML(response, visitActionFor(url, dataset))
      } else {
        const url = response?.url || visitPath
        onVisitError({
          url: new URL(urlToPageKey(url), baseUrl).toString(),
          method,
          response,
        })
      }
    } else if (result.needsRefresh) {
      window.location.href = result.pageKey
    } else if (result.redirected) {
      await turboVisit(result.pageKey, visitActionFor(result.pageKey, dataset))
    } else {
      // Saved onto the current page (a 422, a render): no history change.
      document.title = titleFor(result.pageKey)
    }
    return result
  }

  const remote: ApplicationRemote = (remotePath, options = {}) => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { dataset, ...remoteOptions } = options
    return webRemote(store, remotePath, remoteOptions)
  }

  // Navigation without a request.
  const navigateTo: NavigateTo = (navPath, { action = 'push' } = {}) => {
    const nextPageKey = urlToPageKey(navPath)

    if (action === 'none' || !hasPage(nextPageKey)) {
      return false
    } else {
      void turboVisit(nextPageKey, action === 'push' ? 'advance' : 'replace')
      return true
    }
  }

  /**
   * Forms inside the React root: `sg:remote` forms (on the form or its
   * submitter) become a `remote`, other non-GET forms a Superglue visit.
   * Turbo's own submit listener always runs after this one (it re-adds
   * itself on each submit) and skips events whose default is prevented.
   * GET forms and forms on plain pages are left to Turbo.
   */
  const onSubmit = (event: SubmitEvent) => {
    const form = event.target
    if (!(form instanceof HTMLFormElement)) return

    const submitter = event.submitter as HTMLButtonElement | null
    const isOwnForm =
      !event.defaultPrevented &&
      isInsideReactRoot(form) &&
      form.closest('[data-turbo="false"]') === null &&
      new URL(form.action, baseUrl).origin === new URL(baseUrl).origin
    const method = (
      submitter?.getAttribute('formmethod') ||
      form.getAttribute('method') ||
      'GET'
    ).toUpperCase()
    const turboAction =
      submitter?.getAttribute('data-turbo-action') ||
      form.getAttribute('data-turbo-action')
    const action = submitter?.getAttribute('formaction') || form.action
    const wantsRemote = isOwnForm && turboAction === REMOTE_ACTION
    const wantsVisit =
      isOwnForm && !wantsRemote && method !== 'DIALOG' && method !== 'GET'

    if (wantsRemote) {
      event.preventDefault()
      const body = new FormData(form, submitter)
      const pageKey = currentPageKey()

      if (method === 'GET') {
        const url = new URL(action, baseUrl)
        new URLSearchParams(body as unknown as URLSearchParams).forEach(
          (value, key) => url.searchParams.set(key, value)
        )
        void remote(url.toString(), { pageKey }).catch(() => undefined)
      } else {
        void remote(action, { method, body, pageKey }).catch(() => undefined)
      }
    } else if (wantsVisit) {
      event.preventDefault()
      const body = new FormData(form, submitter)
      const dataset = { ...form.dataset, ...submitter?.dataset }
      void visit(action, { method, body, dataset }).catch(() => undefined)
    }
  }

  function buildEnvelopeFor(pageKey: string): string {
    const { pages, fragments } = store.getState()

    return buildSyntheticEnvelope({
      head: document.head,
      title: titleFor(pageKey),
      rootElementId,
      pageKey,
      page: denormalizePage(pages[pageKey], fragments),
    })
  }

  // ---------------------------------------------------------------- boot

  const streamActions = new StreamActions({ store })

  function TurboNavigationProvider({ children }: { children?: ReactNode }) {
    const pageKey = useSelector<RootState, string>(
      (state) => state.superglue.currentPageKey
    )
    const search = useSelector<RootState, RootState['superglue']['search']>(
      (state) => state.superglue.search
    )

    const copyTo: CopyTo = (toPath) => {
      if (urlToPageKey(toPath) !== pageKey) {
        store.dispatch(copyPage({ from: pageKey, to: toPath }))
      }
    }

    return (
      <NavigationContext.Provider
        value={{ pageKey, search, navigateTo, copyTo, visit, remote }}
      >
        {children}
      </NavigationContext.Provider>
    )
  }

  function Provider({ children }: { children?: ReactNode }) {
    return (
      <ReduxProvider store={store}>
        <CableContext.Provider value={{ streamActions, cable: cable ?? null }}>
          <TurboNavigationProvider>{children}</TurboNavigationProvider>
        </CableContext.Provider>
      </ReduxProvider>
    )
  }

  function Outlet() {
    return <NavigationOutlet mapping={mapping} />
  }

  document.addEventListener('turbo:before-render', onBeforeRender)
  document.addEventListener('turbo:load', followRedirectedLocation)
  document.addEventListener('turbo:click', onTurboClick)
  document.addEventListener('turbo:before-prefetch', onBeforePrefetch)
  document.addEventListener('submit', onSubmit)

  // A cold load on a Superglue page mounts now; on a plain page, React waits
  // for the first envelope Turbo renders.
  const bootScript = envelopeScriptIn(document.body)
  if (bootScript) {
    store.dispatch(historyChange({ pageKey: locationPageKey() }))
    saveEnvelope(bootScript)
    mount(document.body)
  }

  const uninstall = () => {
    document.removeEventListener('turbo:before-render', onBeforeRender)
    document.removeEventListener('turbo:load', followRedirectedLocation)
    document.removeEventListener('turbo:click', onTurboClick)
    document.removeEventListener('turbo:before-prefetch', onBeforePrefetch)
    document.removeEventListener('submit', onSubmit)
    reactRoot?.unmount()
    reactRoot = null
  }

  return {
    Provider,
    Outlet,
    store,
    visit,
    remote,
    navigateTo,
    uninstall,
    isMounted: () => reactRoot !== null,
  }
}
