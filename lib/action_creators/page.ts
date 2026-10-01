import {
  urlToPageKey,
  getIn,
  setIn,
  propsAtParam,
  dangerouslyEachIn,
} from '../utils'
import {
  saveResponse,
  GRAFTING_ERROR,
  GRAFTING_SUCCESS,
  saveFragment,
  updateFragment,
} from '../actions'
import { remote } from './requests'
import {
  SaveAndProcessPageThunk,
  DefermentThunk,
  Defer,
  JSONMappable,
  PageResponse,
  Page,
  BeforeSave,
  AllFragments,
  GraftResponse,
  SaveResponse,
} from '../types'
import { handleStreamResponse } from './stream'
import { createProxy } from '../utils/proxy'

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

        return dispatch(remote(url, { pageKey }))
          .then(() => {
            dispatch({
              type: successAction,
              payload: {
                pageKey,
                keyPath,
              },
            })
          })
          .catch((err) => {
            dispatch({
              type: failAction,
              payload: {
                url,
                err,
                pageKey,
                keyPath,
              },
            })
          })
      })

    return Promise.all(fetches)
  }
}

function addPlaceholdersToDeferredNodes(
  existingPage: Page,
  page: PageResponse
): PageResponse {
  const { defers = [] } = existingPage

  const prevDefers = defers.map(({ path }) => {
    const node = getIn(existingPage, path)
    const copy = JSON.stringify(node)
    return [path, JSON.parse(copy)]
  })

  return prevDefers.reduce((memo, [path, node]) => {
    return setIn(page, path, node)
  }, page)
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

/**
 * Save and process a rendered view from PropsTemplate. This is the primitive
 * function that `visit` and `remote` calls when it receives a page.
 *
 * If you render a page outside the normal request response cycle, e.g,
 * websocket, you can use this function to save the payload.
 */
export function saveAndProcessPage(
  pageKey: string,
  page: PageResponse
): SaveAndProcessPageThunk {
  return (dispatch, getState) => {
    pageKey = urlToPageKey(pageKey)

    if (page.action === 'handleStreamResponse') {
      // Stream responses normalize their own fragments. We resolve the
      // promise here because fragment responses have deferment disabled.
      dispatch(handleStreamResponse(page))
      return Promise.resolve()
    }

    let nextPage: SaveResponse | GraftResponse = page

    const state = getState()
    if (page.action === 'savePage' && state.pages[pageKey]) {
      const existingPage = createProxy(
        state.pages[pageKey],
        { current: state.fragments },
        new Set(),
        new WeakMap()
      )

      nextPage = JSON.parse(
        JSON.stringify(addPlaceholdersToDeferredNodes(existingPage, nextPage))
      ) as SaveResponse
    }

    page.fragments
      .slice()
      .reverse()
      .forEach((fragment) => {
        const { id, path } = fragment
        const node = getIn(nextPage, path) as JSONMappable | undefined

        if (node && !(typeof node === 'object' && '__id' in node)) {
          nextPage = setIn(nextPage, path, { __id: id })

          dispatch(
            saveFragment({
              fragmentId: id,
              data: node,
              pageKey,
            })
          )
        }
      })

    if (nextPage.action === 'graft') {
      const { data: receivedNode, path, fragmentContext } = nextPage

      if (typeof fragmentContext === 'string') {
        const currentFragment = getState().fragments[fragmentContext]
        if (!currentFragment) {
          throw new Error(
            `Superglue was looking for ${fragmentContext} in your fragments, but could not find it.`
          )
        }

        dispatch(
          updateFragment({
            fragmentId: fragmentContext,
            data: graftNode(currentFragment, receivedNode, path),
          })
        )
      } else {
        const currentPage = getState().pages[pageKey]
        if (!currentPage) {
          throw new Error(
            `Superglue was looking for ${pageKey} in your state, but could not find it in your mapping. Did you forget to pass in a valid pageKey to this.props.remote or this.props.visit?`
          )
        }

        dispatch(
          saveResponse({
            pageKey,
            page: graftNode(currentPage, receivedNode, path),
          })
        )
      }
    } else {
      dispatch(saveResponse({ pageKey, page: nextPage }))
    }

    const hasFetch = typeof fetch != 'undefined'
    if (hasFetch) {
      return dispatch(fetchDeferments(pageKey, nextPage.defers)).then(() =>
        Promise.resolve()
      )
    } else {
      return Promise.resolve()
    }
  }
}

export function preparePageForSave<T extends JSONMappable = JSONMappable>(
  nextPage: GraftResponse<T> | SaveResponse<T>,
  prevPage: Page<T> | undefined,
  prevFragments: AllFragments,
  beforeSave: BeforeSave<T>
): GraftResponse<T> | SaveResponse<T> {
  const existingPage = prevPage
    ? createProxy(
        prevPage,
        { current: prevFragments },
        new Set(),
        new WeakMap()
      )
    : undefined

  nextPage.fragments
    .slice()
    .reverse()
    .forEach((fragment) => {
      const { path } = fragment

      dangerouslyEachIn(nextPage, path, (child, key, nextKey) => {
        if (Array.isArray(child) && key && !key.includes('=')) {
          Object.freeze(child)
        }

        if (nextKey && !nextKey.includes('=') && parseInt(nextKey)) {
          if (Array.isArray(child)) {
            Object.defineProperty(child, nextKey, {
              writable: false,
              configurable: false,
            })
          }

          if (
            typeof child === 'object' &&
            child !== null &&
            !Array.isArray(child)
          ) {
            Object.defineProperty(child, nextKey, {
              writable: false,
              configurable: false,
            })
          }
        }
      })
    })

  return JSON.parse(
    JSON.stringify(beforeSave(existingPage, nextPage), (_key, value) => {
      if (value && typeof value === 'object' && value.__id) {
        return { __id: value.__id }
      }

      return value
    })
  ) as typeof nextPage
}
