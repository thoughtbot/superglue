// @vitest-environment node
import { describe, expect, it } from 'vitest'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { createApp } from '../../../../lib/navigators/turbo'
import { createStore } from '../../../../lib/store'
import { useContent } from '../../../../lib/index'
import { buildSaveResponse } from '../../../support/store'

function PostsIndex() {
  const { heading } = useContent()

  return <h1>{heading}</h1>
}

function Layout({ children, onClick, onSubmit }) {
  return (
    <main onClick={onClick} onSubmit={onSubmit}>
      {children}
    </main>
  )
}

function buildVisitAndRemote({ visit, remote }) {
  return { visit, remote }
}

function createServerApp(storeResult, overrides = {}) {
  return createApp({
    _storeResult: storeResult,
    baseUrl: 'http://localhost:3000',
    mapping: { 'posts/index': PostsIndex },
    buildVisitAndRemote,
    initialPage: buildSaveResponse({
      componentIdentifier: 'posts/index',
      data: { heading: 'All posts' },
    }),
    path: '/posts?page=2',
    ...overrides,
  })
}

describe('createApp (turbo navigator) without a window', () => {
  it('renders the initial page with the tree the app builds', () => {
    const storeResult = createStore()
    const { Provider, Outlet, ujs } = createServerApp(storeResult)

    const html = renderToString(
      <Provider>
        <Layout onClick={ujs.onClick} onSubmit={ujs.onSubmit}>
          <Outlet />
        </Layout>
      </Provider>
    )

    expect(typeof window).toEqual('undefined')
    expect(html).toEqual('<main><h1>All posts</h1></main>')
    expect(storeResult.store.getState().superglue.currentPageKey).toEqual(
      '/posts?page=2'
    )
  })

  it('raises without a path for the initial page', () => {
    expect(() => createServerApp(createStore(), { path: undefined })).toThrow(
      'Pass path with initialPage'
    )
  })
})
