import {
  ComponentType,
  FormEvent as ReactFormEvent,
  MouseEvent as ReactMouseEvent,
  ReactNode,
} from 'react'
import {
  ApplicationRemote,
  BeforeSave,
  Consumer,
  ErrorResult,
  NavigateTo,
  NavigationContextProps,
  PageKey,
  RemoteProps,
  Result,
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

/**
 * Options for the Turbo navigator's `visit`. It's always a GET: use a
 * `<form>` to navigate with another method, or `remote` to update the
 * current page.
 */
export type TurboVisitProps = {
  /**
   * With `props_at` in the path: the stored page to copy as the next page
   * before grafting the response into it. Defaults to the current page.
   */
  placeholderKey?: PageKey
  /** Transforms the next page before it's saved. */
  beforeSave?: BeforeSave<any> // eslint-disable-line @typescript-eslint/no-explicit-any
  /** UJS options; `sgReplace` or `turboAction: 'replace'` replaces history. */
  dataset?: { [name: string]: string | undefined }
}

/**
 * The Turbo navigator's `visit`: hands the navigation to `Turbo.visit` and
 * returns. Turbo (or Hotwire Native) handles the rest, including errors.
 */
export type TurboApplicationVisit = (
  path: string,
  options?: TurboVisitProps
) => void

export type TurboNavigationContextProps = Omit<
  NavigationContextProps,
  'visit'
> & { visit: TurboApplicationVisit }

/**
 * Wraps Superglue's `remote`, e.g. for a progress bar or app-wide error
 * handling. The navigator, `data-sg-remote` links and forms, and the navigation
 * context all use what it returns. `visit` needs no wrapper: Turbo owns
 * navigation, its progress and its errors.
 */
export interface BuildRemote {
  (context: {
    /** Pre-bound remote. Returns a discriminated result. */
    remote: (
      path: string,
      options?: RemoteProps
    ) => Promise<Result | ErrorResult>
  }): ApplicationRemote
}

/**
 * React handlers for `data-sg-remote` links, forms and submit buttons: a
 * `remote` instead of Turbo's visit or submission. Put them on the element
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
  /** Wraps `remote`; see {@link BuildRemote}. */
  buildRemote?: BuildRemote
  /** An optional ActionCable-compatible Consumer used by `useStreamSource`. */
  cable?: Consumer
  /** Enable Redux DevTools integration. Defaults to `false`. */
  devTools?: boolean
}

export interface CreateAppResult {
  Provider: ComponentType<{ children?: ReactNode }>
  Outlet: ComponentType
  store: SuperglueStore
  visit: TurboApplicationVisit
  remote: ApplicationRemote
  navigateTo: NavigateTo
  /** The `data-sg-remote` handlers the Layout gets. */
  ujs: TurboUJSHandlers
  /** Removes the document listeners and unmounts React. */
  uninstall: () => void
  isMounted: () => boolean
}
