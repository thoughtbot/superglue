import { describe, expect, it, vi, afterEach } from 'vitest'
import { createStore } from '../../lib/store'
import {
  beforeFetch,
  beforeVisit,
  beforeRemote,
  visitEnd,
} from '../../lib/actions'

describe('createStore', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  function buildFetchArgs() {
    const controller = new AbortController()
    const body = new FormData()
    body.append('title', 'Hello')

    return [
      '/posts?format=json',
      { method: 'POST', body, signal: controller.signal },
    ]
  }

  it.each([
    ['beforeFetch', beforeFetch({ fetchArgs: buildFetchArgs() })],
    [
      'beforeVisit',
      beforeVisit({ currentPageKey: '/posts', fetchArgs: buildFetchArgs() }),
    ],
    [
      'beforeRemote',
      beforeRemote({ currentPageKey: '/posts', fetchArgs: buildFetchArgs() }),
    ],
    ['visitEnd', visitEnd({ fetchArgs: buildFetchArgs() })],
  ])('allows non-serializable fetchArgs in %s', (_name, action) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { store } = createStore()

    store.dispatch(action)

    expect(consoleError).not.toHaveBeenCalled()
  })
})
