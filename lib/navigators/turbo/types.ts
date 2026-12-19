import { ComponentType, ReactNode } from 'react'
import {
  ApplicationVisit,
  ApplicationRemote,
  Consumer,
  NavigateTo,
  SuperglueStore,
} from '../../types'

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

/** The parts of `@hotwired/turbo` this navigator touches. */
export interface TurboLike {
  visit(location: string, options?: TurboVisitOptions): void
  cache: { exemptPageFromPreview(): void; exemptPageFromCache(): void }
}

/** What an app-initiated visit does when the response is an error. */
export type VisitErrorHandler = (error: {
  url: string
  method: string
  response?: Response
}) => void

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
  /** Wraps the Outlet in every mount. */
  Layout?: ComponentType<{ children?: ReactNode }>
  /** The id of the element React mounts into on Superglue pages. Defaults to `app`. */
  rootElementId?: string
  /**
   * Called when an app-initiated visit gets an error. By default a GET
   * reloads the URL so the browser shows the server's error page.
   */
  onVisitError?: VisitErrorHandler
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
  /** Removes the document listeners and unmounts React. */
  uninstall: () => void
  isMounted: () => boolean
}
