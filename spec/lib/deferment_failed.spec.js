import { describe, expect, afterEach, it, vi } from 'vitest'
import fetchMock from 'fetch-mock'
import { saveAndProcessPage } from '../../lib/action_creators'
import { buildStore, initialState } from '../support/store'

fetchMock.mock()

const deferredUrl = '/foo?props_at=data.body'
const deferredFetchUrl =
  'https://example.com/foo?props_at=data.body&format=json'

const pageWith = ({ data, defers, fragments = [] }) => ({
  data,
  csrfToken: 'token',
  assets: [],
  fragments,
  defers,
})

const saveFailingPage = (page, fetchUrl = deferredFetchUrl) => {
  const store = buildStore(initialState())
  fetchMock.mock(fetchUrl, 500)

  return store
    .dispatch(saveAndProcessPage('/foo', page))
    .then(() => store.getState())
}

describe('a failed auto deferment', () => {
  afterEach(() => {
    fetchMock.reset()
    fetchMock.restore()
    vi.restoreAllMocks()
  })

  it('replaces the node with its failed value', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const page = pageWith({
      data: { heading: 'Hi', body: { status: 'pending' } },
      defers: [
        {
          url: deferredUrl,
          path: 'data.body',
          type: 'auto',
          failed: { status: 'failed' },
        },
      ],
    })

    return saveFailingPage(page).then((state) => {
      expect(state.pages['/foo'].data).toEqual({
        heading: 'Hi',
        body: { status: 'failed' },
      })
      expect(warn).not.toHaveBeenCalled()
    })
  })

  it('replaces the node with a failed array', () => {
    const page = pageWith({
      data: { body: [] },
      defers: [
        {
          url: deferredUrl,
          path: 'data.body',
          type: 'auto',
          failed: [{ id: 0, text: 'Could not load' }],
        },
      ],
    })

    return saveFailingPage(page).then((state) => {
      expect(state.pages['/foo'].data.body).toEqual([
        { id: 0, text: 'Could not load' },
      ])
    })
  })

  it('replaces the node with a failed null', () => {
    const page = pageWith({
      data: { body: {} },
      defers: [
        { url: deferredUrl, path: 'data.body', type: 'auto', failed: null },
      ],
    })

    return saveFailingPage(page).then((state) => {
      expect(state.pages['/foo'].data.body).toBeNull()
    })
  })

  it('replaces the node when the request itself fails', () => {
    const store = buildStore(initialState())
    fetchMock.mock(deferredFetchUrl, {
      throws: new TypeError('Failed to fetch'),
    })
    const page = pageWith({
      data: { body: {} },
      defers: [
        {
          url: deferredUrl,
          path: 'data.body',
          type: 'auto',
          failed: { status: 'failed' },
        },
      ],
    })

    return store.dispatch(saveAndProcessPage('/foo', page)).then(() => {
      expect(store.getState().pages['/foo'].data.body).toEqual({
        status: 'failed',
      })
    })
  })

  it('keeps the placeholder and warns without a failed value', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const page = pageWith({
      data: { body: { status: 'pending' } },
      defers: [{ url: deferredUrl, path: 'data.body', type: 'auto' }],
    })

    return saveFailingPage(page).then((state) => {
      expect(state.pages['/foo'].data.body).toEqual({ status: 'pending' })
      expect(warn).toHaveBeenCalledWith(
        `Superglue could not load the deferment at ${deferredUrl}`,
        expect.anything()
      )
    })
  })

  it('replaces only the keyed array element that failed', () => {
    const page = pageWith({
      data: { posts: [{ id: 1 }, { id: 2 }] },
      defers: [
        {
          url: '/foo?props_at=data.posts.id%3D1',
          path: 'data.posts.id=1',
          type: 'auto',
          failed: { id: 1, status: 'failed' },
        },
      ],
    })

    return saveFailingPage(
      page,
      'https://example.com/foo?props_at=data.posts.id%3D1&format=json'
    ).then((state) => {
      expect(state.pages['/foo'].data.posts).toEqual([
        { id: 1, status: 'failed' },
        { id: 2 },
      ])
    })
  })

  it('replaces the node inside the fragment its path passes through', () => {
    const page = pageWith({
      data: { sidebar: { body: { status: 'pending' } } },
      fragments: [{ id: 'sidebar', path: 'data.sidebar' }],
      defers: [
        {
          url: '/foo?props_at=data.sidebar.body',
          path: 'data.sidebar.body',
          type: 'auto',
          failed: { status: 'failed' },
        },
      ],
    })

    return saveFailingPage(
      page,
      'https://example.com/foo?props_at=data.sidebar.body&format=json'
    ).then((state) => {
      expect(state.pages['/foo'].data.sidebar).toEqual({ __id: 'sidebar' })
      expect(state.fragments.sidebar).toEqual({ body: { status: 'failed' } })
    })
  })

  it('replaces the fragment when the deferred node is one', () => {
    const page = pageWith({
      data: { body: { status: 'pending' } },
      fragments: [{ id: 'body', path: 'data.body' }],
      defers: [
        {
          url: deferredUrl,
          path: 'data.body',
          type: 'auto',
          failed: { status: 'failed' },
        },
      ],
    })

    return saveFailingPage(page).then((state) => {
      expect(state.pages['/foo'].data.body).toEqual({ __id: 'body' })
      expect(state.fragments.body).toEqual({ status: 'failed' })
    })
  })
  it('warns, without throwing, when the node is no longer there', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const page = pageWith({
      data: { body: {} },
      defers: [
        {
          url: '/foo?props_at=data.gone.body',
          path: 'data.gone.body',
          type: 'auto',
          failed: { status: 'failed' },
        },
      ],
    })

    return saveFailingPage(
      page,
      'https://example.com/foo?props_at=data.gone.body&format=json'
    ).then((state) => {
      expect(state.pages['/foo'].data).toEqual({ body: {} })
      expect(warn).toHaveBeenCalledWith(
        'Superglue could not find data.gone.body to put its failed value in',
        expect.anything()
      )
    })
  })
})
