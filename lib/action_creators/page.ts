import {
  urlToPageKey,
  getIn,
  setIn,
  propsAtParam,
  isFragmentRef,
  normalizeResponse,
  KeyPathError,
} from '../utils'
import {
  saveResponse,
  GRAFTING_ERROR,
  GRAFTING_SUCCESS,
  saveFragment,
} from '../actions'
import { remote } from './requests'
import { SuperglueResponseError } from '../utils/request'
import {
  SaveAndProcessPageThunk,
  DefermentThunk,
  Defer,
  JSONMappable,
  PageResponse,
  Page,
  BeforeSave,
  BeforeSavePage,
  AllFragments,
  GraftResponse,
  SaveResponse,
} from '../types'
import { handleStreamResponse } from './stream'
import { createProxy, unproxy } from '../utils/proxy'

function fetchDeferments(
  pageKey: string,
  defers: Defer[] = []
): DefermentThunk {
  pageKey = urlToPageKey(pageKey)
  return (dispatch) => {
    const fetches = defers
      .filter(({ type }) => type === 'auto')
      .map(function ({
        url,
        successAction = GRAFTING_SUCCESS,
        failAction = GRAFTING_ERROR,
      }) {
        // props_at will always be present in a graft response
        // That's why this is marked `as string`
        const keyPath = propsAtParam(url) as string

        const dispatchFailure = (err: unknown) => {
          dispatch({
            type: failAction,
            payload: {
              url,
              err,
              pageKey,
              keyPath,
            },
          })
        }

        return dispatch(remote(url, { pageKey }))
          .then((result) => {
            if (result.hasError) {
              const error = new SuperglueResponseError(
                result.response.statusText
              )
              error.response = result.response
              dispatchFailure(error)
            } else {
              dispatch({
                type: successAction,
                payload: {
                  pageKey,
                  keyPath,
                },
              })
            }
          })
          .catch(dispatchFailure)
      })

    return Promise.all(fetches)
  }
}

/**
 * Looks up `path` on the stored page, following fragment refs along the way,
 * and returns the node normalized: a fragment becomes a `{ __id }` ref, and
 * anything else is the stored node as is. Returns `undefined` when the stored
 * page has nothing at `path`.
 */
function getNormalizedIn(
  storedPage: Page,
  storeFragments: AllFragments,
  path: string
): JSONMappable | undefined {
  const pageProxy = createProxy(
    storedPage,
    { current: storeFragments },
    new Set(),
    new WeakMap()
  )
  let node: JSONMappable | undefined

  try {
    node = getIn(pageProxy, path) as JSONMappable | undefined
  } catch (error) {
    if (error instanceof KeyPathError) {
      return undefined
    } else {
      throw error
    }
  }

  if (isFragmentRef(node)) {
    return { __id: node.__id }
  }

  return unproxy(node) as JSONMappable | undefined
}

/**
 * Puts the stored page's data in place of each node the response defers, so
 * the page keeps showing it until the deferred request fills it in. The
 * response's own defers say which nodes are placeholders; a node the stored
 * page doesn't have keeps the server's placeholder.
 */
function addPlaceholdersToDeferredNodes<T extends SaveResponse>(
  storedPage: Page,
  storeFragments: AllFragments,
  response: T
): T {
  const { defers = [] } = response

  return defers.reduce((memo, { path }) => {
    const storedNode = getNormalizedIn(storedPage, storeFragments, path)
    const storedPageHasNode = storedNode !== undefined

    if (storedPageHasNode) {
      return setIn(memo, path, storedNode)
    } else {
      return memo
    }
  }, response)
}

function graftNode<T extends JSONMappable>(
  target: T,
  receivedNode: JSONMappable,
  path: string
): T {
  if (!receivedNode) {
    console.warn(
      'There was no node returned in the response. Do you have the correct key path in your props_at?'
    )
    return target
  }

  if (!path) {
    return target
  }

  return setIn(target, path, receivedNode)
}

/** A stored page with every fragment in the store */
type StoredPage = Page & { fragments: AllFragments }

/** A page about to be saved, with the fragments this save writes */
type PageWithFragments = (Omit<SaveResponse, 'fragments'> | Page) & {
  fragments: AllFragments
}

/**
 * Given what's stored (`prevPage`) and a response, prepares what comes next: the
 * page to save with the fragments this save writes. Throws, before anything
 * is saved, when a graft has nowhere to land.
 */
function prepare(
  prevPage: StoredPage | undefined,
  response: SaveResponse | GraftResponse,
  pageKey: string
): PageWithFragments {
  const responseWithPlaceholders =
    response.action === 'savePage' && prevPage
      ? addPlaceholdersToDeferredNodes(prevPage, prevPage.fragments, response)
      : response

  const { normalized, fragments: receivedFragments } = normalizeResponse(
    responseWithPlaceholders
  )

  if (normalized.action !== 'graft') {
    return { ...normalized, fragments: receivedFragments }
  } else if (typeof normalized.fragmentContext === 'string') {
    const { data: receivedNode, path, fragmentContext } = normalized

    if (!prevPage) {
      throw new Error(
        `Superglue was looking for ${pageKey} in your state to graft into ${fragmentContext}, but could not find it. The page may have been removed while the request was in flight.`
      )
    }

    const currentFragment =
      receivedFragments[fragmentContext] ?? prevPage.fragments[fragmentContext]

    if (!currentFragment) {
      throw new Error(
        `Superglue was looking for ${fragmentContext} in your fragments, but could not find it.`
      )
    }

    return {
      ...prevPage,
      fragments: {
        ...receivedFragments,
        [fragmentContext]: graftNode(currentFragment, receivedNode, path),
      },
    }
  } else {
    const { data: receivedNode, path } = normalized

    if (!prevPage) {
      throw new Error(
        `Superglue was looking for ${pageKey} in your state, but could not find it in your mapping. Did you forget to pass in a valid pageKey to this.props.remote or this.props.visit?`
      )
    }

    return {
      ...graftNode(prevPage, receivedNode, path),
      fragments: receivedFragments,
    }
  }
}

/**
 * Save and process a rendered view from PropsTemplate. This is the primitive
 * function that `visit` and `remote` calls when it receives a page.
 *
 * If you render a page outside the normal request response cycle, e.g,
 * websocket, you can use this function to save the payload.
 *
 * Pass `beforeSave` to change what gets saved. See {@link BeforeSave}.
 */
export function saveAndProcessPage(
  pageKey: string,
  page: PageResponse,
  // A beforeSave typed for any page can be passed in.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  { beforeSave }: { beforeSave?: BeforeSave<any> } = {}
): SaveAndProcessPageThunk {
  return (dispatch, getState) => {
    pageKey = urlToPageKey(pageKey)

    if (page.action === 'handleStreamResponse') {
      dispatch(handleStreamResponse(page))
      // Stream responses normalize their own fragments. We resolve the
      // promise here because fragment responses have deferment disabled.
      return Promise.resolve()
    }

    const state = getState()
    const storedPage = state.pages[pageKey]

    // prevPage is what's stored, nextPage is what this response brings, and
    // beforeSave, when given, decides the data and fragments that are saved.
    // It only sees each page's data and fragments, and gets a copy of
    // nextPage's, which hold stored data it must not mutate.
    const prevPage = storedPage && { ...storedPage, fragments: state.fragments }
    const nextPage = prepare(prevPage, page, pageKey)

    const contentToSave: BeforeSavePage = beforeSave
      ? beforeSave(
          prevPage && { data: prevPage.data, fragments: prevPage.fragments },
          JSON.parse(
            JSON.stringify({
              data: nextPage.data,
              fragments: nextPage.fragments,
            })
          )
        )
      : nextPage

    // Fragments are saved with saveFragment, so page eviction tracks them for
    // this page; updateFragment is left to apps. The page keeps everything
    // but its data from the response.
    Object.entries(contentToSave.fragments).forEach(([fragmentId, data]) => {
      dispatch(saveFragment({ fragmentId, data, pageKey }))
    })

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { fragments, ...pageWithoutFragments } = nextPage
    dispatch(
      saveResponse({
        pageKey,
        page: { ...pageWithoutFragments, data: contentToSave.data } as
          | SaveResponse
          | Page,
      })
    )

    const hasFetch = typeof fetch != 'undefined'
    if (hasFetch) {
      return dispatch(fetchDeferments(pageKey, page.defers)).then(() =>
        Promise.resolve()
      )
    } else {
      return Promise.resolve()
    }
  }
}
