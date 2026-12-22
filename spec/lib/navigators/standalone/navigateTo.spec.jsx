import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { render, act } from '@testing-library/react'
import { createMemoryHistory } from 'history'
import { createApp } from '../../../../lib/navigators/standalone'
import { createStore } from '../../../../lib/store'
import { saveResponse } from '../../../../lib/actions'

function buildPage(componentIdentifier) {
  return {
    data: {},
    componentIdentifier,
    csrfToken: 'token',
    assets: [],
    fragments: [],
    defers: [],
  }
}

function bootApp() {
  const storeResult = createStore()
  let navigateTo = null
  const app = createApp({
    initialPage: buildPage('home'),
    baseUrl: 'https://example.com',
    path: '/home',
    mapping: {
      home: () => <p>home</p>,
      a: () => <p>a</p>,
      b: () => <p>b</p>,
    },
    history: createMemoryHistory(),
    buildVisitAndRemote: (context) => {
      navigateTo = context.navigateTo
      return { visit: context.visit, remote: context.remote }
    },
    _storeResult: storeResult,
  })

  render(
    <app.Provider>
      <app.Outlet />
    </app.Provider>
  )

  return { store: storeResult.store, navigateTo }
}

describe('createApp (standalone navigator)', () => {
  it('takes the CSRF token from the initial page', () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const { store } = bootApp()

    expect(store.getState().superglue.csrfToken).toEqual('token')
  })
})

describe('createApp navigateTo (standalone navigator)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('replaces the page navigated to last', () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const { store, navigateTo } = bootApp()
    store.dispatch(saveResponse({ pageKey: '/a', page: buildPage('a') }))
    store.dispatch(saveResponse({ pageKey: '/b', page: buildPage('b') }))

    act(() => {
      navigateTo('/a')
    })
    act(() => {
      navigateTo('/b', { action: 'replace' })
    })

    expect(store.getState().superglue.currentPageKey).toEqual('/b')
    expect(Object.keys(store.getState().pages).sort()).toEqual(['/b', '/home'])
  })
})
