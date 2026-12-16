import { urlToPageKey } from '../utils'
import type { Action } from '@reduxjs/toolkit'
import {
  saveResponse,
  copyPage,
  removePage,
  updateContent,
  resetStore,
} from '../actions'
import { AllPages, Page, SaveResponse } from '../types'

function toStoredPage(page: SaveResponse | Page): Page {
  // An already saved page (e.g. after a graft) keeps its savedAt.
  if ('savedAt' in page) {
    return page
  }

  // The fragments index and defers describe the response, not the stored
  // page: the index is used to normalize it, and defers to fetch deferred
  // nodes and keep placeholders, so neither is kept once it's saved.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { fragments, defers, ...storedPage } = page

  return {
    ...storedPage,
    savedAt: Date.now(),
  }
}

function handleSaveResponse(
  state: AllPages,
  pageKey: string,
  page: SaveResponse | Page
): AllPages {
  return {
    ...state,
    [pageKey]: toStoredPage(page),
  }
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
