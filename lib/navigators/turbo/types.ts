import { ComponentType, ReactNode } from 'react'
import { Consumer, SaveResponse } from '../../types'
import { BuildVisitAndRemote, Handlers } from '../standalone/types'

/** A pre-loaded response, as Turbo builds it after a form submission. */
export type TurboVisitResponse = {
  statusCode: number
  responseHTML: string
  redirected: boolean
}

export type TurboVisitAction = 'advance' | 'replace'

export type TurboVisitOptions = {
  action?: TurboVisitAction
  response?: TurboVisitResponse
}

/**
 * The parts of `@hotwired/turbo` this navigator touches. `session` is
 * Turbo's internals, used only when they're there: a Superglue visit cancels
 * Turbo's visit in flight and shows Turbo's progress bar (which Hotwire
 * Native's adapter doesn't have).
 */
export interface TurboLike {
  visit(location: string, options?: TurboVisitOptions): void
  cache: { exemptPageFromPreview(): void; exemptPageFromCache(): void }
  session?: {
    navigator?: { stop?(): void }
    adapter?: {
      showVisitProgressBarAfterDelay?(): void
      hideVisitProgressBar?(): void
    }
  }
}

/**
 * React handlers for `data-sg-remote` and `data-sg-visit` links, forms and
 * submit buttons: a `remote`, or a Superglue visit, instead of Turbo's visit
 * or submission. Put them on the element
 * whose clicks and submits Superglue should handle, usually in your Layout.
 */
export type TurboUJSHandlers = Handlers

/**
 * Arguments for the Turbo navigator's `createApp`. In the browser, pages come
 * from envelopes in the HTML Turbo renders; in server rendering, from
 * `initialPage` and `path`.
 */
export interface CreateAppArgs {
  /**
   * Defaults to `window.Turbo`, which importing `@hotwired/turbo` sets, and
   * without a window (server rendering) to a Turbo that neither caches nor
   * navigates.
   */
  Turbo?: TurboLike
  /** The base url prefixed to all calls made by `visit` and `remote`. */
  baseUrl: string
  /**
   * A mapping between page identifiers and the React components that
   * render them.
   */
  mapping: Record<string, ComponentType>
  /** The id of the element React mounts into on Superglue pages. Defaults to `app`. */
  rootElementId?: string
  /**
   * Wraps `visit` and `remote`, as in the standalone navigator, e.g. for
   * error handling or a progress indicator, and navigates after a visit.
   * Its `visit` fetches the page as JSON; `navigateTo` then hands it to
   * Turbo. Usually generated as `application_visit`.
   */
  buildVisitAndRemote: BuildVisitAndRemote
  /** An optional ActionCable-compatible Consumer used by `useStreamSource`. */
  cable?: Consumer
  /** Enable Redux DevTools integration. Defaults to `false`. */
  devTools?: boolean
  /** For server rendering: the page to render, e.g. `JSON.parse(json)`. */
  initialPage?: SaveResponse
  /** For server rendering, with `initialPage`: the page's path and query. */
  path?: string
}

export interface CreateAppResult {
  Provider: ComponentType<{ children?: ReactNode }>
  Outlet: ComponentType
  /** The `data-sg-remote` and `data-sg-visit` handlers, for your Layout. */
  ujs: TurboUJSHandlers
  /**
   * Starts the navigator with your tree, which it mounts on every Superglue
   * page:
   *
   * ```jsx
   * start(() => (
   *   <Provider>
   *     <Layout onClick={ujs.onClick} onSubmit={ujs.onSubmit}>
   *       <Outlet />
   *     </Layout>
   *   </Provider>
   * ))
   * ```
   *
   * Call it once the DOM is ready.
   */
  start: (render: () => ReactNode) => void
  /** Undoes `start`: removes the Turbo listeners and unmounts React. */
  stop: () => void
}
