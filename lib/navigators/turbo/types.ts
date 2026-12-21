import {
  ComponentType,
  FormEvent as ReactFormEvent,
  MouseEvent as ReactMouseEvent,
  ReactNode,
} from 'react'
import {
  ApplicationRemote,
  ApplicationVisit,
  Consumer,
  NavigateTo,
  SuperglueStore,
} from '../../types'
import { BuildVisitAndRemote } from '../standalone/types'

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
export type TurboUJSHandlers = {
  onClick: (event: ReactMouseEvent<HTMLElement>) => void
  onSubmit: (event: ReactFormEvent<HTMLElement>) => void
}

/** Props of the Layout `createApp` renders around every page. */
export type TurboLayoutProps = {
  children?: ReactNode
  ujs: TurboUJSHandlers
}

/**
 * Arguments for the Turbo navigator's `createApp`. Pages come from envelopes
 * in the HTML Turbo renders, so there's no `initialPage` or `path`.
 */
export interface CreateAppArgs {
  /** The `Turbo` instance the app loads, e.g. `import * as Turbo from '@hotwired/turbo'`. */
  Turbo: TurboLike
  /** The base url prefixed to all calls made by `visit` and `remote`. */
  baseUrl: string
  /**
   * A mapping between page identifiers and the React components that
   * render them.
   */
  mapping: Record<string, ComponentType>
  /**
   * Wraps the Outlet in every mount. It gets the `ujs` handlers to put where
   * `data-sg-remote` should work. Defaults to a `<div>` with them.
   */
  Layout?: ComponentType<TurboLayoutProps>
  /** The id of the element React mounts into on Superglue pages. Defaults to `app`. */
  rootElementId?: string
  /**
   * Wraps `visit` and `remote`, as in the standalone navigator, e.g. for
   * error handling or a progress indicator. Its `visit` fetches the page as
   * JSON; `navigateTo` then hands it to Turbo. Without it, a successful
   * visit navigates and a failed one is left as it is.
   */
  buildVisitAndRemote?: BuildVisitAndRemote
  /** An optional ActionCable-compatible Consumer used by `useStreamSource`. */
  cable?: Consumer
  /** Enable Redux DevTools integration. Defaults to `false`. */
  devTools?: boolean
}

export interface CreateAppResult {
  Provider: ComponentType<{ children?: ReactNode }>
  Outlet: ComponentType
  store: SuperglueStore
  visit: ApplicationVisit
  remote: ApplicationRemote
  navigateTo: NavigateTo
  /** The `data-sg-remote` and `data-sg-visit` handlers the Layout gets. */
  ujs: TurboUJSHandlers
  /** Removes the document listeners and unmounts React. */
  uninstall: () => void
  isMounted: () => boolean
}
