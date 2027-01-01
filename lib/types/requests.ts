import {
  PageKey,
  PageResponse,
  ComponentIdentifier,
  NavigationAction,
} from './page'
import { JSONMappable } from './json'
import {
  AllFragments,
  NormalizedFragments,
  StoredFragments,
  Unproxy,
} from './fragment'
import { FetchArgs } from './actions'

export interface Visit {
  /**
   * Use visit to make single page transitions from one page. The function is a
   * wrapper around fetch and made to mimic a link click or a form submision. When
   * used, a `json` request will be made for the next page, then Superglue saves
   * the response, swap the page component, and change the browser history.
   *
   * !!! note
   *     There can be only one `visit` at a time. If another `visit` is called from
   *     elsewhere, the previous visit would be aborted.
   *
   * You must provide the implentation and pass it back to Superglue in
   * `application.js`. Superglue will then pass it to your page components and use
   * it for UJS navigation. This is usually generated for you in
   * `application_visit.js` where you can customize its behavior globally.
   *
   * @param input The first argument to Fetch
   * @param options
   */
  (input: string | PageKey, options: VisitProps): Promise<VisitResult>
}

// todo: placeholders with redirected requests

/**
 * Options for Visit
 */
export interface VisitProps extends Omit<BaseProps, 'signal'> {
  /**
   * Defaults to the currentPageKey. When present, Superglue will use the page
   * state located at that pageKey and optimistally navigates to it as the next
   * page's state while the requests resolves.
   */
  placeholderKey?: PageKey
  /**
   * When `true` and the request method is a GET, changes the
   * `suggestionAction` of the Result object to `none` so that Superglue does
   * nothing to window.history.
   * When the GET response was redirected, changes `navigationAction` to `replace`
   */
  revisit?: boolean
}

export interface Remote {
  /**
   * Remote is a wrapper around fetch. It's used to make a request and mutate the
   * store. Remote does not navigate, and it does not change the browser history.
   * There can be multiple Remote requests running concurrently.
   *
   * This function is to be wrapped by a developer as a {@link ApplicationRemote}
   * and returned to superglue.  This is usually generated as
   * `application_visit.js` where you can make minimum edits to affect its
   * global usage.
   *
   * @param input The first argument to Fetch
   * @param options The fetch RequestInit with additional options
   */
  (input: string | PageKey, options: RemoteProps): Promise<Result>
}

/**
 * Basic options shared betwen {@link VisitProps} and {@link RemoteProps}
 */
interface BaseProps extends RequestInit {
  /** The HTTP method */
  method?: string
  /** The HTTP body */
  body?: BodyInit
  /** The HTTP headers */
  headers?: {
    [key: string]: string
  }
  // A beforeSave typed for any page can be passed in.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  beforeSave?: BeforeSave<any>
}

/**
 * Options for Visit
 */
export interface RemoteProps extends BaseProps {
  /**
   * Specifies where to store the remote payload, if not provided
   * {@link Remote} will derive a key from the response's url.
   */
  pageKey?: PageKey
  /**
   * By default, remote {@link Remote} disallows grafting a page response using
   * props_at if the target pageKey provided has a different componentIdentifier.
   *
   * Setting `force: true` will ignore this limitation. This can be useful if
   * you are absolutely sure that the page your grafting onto has a compatible
   * shape with the response received with using props_at. A good example of
   * this is a shared global header.
   */
  force?: boolean
}

/**
 * A page as {@link BeforeSave} sees it: its content, normalized, so each
 * fragment in `data` is a `{ __id }` ref, with the fragment data in
 * `fragments` keyed by id. The rest of the page, like its
 * componentIdentifier and assets, comes from the response.
 */
export type BeforeSavePage<T = JSONMappable, F = AllFragments> = {
  data: T
  fragments: F
}

type IsAny<T> = 0 extends 1 & T ? true : false

/** A page type that says nothing about its fragments */
type IsUntypedPage<T> = IsAny<T> extends true
  ? true
  : JSONMappable extends T
  ? true
  : false

/** The data of page type `T` as it's stored, with fragments as refs */
export type BeforeSaveData<T> = IsUntypedPage<T> extends true ? T : Unproxy<T>

/**
 * The fragments `nextPage` holds for page type `T`: each one typed by its id,
 * and each one optional, since a save only writes some of them.
 */
export type BeforeSaveNextFragments<T> = IsAny<T> extends true
  ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
    any
  : IsUntypedPage<T> extends true
  ? AllFragments
  : NormalizedFragments<T>

/**
 * The fragments `prevPage` holds for page type `T`: the store, where a fragment
 * whose type doesn't allow `undefined` is required.
 */
export type BeforeSavePrevFragments<T> = IsAny<T> extends true
  ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
    any
  : IsUntypedPage<T> extends true
  ? AllFragments
  : StoredFragments<T>

export interface BeforeSave<T = JSONMappable> {
  /**
   * A callback that fires between receiving a response and saving it. Use it
   * to change what gets saved, e.g., appending received data to existing
   * data.
   *
   * Both pages are `{ data, fragments }`, normalized: each fragment in `data`
   * is a `{ __id }` ref, and its data is in `fragments`, keyed by id.
   *
   * - `prevPage` is the stored page's data with every fragment in the store,
   *   or `undefined` when no page is stored (e.g. on a first visit). Treat it
   *   as read-only.
   * - `nextPage` is what will be saved. For a graft its `data` is the full
   *   page's data with the received node in place. Its `fragments` hold the
   *   fragments this save writes: the ones received, and the fragment a graft
   *   lands in.
   *
   * Return `nextPage`. Its `data` is saved with the rest of the page from the
   * response, and every fragment in its `fragments` is saved; delete one to
   * keep it from being saved.
   *
   * ```
   * const beforeSave = (prevPage, nextPage) => {
   *   nextPage.fragments.postsList = [
   *     ...(prevPage?.fragments.postsList ?? []),
   *     ...(nextPage.fragments.postsList ?? []),
   *   ]
   *
   *   return nextPage
   * }
   *
   * remote(nextPagePath, { beforeSave })
   * ```
   */
  (
    prevPage:
      | BeforeSavePage<BeforeSaveData<T>, BeforeSavePrevFragments<T>>
      | undefined,
    nextPage: BeforeSavePage<BeforeSaveData<T>, BeforeSaveNextFragments<T>>
  ): BeforeSavePage<BeforeSaveData<T>, BeforeSaveNextFragments<T>>
}

export interface ApplicationRemote {
  /**
   * ApplicationRemote is the developer provided wrapper around {@link Remote}.
   *
   * It contains custom functionality, but is bound by the interface that
   * Superglue uses to make a `remote` call. See {@link Remote} for more details.
   *
   * The only difference between the two interfaces is ApplicationRemote will also
   * be passed a dataset as an option. This is because Superglue UJS uses
   * ApplicationRemote and will pass the dataset of the HTML element where UJS is
   * enabled on.
   *
   * Returns a `Promise<Result | ErrorResult>` — terminal branches (HTTP
   * error redirects, unexpected exceptions) should return a never-settling
   * promise rather than `undefined` so the chain reflects "the browser is
   * unloading."
   */
  (
    input: string | PageKey,
    options?: RemoteProps & {
      dataset?: {
        [name: string]: string | undefined
      }
    }
  ): Promise<Result | ErrorResult>
}

export interface ApplicationVisit {
  /**
   * ApplicationVisit is the developer provided wrapper around {@link Remote}.
   *
   * It contains custom functionality, but is bound by the interface that
   * Superglue uses to make a `visit` call. See {@link Remote} for more details.
   *
   * The only difference between the two interfaces is ApplicationVisit will also
   * be passed a dataset as an option. This is because Superglue UJS uses
   * ApplicationVisit and will pass the dataset of the HTML element where UJS is
   * enabled on.
   *
   * Returns a `Promise<VisitResult | ErrorResult>` — terminal branches
   * (HTTP error redirects, unexpected exceptions) should return a
   * never-settling promise rather than `undefined` so the chain reflects
   * "the browser is unloading."
   *
   * With the Turbo navigator, the visit it wraps fetches the page as JSON
   * (`beforeSave` and props_at digs work as in the standalone navigator),
   * and `navigateTo` then hands the page to Turbo, which owns history, its
   * cache and Hotwire Native:
   *
   * - Turbo runs one visit at a time, and so does Superglue: a visit cancels
   *   the Turbo visit or form submission in flight, and a Turbo visit or form
   *   submission (a link, Back) aborts the visit in flight, which rejects.
   * - Turbo's progress bar shows while the page is fetched. Hotwire Native
   *   shows nothing until `navigateTo` proposes the visit.
   * - An answer that isn't JSON (a plain page, an error page from a proxy)
   *   is handed to Turbo to render, and the visit doesn't settle.
   * - On Hotwire Native, if the visit opens in a modal, it renders in the
   *   modal's web view, which fetches the page itself: `beforeSave` and a
   *   dig's graft stay in the web view that made the visit.
   */
  (
    input: string | PageKey,
    options?: VisitProps & {
      dataset?: {
        [name: string]: string | undefined
      }
    }
  ): Promise<VisitResult | ErrorResult>
}

/**
 * The success branch of a `remote` call. Resolved by the `remote` thunk
 * and `webRemote`; the `hasError: false` literal acts as the
 * discriminant for narrowing against {@link ErrorResult}.
 */
export interface Result {
  hasError: false
  /**
   * The URL of the response converted to a pageKey. Superglue uses this to
   * persist the {@link SaveResponse} to store, when that happens.
   */
  pageKey: PageKey
  /** The {@link SaveResponse} of the page */
  page: PageResponse
  /** Indicates if response was redirected */
  redirected: boolean
  /** The original response object*/
  rsp: Response
  /** The original args passed to fetch.*/
  fetchArgs: FetchArgs
  /** The {@link ComponentIdentifier} extracted from the response.*/
  componentIdentifier?: ComponentIdentifier
  /** `true` when assets locally are detected to be out of date */
  needsRefresh: boolean
}

/**
 * The success branch of a `visit` call. Extends {@link Result} with the
 * computed {@link NavigationAction} for browser-history orchestration.
 */
export interface VisitResult extends Result {
  /** The {@link NavigationAction}. This can be used for navigation.*/
  navigationAction: NavigationAction
}

/**
 * The error branch returned by `visit` and `remote` when the server
 * responds with a non-2xx status. Non-HTTP failures (network, parse,
 * abort, programming bugs) propagate as a rejected promise instead.
 */
export interface ErrorResult {
  hasError: true
  /** The failed HTTP response. */
  response: Response
}
