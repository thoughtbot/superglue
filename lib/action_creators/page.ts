import { ThunkAction } from 'redux-thunk'
import { Action } from '@reduxjs/toolkit'
import {
  urlToPageKey,
  getIn,
  setIn,
  isFragmentRef,
  normalizeResponse,
  KeyPathError,
} from '../utils'
import { saveResponse, saveFragment, updateContent } from '../actions'
import { remote } from './requests'
import {
  SaveAndProcessPageThunk,
  DefermentThunk,
  Defer,
  JSONMappable,
  JSONValue,
  Keypath,
  PageResponse,
  Page,
  BeforeSave,
  BeforeSavePage,
  AllFragments,
  GraftResponse,
  SaveResponse,
  RootState,
  ExtraArgument,
} from '../types'
import { handleStreamResponse } from './stream'
import { createProxy, unproxy } from '../utils/proxy'

/**
 * Finds who holds the node at `path`: the page, or the fragment the path
 * passes through last, with the path relative to it. An empty relative path
 * means the node is that fragment.
 */
function findNodeOwner(
  page: Page,
  fragments: AllFragments,
  path: Keypath
): { fragmentId?: string; relativePath: string } {
  const segments = path.split('.')
  let root: JSONMappable = page
  let fragmentId: string | undefined
  let start = 0

  segments.forEach((_, index) => {
    const node = getIn(root, segments.slice(start, index + 1).join('.'))

    if (isFragmentRef(node)) {
      fragmentId = node.__id
      root = fragments[fragmentId]
      start = index + 1
    }
  })

  return { fragmentId, relativePath: segments.slice(start).join('.') }
}

/**
 * Puts a deferment's failed value in place of its node, in the fragment
 * that holds it if there is one.
 */
function replaceWithFailed(
  pageKey: string,
  path: Keypath,
  failed: JSONValue
): ThunkAction<void, RootState, ExtraArgument, Action> {
  return (dispatch, getState) => {
    const { pages, fragments } = getState()
    const page = pages[pageKey]

    if (!page) {
      // The page was removed while the deferment was in flight.
      return
    }

    let owner: { fragmentId?: string; relativePath: string }

    try {
      owner = findNodeOwner(page, fragments, path)
    } catch (error) {
      if (error instanceof KeyPathError) {
        // The page was saved again, without this node, while the deferment
        // was in flight.
        if (process.env.NODE_ENV !== 'production') {
          console.warn(
            `Superglue could not find ${path} to put its failed value in`,
            error
          )
        }
        return
      } else {
        throw error
      }
    }

    const { fragmentId, relativePath } = owner

    if (fragmentId && relativePath === '') {
      // The deferred node is the fragment itself, so its failed value
      // becomes the fragment's data.
      dispatch(
        saveFragment({ fragmentId, data: failed as JSONMappable, pageKey })
      )
    } else if (fragmentId) {
      const data = setIn(fragments[fragmentId], relativePath, failed)
      dispatch(saveFragment({ fragmentId, data, pageKey }))
    } else {
      const nextPage = setIn(page, relativePath, failed)
      dispatch(updateContent({ pageKey, data: nextPage.data }))
    }
  }
}

function fetchDeferments(
  pageKey: string,
  defers: Defer[] = []
): DefermentThunk {
  pageKey = urlToPageKey(pageKey)
  return (dispatch) => {
    const fetches = defers
      .filter(({ type }) => type === 'auto')
      .map(function (defer) {
        const { url, path } = defer
        const hasFailedValue = 'failed' in defer

        const handleFailure = (reason: unknown) => {
          if (hasFailedValue) {
            dispatch(
              replaceWithFailed(pageKey, path, defer.failed as JSONValue)
            )
          } else if (process.env.NODE_ENV !== 'production') {
            console.warn(
              `Superglue could not load the deferment at ${url}`,
              reason
            )
          }
        }

        return dispatch(remote(url, { pageKey })).then((result) => {
          if (result.hasError) {
            handleFailure(result.response)
          }
        }, handleFailure)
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
