import {
  PageKey,
  PageResponse,
  ComponentIdentifier,
  NavigationAction,
  Page,
} from './page'
import { JSONMappable } from './json'
import { FragmentRef, Unproxy } from './fragment'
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
  beforeSave?: BeforeSave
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
 * A page as {@link BeforeSave} sees it: normalized, so fragments in `data`
 * are `{ __id }` refs and their data is read through {@link FragmentReader}.
 */
export type BeforeSavePage<T = JSONMappable> = Omit<
  Page<T>,
  'data' | 'savedAt'
> & {
  data: Unproxy<T>
  savedAt?: number
}

/**
 * Something that identifies a fragment: a ref from a normalized page, or the
 * fragment's id.
 */
export type FragmentRefOrId =
  | FragmentRef<unknown, boolean>
  | { __id: string }
  | string

/**
 * Read access to fragments. Treat returned data as read-only; nested
 * fragments are `{ __id }` refs.
 */
export interface FragmentReader {
  get<U, P extends boolean>(
    ref: FragmentRef<U, P>
  ): P extends true ? Unproxy<U> : Unproxy<U> | undefined
  get(refOrId: FragmentRefOrId): JSONMappable | undefined
  has(refOrId: FragmentRefOrId): boolean
}

/**
 * Read and write access to the fragments being saved. Reads return the
 * staged data (received in the response, or set during this save) and fall
 * back to the store.
 */
export interface FragmentStore extends FragmentReader {
  set<U>(ref: FragmentRef<U, boolean>, data: Unproxy<U>): void
  set(refOrId: FragmentRefOrId, data: JSONMappable): void
}

/**
 * Where a graft response lands: onto the page, or into a fragment. `path`
 * is relative to the page or to the fragment.
 */
export type BeforeSaveTarget =
  | { kind: 'page'; path: string }
  | { kind: 'fragment'; id: string; path: string }

export interface BeforeSaveInfo {
  action: 'savePage' | 'graft'
  /** Set for graft responses */
  target?: BeforeSaveTarget
  /** The fragments in the store before this save */
  prevFragments: FragmentReader
  /** The fragments being saved, falling back to the store */
  fragments: FragmentStore
}

export interface BeforeSave<T = JSONMappable> {
  /**
   * A callback that fires in between receiving a payload and saving it. Use
   * it to modify what gets saved, e.g., appending received data to existing
   * data.
   *
   * Both pages are normalized: fragments are `{ __id }` refs, and their data
   * is read with `prevFragments` and `fragments`. `nextPage` is what will be
   * saved if returned unchanged; for a graft it is the full page with the
   * received node already in place. `prevPage` is `undefined` when there is
   * no existing page in the store (e.g. on a first visit).
   *
   * ```
   * const beforeSave = (prevPage, nextPage) => {
   *   nextPage.data.posts.list = [
   *     ...prevPage.data.posts.list,
   *     ...nextPage.data.posts.list,
   *   ]
   *
   *   return nextPage
   * }
   *
   * remote(posts.nextPagePath, { beforeSave })
   *```
   *
   * When the list itself is a fragment, edit the fragment instead:
   *
   * ```
   * const beforeSave = (prevPage, nextPage, { prevFragments, fragments }) => {
   *   const listRef = nextPage.data.posts
   *   fragments.set(listRef, [
   *     ...prevFragments.get(listRef),
   *     ...fragments.get(listRef),
   *   ])
   *
   *   return nextPage
   * }
   * ```
   */
  (
    prevPage: BeforeSavePage<T> | undefined,
    nextPage: BeforeSavePage<T>,
    info: BeforeSaveInfo
  ): BeforeSavePage<T>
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
