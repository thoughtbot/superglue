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

/** What the renderer needs from createApp's page handling. */
export interface TurboRendererOptions {
  rootElementId: string
  /** The app React renders into a Superglue body. */
  renderApp: () => ReactNode
  hasPage: (pageKey: string) => boolean
  /** The page key of the URL Turbo shows. */
  locationPageKey: () => string
  /** Makes the page an envelope carries current; false when there's none. */
  saveEnvelope: (body: PageBody) => boolean
  /** Makes a page restored from Turbo's snapshot current. */
  restorePage: (pageKey: string) => void
  /** A refresh visit for the current URL, once the current visit is done. */
  refreshAfterLoad: () => void
}

/**
 * Renders Superglue pages inside Turbo's renders, and owns the React root
 * that does it. `turbo:before-render` (onBeforeRender) decides per visit,
 * from the next body and whether React is mounted:
 *
 * | next body              | React mounted          | React not mounted          |
 * |------------------------|------------------------|----------------------------|
 * | envelope               | save JSON, in place    | Turbo swaps, save, mount   |
 * | snapshot, page stored  | activate, in place     | Turbo swaps, hydrate       |
 * | snapshot, page evicted | Turbo swaps, unmount,  | Turbo swaps, refresh visit |
 * |                        | refresh visit          |                            |
 * | anything else          | Turbo swaps, unmount   | Turbo only                 |
 */
export class TurboRenderer {
  private reactRoot: Root | null = null

  constructor(private readonly options: TurboRendererOptions) {}

  isMounted(): boolean {
    return this.reactRoot !== null
  }

  /**
   * Mounts React into a Superglue body: hydrates when the root element has
   * content (a Turbo snapshot of the React DOM, or SSR), else renders
   * synchronously so the empty root is never painted.
   */
  mount(body: PageBody) {
    const { rootElementId, renderApp } = this.options
    const container = body.prepareForMount(rootElementId)
    const hasContent = container.childNodes.length > 0
    const mode = hasContent ? 'hydrate' : 'create'

    if (hasContent) {
      this.reactRoot = hydrateRoot(container, renderApp())
    } else {
      const root = createRoot(container)
      this.reactRoot = root
      flushSync(() => root.render(renderApp()))
    }
    document.dispatchEvent(
      new CustomEvent('superglue:mount', { detail: { mode } })
    )
  }

  unmount() {
    this.reactRoot?.unmount()
    this.reactRoot = null
  }

  /** The `turbo:before-render` listener. */
  onBeforeRender = (event: Event) => {
    const detail = (event as CustomEvent<TurboRenderDetail>).detail
    const { newBody } = detail
    const defaultRender = detail.render
    const next = new PageBody(newBody)
    const kind = this.classifyBody(next)
    const isCurrentlyMounted = this.isMounted()
    const nextIsSuperglue = kind === 'envelope' || kind === 'snapshot'

    if (nextIsSuperglue && isCurrentlyMounted) {
      detail.render = () => this.renderInPlace(kind, next)
    } else if (nextIsSuperglue) {
      detail.render = (currentBody, nextBody) =>
        this.swapAndMount(kind, defaultRender, currentBody, nextBody)
    } else if (isCurrentlyMounted) {
      detail.render = async (currentBody, nextBody) => {
        await defaultRender(currentBody, nextBody)
        this.unmountAfterSnapshot()
      }
    }

    if (kind === 'evictedSnapshot') {
      // Show the snapshot as it was, then fetch the page.
      this.options.refreshAfterLoad()
    }
  }

  private classifyBody(body: PageBody): BodyKind {
    const { hasPage, locationPageKey } = this.options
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

  // React is mounted: the Superglue page renders into the live root.
  private async renderInPlace(kind: BodyKind, newBody: PageBody) {
    const { restorePage, saveEnvelope, locationPageKey } = this.options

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

  // React isn't mounted: Turbo swaps the body in, then React mounts on it.
  private async swapAndMount(
    kind: BodyKind,
    defaultRender: RenderElement,
    currentBody: HTMLElement,
    newBody: HTMLElement
  ) {
    const { restorePage, saveEnvelope, locationPageKey } = this.options
    // Turbo swaps the body's scripts for copies, which carry the same page.
    const next = new PageBody(newBody)
    await defaultRender(currentBody, newBody)

    if (kind === 'snapshot') {
      restorePage(locationPageKey())
      this.mount(next)
    } else if (saveEnvelope(next)) {
      this.mount(next)
    }
  }

  /**
   * Turbo clones the outgoing body for its cache on a timer it set before
   * rendering. Unmount after it, so the snapshot keeps the React DOM.
   */
  private unmountAfterSnapshot() {
    const root = this.reactRoot
    this.reactRoot = null
    setTimeout(() => root?.unmount(), 0)
  }
}
