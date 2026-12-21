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
 * Forms are Turbo's. `data-sg-remote` on a link, a form or a form's submit
 * button makes a Superglue `remote` instead of a visit or a submission,
 * wherever the Layout puts the `ujs` handlers it gets.
 *
 * restoreStrategy maps onto Turbo's cache: `fromCacheOnly` restores the
 * snapshot, `fromCacheAndRevisitInBackground` restores it and then refreshes
 * with a replace visit, and `revisitOnly` keeps the page out of the cache so
 * Back fetches it.
 */
import React, { ReactNode, useContext } from 'react'
import { flushSync } from 'react-dom'
import { createRoot, hydrateRoot, Root } from 'react-dom/client'
import { Provider as ReduxProvider, useSelector } from 'react-redux'
import { createStore } from '../../store'
import {
  urlToPageKey,
  needsRefresh,
  propsAtParam,
  removePropsAt,
} from '../../utils'
import { saveAndProcessPage } from '../../action_creators'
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
  RemoteProps,
  RootState,
} from '../../types'
import {
  APP_ATTRIBUTE,
  REMOTE_ATTRIBUTE,
  SAVED_PAGE_ATTRIBUTE,
  buildSyntheticEnvelope,
  envelopeScriptIn,
} from './envelope'
import {
  CreateAppArgs,
  CreateAppResult,
  TurboApplicationVisit,
  TurboLayoutProps,
  TurboNavigationContextProps,
  TurboUJSHandlers,
  TurboVisitAction,
} from './types'

export * from './types'
export { ENVELOPE_SCRIPT_ID, REMOTE_ATTRIBUTE } from './envelope'

type WithTitle = { title?: string }

/** A visit's `beforeSave`, waiting for the envelope Turbo renders for it. */
type PendingSave = {
  pageKey: string
  beforeSave?: BeforeSave<any> // eslint-disable-line @typescript-eslint/no-explicit-any
  /** A dig: `props_at` goes on the request only; the graft lands in a copy of `placeholder`. */
  dig?: { propsAt: string; placeholder: string }
}

type RenderElement = (
  currentBody: HTMLElement,
  newBody: HTMLElement
) => void | Promise<void>

type TurboRenderDetail = { newBody: HTMLElement; render: RenderElement }

type TurboVisitDetail = { url: string; action: string }

type TurboFetchRequestDetail = { url: URL }

type Dataset = { [name: string]: string | undefined }

/** What the next body is, as far as Superglue is concerned. */
type BodyKind = 'envelope' | 'snapshot' | 'evictedSnapshot' | 'foreign'

const nextTick = () => new Promise((resolve) => setTimeout(resolve, 0))

/** Without a Layout, `data-sg-remote` works anywhere in the page. */
function DefaultLayout({ children, ujs }: TurboLayoutProps) {
  return (
    <div onClick={ujs.onClick} onSubmit={ujs.onSubmit}>
      {children}
    </div>
  )
}

export function createApp({
  baseUrl,
  mapping,
  cable,
  devTools,
  Turbo,
  Layout = DefaultLayout,
  rootElementId = 'app',
  buildRemote,
}: CreateAppArgs): CreateAppResult {
  const { store, extra } = createStore(devTools)
  extra.config.baseUrl = baseUrl

  let reactRoot: Root | null = null
  let pendingSave: PendingSave | null = null
  /** A page a synthetic envelope named but this store doesn't have, being fetched. */
  let fetchingPageKey: string | null = null

  const currentPageKey = () => store.getState().superglue.currentPageKey
  const locationPageKey = () => urlToPageKey(window.location.href)
  const hasPage = (pageKey: string) => !!store.getState().pages[pageKey]
  const titleFor = (pageKey: string) =>
    (store.getState().pages[pageKey] as WithTitle | undefined)?.title ||
    document.title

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
   * Saves a page response from the server and makes it current. Turbo has
   * changed history already, so the URL is the page key.
   */
  const saveServerPage = (page: PageResponse) => {
    fetchingPageKey = null
    const pageKey = locationPageKey()
    const { assets } = store.getState().superglue
    const hasReceivedPage = assets.length > 0
    const pending = pendingSave?.pageKey === pageKey ? pendingSave : null
    pendingSave = null
    const dig = pending?.dig
    const isGraft = page.action === 'graft'
    const canLandGraft = !!dig && hasPage(dig.placeholder)

    if (hasReceivedPage && needsRefresh(assets, page.assets)) {
      window.location.reload()
    } else if (isGraft && !canLandGraft) {
      // A graft we didn't ask for has no page to land in. The URL is the
      // clean one, so a full load renders the whole page.
      window.location.reload()
    } else {
      if (isGraft && dig && dig.placeholder !== pageKey) {
        store.dispatch(copyPage({ from: dig.placeholder, to: pageKey }))
      }
      const beforeSave = pending?.beforeSave
      store.dispatch(receiveResponse({ pageKey, response: page }))
      store.dispatch(saveAndProcessPage(pageKey, page, { beforeSave }))
      if ('csrfToken' in page && page.csrfToken) {
        store.dispatch(setCSRFToken({ csrfToken: page.csrfToken }))
      }
      activatePage(pageKey)
    }
  }

  /**
   * Makes the page in the envelope Turbo renders the current one, and says
   * whether there is one. A synthetic envelope (navigateTo) only names a page
   * in the store that built it; a web view without that page (Hotwire
   * Native's modal web view) fetches it once Turbo has loaded.
   */
  const saveEnvelope = (script: HTMLScriptElement): boolean => {
    const savedPageKey = script.getAttribute(SAVED_PAGE_ATTRIBUTE)

    if (savedPageKey && hasPage(savedPageKey)) {
      activatePage(savedPageKey)
      return true
    } else if (savedPageKey) {
      fetchingPageKey = savedPageKey
      refreshAfterLoad()
      return false
    } else {
      saveServerPage(JSON.parse(script.textContent || '{}') as PageResponse)
      return true
    }
  }

  /**
   * After a redirect Turbo renders under the requested URL and then replaces
   * it without rendering again; move the page to the URL it ended up at.
   */
  const followRedirectedLocation = () => {
    const pageKey = currentPageKey()
    const locationKey = locationPageKey()
    // A page being fetched isn't a redirect: the current page stays as is.
    const isFetchingLocation = locationKey === fetchingPageKey
    const landedElsewhere =
      !!reactRoot &&
      !isFetchingLocation &&
      pageKey !== locationKey &&
      hasPage(pageKey)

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
        <Layout ujs={ujs}>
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
    // Without the page, React keeps the current one until it's fetched.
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
      mount(newBody)
    } else if (saveEnvelope(script as HTMLScriptElement)) {
      mount(newBody)
    }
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

  /**
   * Turbo runs one visit or form submission at a time. Another visit
   * starting (a link, Back, a restore after a native screen) means the visit
   * that left a `beforeSave` was replaced.
   */
  const onVisitStarted = (event: Event) => {
    const { url, action } = (event as CustomEvent<TurboVisitDetail>).detail
    const isPendingVisit =
      action !== 'restore' && urlToPageKey(url) === pendingSave?.pageKey

    if (!isPendingVisit) {
      pendingSave = null
    }
  }

  /**
   * Turbo's requests, before they go out:
   *
   * - A form submission's: it replaces the visit that left a `beforeSave`.
   * - A dig's: add props_at so the envelope carries a graft. Turbo reads
   *   `detail.url` back before fetching; it's replaced, not mutated, so the
   *   visit's own location (history, cache) keeps the clean URL.
   *
   * Turbo dispatches a request from its target: a form submission's from
   * its form, a visit's from the document, and frame and prefetch requests
   * from their element.
   */
  const onBeforeFetchRequest = (event: Event) => {
    const detail = (event as CustomEvent<TurboFetchRequestDetail>).detail
    const dig = pendingSave?.dig
    // A form submission's request is dispatched from its form. The
    // submission replaces the visit that left a `beforeSave`.
    const isFormSubmission = event.target instanceof HTMLFormElement
    const isDigRequest =
      !!dig &&
      event.target === document.documentElement &&
      urlToPageKey(detail.url.href) === pendingSave?.pageKey &&
      !detail.url.searchParams.has('props_at')

    if (isFormSubmission) {
      pendingSave = null
    } else if (dig && isDigRequest) {
      const digUrl = new URL(detail.url.href)
      digUrl.searchParams.set('props_at', dig.propsAt)
      detail.url = digUrl
    }
  }

  /**
   * A click Turbo would follow on a `data-sg-remote` link. Turbo skips a
   * click whose default is prevented, and these handlers run (at the React
   * root) before Turbo's listener on the window.
   */
  const isRemoteLinkClick = (
    event: React.MouseEvent<HTMLElement>,
    link: HTMLAnchorElement | null
  ): link is HTMLAnchorElement => {
    const isPlainClick =
      event.button === 0 &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey
    const isFollowable =
      !!link &&
      link.hasAttribute(REMOTE_ATTRIBUTE) &&
      !link.hasAttribute('download') &&
      !link.hasAttribute('target') &&
      link.closest('[data-turbo="false"]') === null &&
      link.origin === new URL(baseUrl).origin

    return !event.defaultPrevented && isPlainClick && isFollowable
  }

  const onClick = (event: React.MouseEvent<HTMLElement>) => {
    const target = event.target as Element
    const link = target.closest<HTMLAnchorElement>('a[href]')

    if (isRemoteLinkClick(event, link)) {
      event.preventDefault()
      void remote(link.href, {
        pageKey: currentPageKey(),
        dataset: { ...link.dataset },
      }).catch(() => undefined)
    }
  }

  const onBeforePrefetch = (event: Event) => {
    const link = event.target as Element

    if (link.hasAttribute(REMOTE_ATTRIBUTE)) {
      event.preventDefault()
    }
  }

  // ---------------------------------------------------------------- visits

  /** Hands Turbo a stored page as a self-contained envelope. */
  const visitStoredPage = (pageKey: string, action: TurboVisitAction) => {
    Turbo.visit(pageKey, {
      action,
      response: {
        statusCode: 200,
        redirected: false,
        responseHTML: buildEnvelopeFor(pageKey),
      },
    })
  }

  const actionFor = (dataset?: Dataset): TurboVisitAction => {
    const isReplace = !!dataset?.sgReplace || dataset?.turboAction === 'replace'
    return isReplace ? 'replace' : 'advance'
  }

  /**
   * A GET, handed to Turbo. It doesn't wait for anything: Turbo (or Hotwire
   * Native) owns the navigation, including its errors. `beforeSave` waits
   * in `pendingSave` for the envelope Turbo renders for this URL.
   */
  const visit: TurboApplicationVisit = (visitPath, options = {}) => {
    const { placeholderKey, beforeSave, dataset } = options
    const placeholder = urlToPageKey(placeholderKey || currentPageKey())
    const propsAt = propsAtParam(visitPath)
    const cleanUrl = new URL(removePropsAt(visitPath), baseUrl).toString()
    const pageKey = urlToPageKey(cleanUrl)
    const isDig = !!propsAt && hasPage(placeholder)

    if (propsAt && !isDig && process.env.NODE_ENV !== 'production') {
      console.warn(
        `[superglue] No placeholder page at ${placeholder}; props_at is ignored and ${pageKey} is visited in full.`
      )
    }

    // The URL Turbo visits (history, cache, native) stays clean; a dig adds
    // props_at to the request only (see onBeforeFetchRequest).
    pendingSave = {
      pageKey,
      beforeSave,
      dig: isDig ? { propsAt, placeholder } : undefined,
    }
    Turbo.visit(cleanUrl, { action: actionFor(dataset) })
  }

  const boundRemote = (remotePath: string, options?: RemoteProps) =>
    webRemote(store, remotePath, options)

  const defaultRemote: ApplicationRemote = (remotePath, options = {}) => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { dataset, ...remoteOptions } = options
    return boundRemote(remotePath, remoteOptions)
  }

  const remote: ApplicationRemote = buildRemote
    ? buildRemote({ remote: boundRemote })
    : defaultRemote

  // Navigation without a request.
  const navigateTo: NavigateTo = (navPath, { action = 'push' } = {}) => {
    const nextPageKey = urlToPageKey(navPath)

    if (action === 'none' || !hasPage(nextPageKey)) {
      return false
    } else {
      visitStoredPage(nextPageKey, action === 'push' ? 'advance' : 'replace')
      return true
    }
  }

  /**
   * `data-sg-remote` forms (on the form or its submitter) become a `remote`.
   * Turbo's own submit listener runs after these handlers and skips events
   * whose default is prevented. Every other form is Turbo's.
   */
  const onSubmit = (event: React.FormEvent<HTMLElement>) => {
    const form = event.target
    if (!(form instanceof HTMLFormElement)) return

    const submitter = (event.nativeEvent as SubmitEvent)
      .submitter as HTMLButtonElement | null
    const isOwnForm =
      !event.defaultPrevented &&
      form.closest('[data-turbo="false"]') === null &&
      new URL(form.action, baseUrl).origin === new URL(baseUrl).origin
    const method = (
      submitter?.getAttribute('formmethod') ||
      form.getAttribute('method') ||
      'GET'
    ).toUpperCase()
    const markedRemote =
      !!submitter?.hasAttribute(REMOTE_ATTRIBUTE) ||
      form.hasAttribute(REMOTE_ATTRIBUTE)
    const action = submitter?.getAttribute('formaction') || form.action
    const wantsRemote = isOwnForm && markedRemote

    if (wantsRemote) {
      event.preventDefault()
      const body = new FormData(form, submitter)
      const pageKey = currentPageKey()
      const dataset = { ...form.dataset, ...submitter?.dataset }
      let request: Promise<unknown>

      if (method === 'GET') {
        const url = new URL(action, baseUrl)
        new URLSearchParams(body as unknown as URLSearchParams).forEach(
          (value, key) => url.searchParams.set(key, value)
        )
        request = remote(url.toString(), { pageKey, dataset })
      } else {
        request = remote(action, { method, body, pageKey, dataset })
      }

      // Like Turbo does for its own forms: no double submits meanwhile.
      const shouldDisable = !!submitter && !submitter.disabled
      if (submitter && shouldDisable) {
        submitter.disabled = true
      }
      void request
        .catch(() => undefined)
        .finally(() => {
          if (submitter && shouldDisable) {
            submitter.disabled = false
          }
        })
    }
  }

  const ujs: TurboUJSHandlers = { onClick, onSubmit }

  function buildEnvelopeFor(pageKey: string): string {
    return buildSyntheticEnvelope({
      head: document.head,
      title: titleFor(pageKey),
      rootElementId,
      pageKey,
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
        value={{
          pageKey,
          search,
          navigateTo,
          copyTo,
          // The context's type is shared with the standalone navigator;
          // useTurboNavigation() reads it with this visit's type.
          visit: visit as unknown as ApplicationVisit,
          remote,
        }}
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
  document.addEventListener('turbo:before-prefetch', onBeforePrefetch)
  document.addEventListener('turbo:visit', onVisitStarted)
  document.addEventListener('turbo:before-fetch-request', onBeforeFetchRequest)

  // A cold load on a Superglue page mounts now; on a plain page, React waits
  // for the first envelope Turbo renders.
  const bootScript = envelopeScriptIn(document.body)
  if (bootScript) {
    store.dispatch(historyChange({ pageKey: locationPageKey() }))
    if (saveEnvelope(bootScript)) {
      mount(document.body)
    }
  }

  const uninstall = () => {
    document.removeEventListener('turbo:before-render', onBeforeRender)
    document.removeEventListener('turbo:load', followRedirectedLocation)
    document.removeEventListener('turbo:before-prefetch', onBeforePrefetch)
    document.removeEventListener('turbo:visit', onVisitStarted)
    document.removeEventListener(
      'turbo:before-fetch-request',
      onBeforeFetchRequest
    )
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
    ujs,
    uninstall,
    isMounted: () => reactRoot !== null,
  }
}

/** The navigation context, typed for the Turbo navigator's `visit`. */
export function useTurboNavigation(): TurboNavigationContextProps {
  return useContext(NavigationContext) as unknown as TurboNavigationContextProps
}
