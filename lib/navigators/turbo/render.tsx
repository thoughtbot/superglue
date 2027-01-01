import { ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { createRoot, hydrateRoot, Root } from 'react-dom/client'
import { PageBody } from './envelope'

type RenderElement = (
  currentBody: HTMLElement,
  newBody: HTMLElement
) => void | Promise<void>

type TurboRenderDetail = { newBody: HTMLElement; render: RenderElement }

/** What the next body is, as far as Superglue is concerned. */
type BodyKind = 'envelope' | 'snapshot' | 'evictedSnapshot' | 'turboPage'

const nextTick = () => new Promise((resolve) => setTimeout(resolve, 0))

/** The page handling the renderer calls on, from createApp. */
export type RendererPages = {
  hasPage: (pageKey: string) => boolean
  locationPageKey: () => string
  restorePage: (pageKey: string) => void
  saveEnvelope: (body: PageBody) => boolean
  refreshAfterLoad: () => void
}

export type Renderer = ReturnType<typeof buildRenderer>

/**
 * Renders inside Turbo's renders: `onBeforeRender` decides, from the next
 * body and whether React is mounted, whether React renders in place, Turbo
 * swaps the body and React mounts on it, or Turbo renders alone. It holds
 * the React root while React is mounted.
 */
export function buildRenderer({
  rootElementId,
  renderApp,
  pages,
}: {
  rootElementId: string
  renderApp: () => ReactNode
  pages: RendererPages
}) {
  const {
    hasPage,
    locationPageKey,
    restorePage,
    saveEnvelope,
    refreshAfterLoad,
  } = pages
  let reactRoot: Root | null = null

  /**
   * Mounts React into a Superglue body: hydrates when the root element has
   * markup (a Turbo snapshot of the React DOM, or SSR), else renders
   * synchronously so the empty root is never painted. Whitespace and
   * comments in an empty root aren't markup.
   */
  const mount = (body: PageBody) => {
    const container = body.prepareForMount(rootElementId)
    const hasContent = container.firstElementChild !== null
    const mode = hasContent ? 'hydrate' : 'create'

    if (hasContent) {
      reactRoot = hydrateRoot(container, renderApp())
    } else {
      const root = createRoot(container)
      reactRoot = root
      flushSync(() => root.render(renderApp()))
    }
    document.dispatchEvent(
      new CustomEvent('superglue:mount', { detail: { mode } })
    )
  }

  const unmountAfterSnapshot = () => {
    const root = reactRoot
    reactRoot = null
    setTimeout(() => root?.unmount(), 0)
  }

  const classifyBody = (body: PageBody): BodyKind => {
    const isSnapshot = body.isSnapshot()

    if (body.hasEnvelope()) {
      return 'envelope'
    } else if (isSnapshot && hasPage(locationPageKey())) {
      return 'snapshot'
    } else if (isSnapshot) {
      return 'evictedSnapshot'
    } else {
      return 'turboPage'
    }
  }

  const renderInPlace = async (kind: BodyKind, newBody: PageBody) => {
    // Let Turbo clone the outgoing page for its cache before React changes it.
    // Without the page, React keeps the current one until it's fetched.
    await nextTick()
    flushSync(() => {
      if (kind === 'snapshot') {
        restorePage(locationPageKey())
      } else {
        saveEnvelope(newBody)
      }
    })
  }

  const swapAndMount = async (
    kind: BodyKind,
    defaultRender: RenderElement,
    currentBody: HTMLElement,
    newBody: HTMLElement
  ) => {
    // Turbo swaps the body's scripts for copies, which carry the same page.
    const next = new PageBody(newBody)
    await defaultRender(currentBody, newBody)

    if (kind === 'snapshot') {
      restorePage(locationPageKey())
      mount(next)
    } else if (saveEnvelope(next)) {
      mount(next)
    }
  }

  const onBeforeRender = (event: Event) => {
    const detail = (event as CustomEvent<TurboRenderDetail>).detail
    const { newBody } = detail
    const defaultRender = detail.render
    const next = new PageBody(newBody)
    const kind = classifyBody(next)
    const isCurrentlyMounted = reactRoot !== null
    const nextIsSuperglue = kind === 'envelope' || kind === 'snapshot'

    if (nextIsSuperglue && isCurrentlyMounted) {
      detail.render = () => renderInPlace(kind, next)
    } else if (nextIsSuperglue) {
      detail.render = (currentBody, nextBody) =>
        swapAndMount(kind, defaultRender, currentBody, nextBody)
    } else if (isCurrentlyMounted) {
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

  const unmount = () => {
    reactRoot?.unmount()
    reactRoot = null
  }

  return { onBeforeRender, mount, unmount }
}
