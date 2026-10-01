import { setIn, urlToPageKey } from '../utils'
import type { Action } from '@reduxjs/toolkit'
import {
  saveResponse,
  handleGraft,
  copyPage,
  removePage,
  updateContent,
  resetStore,
} from '../actions'
import {
  AllPages,
  Page,
  SaveResponse,
  GraftResponse,
  JSONMappable,
} from '../types'

function handleSaveResponse(
  state: AllPages,
  pageKey: string,
  page: SaveResponse
): AllPages {
  state = { ...state }

  // The fragments index describes the response, not the stored page, so it
  // is not kept once the response has been normalized.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { fragments, ...pageWithoutFragments } = page
  const nextPage: Page = {
    ...pageWithoutFragments,
    savedAt: Date.now(),
  }
  state[pageKey] = nextPage

  return state
}

export function graftNodeOntoTarget<T extends JSONMappable>(
  state: T,
  pageKey: string,
  node: JSONMappable,
  pathToNode: string
): T {
  if (!node) {
    console.warn(
      'There was no node returned in the response. Do you have the correct key path in your props_at?'
    )
    return state
  }

  if (!pathToNode || !pageKey) {
    return state
  }
  const fullPathToNode = [pageKey, pathToNode].join('.')
  return setIn(state, fullPathToNode, node)
}

function handleGraftResponse(
  state: AllPages,
  pageKey: string,
  page: GraftResponse
): AllPages {
  const currentPage = state[pageKey]
  if (!currentPage) {
    const error = new Error(
      `Superglue was looking for ${pageKey} in your state, but could not find it in your mapping. Did you forget to pass in a valid pageKey to this.props.remote or this.props.visit?`
    )
    throw error
  }
  const { data: receivedNode, path: pathToNode } = page

  return graftNodeOntoTarget(state, pageKey, receivedNode, pathToNode)
}

export function pageReducer(state: AllPages = {}, action: Action): AllPages {
  if (action.type === resetStore.type) {
    return {}
  }

  if (removePage.match(action)) {
    const { pageKey } = action.payload
    const nextState = { ...state }
    delete nextState[pageKey]

    return nextState
  }

  if (copyPage.match(action)) {
    const nextState = { ...state }
    const { from, to } = action.payload

    nextState[urlToPageKey(to)] = JSON.parse(JSON.stringify(nextState[from]))

    return nextState
  }

  if (handleGraft.match(action)) {
    const { pageKey, page } = action.payload

    return handleGraftResponse(state, pageKey, page)
  }

  if (saveResponse.match(action)) {
    const { pageKey, page } = action.payload
    const nextState = handleSaveResponse(state, pageKey, page)
    return nextState
  }

  if (updateContent.match(action)) {
    const { pageKey, data } = action.payload
    const currentPage = state[pageKey]
    if (!currentPage) return state

    return {
      ...state,
      [pageKey]: {
        ...currentPage,
        data,
      },
    }
  }

  return state
}
