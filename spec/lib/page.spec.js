import { describe, expect, afterEach, it } from 'vitest'
import fetchMock from 'fetch-mock'
import { saveAndProcessPage } from '../../lib/action_creators'
import { saveResponse } from '../../lib/actions'
import {
  buildStore,
  allSuperglueActions,
  buildSuperglueState,
  initialState,
} from '../support/store'

fetchMock.mock()

describe('page', () => {
  describe('saveResponse', () => {
    it('fires SAVE_RESPONSE', () => {
      const pageKey = '/test'
      const page = { foo: 'bar' }

      const action = saveResponse({
        pageKey,
        page,
      })

      expect(action).toEqual({
        type: '@@superglue/SAVE_RESPONSE',
        payload: {
          pageKey,
          page,
        },
      })
    })
  })

  describe('saveAndProcessPage', () => {
    afterEach(() => {
      fetchMock.reset()
      fetchMock.restore()
    })

    it('fires SAVE_RESPONSE and process a page', () => {
      const page = {
        data: { heading: 'Some heading 2' },
        csrfToken: 'token',
        assets: [],
        fragments: [],
      }
      const store = buildStore(initialState())
      const expectedActions = [
        {
          type: '@@superglue/SAVE_RESPONSE',
          payload: {
            pageKey: '/foo',
            page: {
              data: { heading: 'Some heading 2' },
              csrfToken: 'token',
              assets: [],
            },
          },
        },
      ]

      return store.dispatch(saveAndProcessPage('/foo', page)).then(() => {
        expect(allSuperglueActions(store)).toEqual(expectedActions)
      })
    })

    it('uses existing deferred nodes as placeholders when there is already a page in the store', () => {
      const initialState = () => {
        return {
          pages: {
            '/foo': {
              data: {
                foo: {
                  bar: {
                    greetings: 'hello world',
                  },
                },
              },
              defers: [
                { url: '/foo?props_at=data.foo.bar', path: 'data.foo.bar' },
              ],
              fragments: [],
            },
          },
          superglue: buildSuperglueState(),
        }
      }

      const store = buildStore(initialState())

      const receivedPage = {
        data: {
          foo: {
            baz: { name: 'john' },
            bar: {},
          },
        },
        defers: [{ url: '/foo?props_at=data.foo.bar', path: 'data.foo.bar' }],
        fragments: [],
        action: 'savePage',
      }

      const expectedActions = [
        {
          type: '@@superglue/SAVE_RESPONSE',
          payload: {
            pageKey: '/foo',
            page: {
              data: {
                foo: {
                  baz: { name: 'john' },
                  bar: {
                    greetings: 'hello world',
                  },
                },
              },
              defers: [
                { url: '/foo?props_at=data.foo.bar', path: 'data.foo.bar' },
              ],
              action: 'savePage',
            },
          },
        },
      ]

      return store
        .dispatch(saveAndProcessPage('/foo', receivedPage))
        .then(() => {
          expect(allSuperglueActions(store)).toEqual(expectedActions)
        })
    })

    it('keeps fragment refs inside a deferred placeholder', async () => {
      const store = buildStore({
        ...initialState(),
        pages: {
          '/bar': {
            data: { metrics: { total: 5, author: { __id: 'user_1' } } },
            defers: [
              { url: '/bar?props_at=data.metrics', path: 'data.metrics' },
            ],
            savedAt: 1,
          },
        },
        fragments: { user_1: { name: 'Ada' } },
      })

      const receivedPage = {
        data: { metrics: { total: 0 }, title: 'Dashboard' },
        defers: [{ url: '/bar?props_at=data.metrics', path: 'data.metrics' }],
        fragments: [],
        action: 'savePage',
      }

      await store.dispatch(saveAndProcessPage('/bar', receivedPage))

      expect(store.getState().pages['/bar'].data).toEqual({
        metrics: { total: 5, author: { __id: 'user_1' } },
        title: 'Dashboard',
      })
    })

    it('keeps a deferred placeholder that is a fragment as a ref', async () => {
      const store = buildStore({
        ...initialState(),
        pages: {
          '/bar': {
            data: { metrics: { __id: 'metrics_1' } },
            defers: [
              { url: '/bar?props_at=data.metrics', path: 'data.metrics' },
            ],
            savedAt: 1,
          },
        },
        fragments: { metrics_1: { total: 5 } },
      })

      const receivedPage = {
        data: { metrics: { total: 0 } },
        defers: [{ url: '/bar?props_at=data.metrics', path: 'data.metrics' }],
        fragments: [],
        action: 'savePage',
      }

      await store.dispatch(saveAndProcessPage('/bar', receivedPage))

      const { pages, fragments } = store.getState()
      expect(pages['/bar'].data.metrics).toEqual({ __id: 'metrics_1' })
      expect(fragments.metrics_1).toEqual({ total: 5 })
    })

    it('keeps every deferred placeholder when there are several', async () => {
      const store = buildStore({
        ...initialState(),
        pages: {
          '/bar': {
            data: { metrics: { total: 5 }, feed: { items: ['a'] } },
            defers: [
              { url: '/bar?props_at=data.metrics', path: 'data.metrics' },
              { url: '/bar?props_at=data.feed', path: 'data.feed' },
            ],
            savedAt: 1,
          },
        },
        fragments: {},
      })

      const receivedPage = {
        data: { metrics: { total: 0 }, feed: { items: [] } },
        defers: [
          { url: '/bar?props_at=data.metrics', path: 'data.metrics' },
          { url: '/bar?props_at=data.feed', path: 'data.feed' },
        ],
        fragments: [],
        action: 'savePage',
      }

      await store.dispatch(saveAndProcessPage('/bar', receivedPage))

      expect(store.getState().pages['/bar'].data).toEqual({
        metrics: { total: 5 },
        feed: { items: ['a'] },
      })
    })

    it('saves fresh data at a path deferred before but rendered in full now', async () => {
      const store = buildStore({
        ...initialState(),
        pages: {
          '/bar': {
            data: { metrics: { total: 5 } },
            defers: [
              { url: '/bar?props_at=data.metrics', path: 'data.metrics' },
            ],
            savedAt: 1,
          },
        },
        fragments: {},
      })

      await store.dispatch(
        saveAndProcessPage('/bar', {
          data: { metrics: { total: 7 } },
          defers: [],
          fragments: [],
          action: 'savePage',
        })
      )

      expect(store.getState().pages['/bar'].data).toEqual({
        metrics: { total: 7 },
      })
    })

    it('keeps the stored data at a path rendered before but deferred now', async () => {
      const store = buildStore({
        ...initialState(),
        pages: {
          '/bar': {
            data: { metrics: { total: 5 } },
            defers: [],
            savedAt: 1,
          },
        },
        fragments: {},
      })

      await store.dispatch(
        saveAndProcessPage('/bar', {
          data: { metrics: { total: 0 } },
          defers: [
            {
              url: '/bar?props_at=data.metrics',
              path: 'data.metrics',
              type: 'manual',
            },
          ],
          fragments: [],
          action: 'savePage',
        })
      )

      expect(store.getState().pages['/bar'].data).toEqual({
        metrics: { total: 5 },
      })
    })

    it('keeps the server placeholder for a deferred path the stored page does not have', async () => {
      const store = buildStore({
        ...initialState(),
        pages: {
          '/bar': {
            data: { title: 'Bar' },
            defers: [],
            savedAt: 1,
          },
        },
        fragments: {},
      })

      await store.dispatch(
        saveAndProcessPage('/bar', {
          data: { title: 'Bar', reports: { chart: { points: [] } } },
          defers: [
            {
              url: '/bar?props_at=data.reports.chart',
              path: 'data.reports.chart',
              type: 'manual',
            },
          ],
          fragments: [],
          action: 'savePage',
        })
      )

      expect(store.getState().pages['/bar'].data).toEqual({
        title: 'Bar',
        reports: { chart: { points: [] } },
      })
    })

    it('uses existing fragment nodes as placeholders for deferred fragments', () => {
      const initialState = () => {
        return {
          pages: {
            '/bar': {
              data: {
                foo: {
                  __id: 'info',
                },
              },
              defers: [
                { url: '/bar?props_at=data.foo.bar', path: 'data.foo.bar' },
              ],
              fragments: [{ type: 'info', path: 'data.foo.bar' }],
            },
          },
          fragments: {
            info: {
              bar: {
                greetings: 'existing greeting',
              },
            },
          },
        }
      }

      const store = buildStore(initialState())

      const receivedPage = {
        data: {
          foo: {
            bar: {
              greetings: 'This is a placeholder',
            },
          },
          baz: 'received',
        },
        defers: [{ url: '/bar?props_at=data.foo.bar', path: 'data.foo.bar' }],
        fragments: [{ id: 'info', path: 'data.foo.bar' }],
        action: 'savePage',
      }

      const expectedActions = [
        {
          payload: {
            data: {
              greetings: 'existing greeting',
            },
            fragmentId: 'info',
            pageKey: '/bar',
          },
          type: '@@superglue/SAVE_FRAGMENT',
        },
        {
          type: '@@superglue/SAVE_RESPONSE',
          payload: {
            pageKey: '/bar',
            page: {
              data: {
                foo: {
                  bar: {
                    __id: 'info',
                  },
                },
                baz: 'received',
              },
              defers: [
                { url: '/bar?props_at=data.foo.bar', path: 'data.foo.bar' },
              ],
              action: 'savePage',
            },
          },
        },
      ]

      return store
        .dispatch(saveAndProcessPage('/bar', receivedPage))
        .then(() => {
          expect(allSuperglueActions(store)).toEqual(expectedActions)
        })
    })

    it('saves the fragment a graft lands in for the page, so eviction tracks it', async () => {
      const store = buildStore({
        pages: {
          '/posts/1': {
            data: { comment: { __id: 'comment_1' } },
            savedAt: 1,
          },
        },
        fragments: {
          comment_1: { body: 'hello', details: { likes: 1 } },
        },
        superglue: buildSuperglueState({ currentPageKey: '/posts/1' }),
      })

      await store.dispatch(
        saveAndProcessPage('/posts/1', {
          action: 'graft',
          path: 'details.likes',
          fragmentContext: 'comment_1',
          data: 9,
          fragments: [],
          defers: [],
        })
      )

      const fragmentActions = allSuperglueActions(store).filter((action) =>
        action.type.includes('FRAGMENT')
      )
      expect(fragmentActions).toEqual([
        {
          type: '@@superglue/SAVE_FRAGMENT',
          payload: {
            fragmentId: 'comment_1',
            data: { body: 'hello', details: { likes: 9 } },
            pageKey: '/posts/1',
          },
        },
      ])
    })

    it('tracks fragments for a page saved for the first time', async () => {
      const store = buildStore({
        pages: {},
        fragments: {},
        superglue: buildSuperglueState({ currentPageKey: '/posts/1' }),
      })

      await store.dispatch(
        saveAndProcessPage('/posts/1', {
          action: 'savePage',
          data: { comment: { body: 'hello' } },
          fragments: [{ id: 'comment_1', path: 'data.comment' }],
          defers: [],
        })
      )

      const fragmentActions = allSuperglueActions(store).filter((action) =>
        action.type.includes('FRAGMENT')
      )
      expect(fragmentActions).toEqual([
        {
          type: '@@superglue/SAVE_FRAGMENT',
          payload: {
            fragmentId: 'comment_1',
            data: { body: 'hello' },
            pageKey: '/posts/1',
          },
        },
      ])
    })

    it('skips fragments whose path is already collapsed to an __id stub', () => {
      const initialState = () => {
        return {
          pages: {
            '/foo': {
              data: {},
              fragments: [],
            },
          },
          fragments: {
            sidebar_1: {
              title: 'existing sidebar',
              header: { text: 'existing header' },
            },
          },
          superglue: buildSuperglueState({ currentPageKey: '/foo' }),
        }
      }

      const store = buildStore(initialState())

      // Simulates a response where a deferred node's placeholder already put
      // a fragment ref in place: data.sidebar is already {__id: 'sidebar_1'}
      // but the fragments array still lists both parent and nested fragments.
      const receivedPage = {
        data: {
          sidebar: { __id: 'sidebar_1' },
        },
        fragments: [
          { id: 'sidebar_1', path: 'data.sidebar' },
          { id: 'header_1', path: 'data.sidebar.header' },
        ],
        action: 'savePage',
      }

      return store
        .dispatch(saveAndProcessPage('/foo', receivedPage))
        .then(() => {
          const saveFragmentActions = allSuperglueActions(store).filter(
            (a) => a.type === '@@superglue/SAVE_FRAGMENT'
          )

          expect(saveFragmentActions).toEqual([])
        })
    })

    it('handles deferments on the page and saves the grafted page', () => {
      const store = buildStore({
        ...initialState(),
        pages: {
          '/foo': {
            fragments: [],
          },
        },
      })

      const page = {
        data: { heading: 'Some heading 2' },
        csrfToken: 'token',
        assets: [],
        fragments: [],
        defers: [{ url: '/foo?props_at=body', type: 'auto' }],
      }

      const expectedActions = [
        {
          type: '@@superglue/SAVE_RESPONSE',
          payload: {
            pageKey: '/foo',
            page: withoutFragmentsIndex(page),
          },
        },
        {
          type: '@@superglue/BEFORE_REMOTE',
          payload: expect.any(Object),
        },
        {
          type: '@@superglue/BEFORE_FETCH',
          payload: expect.any(Object),
        },
        {
          type: '@@superglue/RECEIVE_RESPONSE',
          payload: expect.any(Object),
        },
        {
          type: '@@superglue/SAVE_RESPONSE',
          payload: {
            pageKey: '/foo',
            page: expect.objectContaining({
              body: 'success',
              savedAt: expect.any(Number),
            }),
          },
        },
        {
          type: '@@superglue/GRAFTING_SUCCESS',
          payload: expect.any(Object),
        },
      ]

      fetchMock.mock('https://example.com/foo?props_at=body&format=json', {
        body: JSON.stringify({
          data: 'success',
          action: 'graft',
          path: 'body',
          csrfToken: 'token',
          fragments: [],
          assets: [],
          defers: [],
        }),
        headers: {
          'content-type': 'application/json',
        },
      })

      return store.dispatch(saveAndProcessPage('/foo', page)).then(() => {
        expect(allSuperglueActions(store)).toEqual(expectedActions)
      })
    })

    it('does not handle deferments when using SSR', () => {
      const prevFetch = global.fetch
      global.fetch = undefined

      const store = buildStore({
        ...initialState(),
        pages: {
          '/foo': {
            fragments: [],
          },
        },
      })

      const page = {
        data: { heading: 'Some heading 2' },
        csrfToken: 'token',
        assets: [],
        defers: [{ url: '/foo?props_at=body', type: 'auto' }],
        fragments: [],
      }

      const expectedActions = [
        {
          type: '@@superglue/SAVE_RESPONSE',
          payload: {
            pageKey: '/foo',
            page: withoutFragmentsIndex(page),
          },
        },
      ]

      return store.dispatch(saveAndProcessPage('/foo', page)).then(() => {
        global.fetch = prevFetch
        expect(allSuperglueActions(store)).toEqual(expectedActions)
      })
    })

    it('handles deferments on the page and fires user defined success', () => {
      const store = buildStore({
        ...initialState(),
        pages: {
          '/foo': {
            fragments: [],
          },
        },
      })

      const page = {
        data: { heading: 'Some heading 2', body: {} },
        csrfToken: 'token',
        assets: [],
        fragments: [],
        defers: [
          {
            url: '/foo?props_at=body',
            type: 'auto',
            successAction: 'FOOBAR',
          },
        ],
      }

      const expectedActions = [
        {
          type: '@@superglue/SAVE_RESPONSE',
          payload: {
            pageKey: '/foo',
            page: withoutFragmentsIndex(page),
          },
        },
        {
          type: '@@superglue/BEFORE_REMOTE',
          payload: expect.any(Object),
        },
        {
          type: '@@superglue/BEFORE_FETCH',
          payload: expect.any(Object),
        },
        {
          type: '@@superglue/RECEIVE_RESPONSE',
          payload: expect.any(Object),
        },
        {
          type: '@@superglue/SAVE_RESPONSE',
          payload: {
            pageKey: '/foo',
            page: expect.objectContaining({
              body: 'success',
              savedAt: expect.any(Number),
            }),
          },
        },
        {
          type: 'FOOBAR',
          payload: expect.any(Object),
        },
      ]

      fetchMock.mock('https://example.com/foo?props_at=body&format=json', {
        body: JSON.stringify({
          data: 'success',
          action: 'graft',
          path: 'body',
          csrfToken: 'token',
          fragments: [],
          assets: [],
          defers: [],
        }),
        headers: {
          'content-type': 'application/json',
        },
      })

      return store.dispatch(saveAndProcessPage('/foo', page)).then(() => {
        expect(allSuperglueActions(store)).toEqual(expectedActions)
      })
    })

    it('ignores manual deferments on the page', () => {
      const store = buildStore({
        ...initialState(),
        pages: {
          '/foo': {
            fragments: [],
          },
        },
      })

      const page = {
        data: { heading: 'Some heading 2' },
        csrfToken: 'token',
        assets: [],
        fragments: [],
        defers: [
          { url: '/some_defered_request?props_at=body', type: 'manual' },
        ],
      }

      const expectedActions = [
        {
          type: '@@superglue/SAVE_RESPONSE',
          payload: {
            pageKey: '/foo',
            page: withoutFragmentsIndex(page),
          },
        },
      ]

      return store.dispatch(saveAndProcessPage('/foo', page)).then(() => {
        expect(allSuperglueActions(store)).toEqual(expectedActions)
      })
    })

    it('grafts onto a page whose key contains a dot', () => {
      const store = buildStore({
        ...initialState(),
        pages: {
          '/files/report.pdf': { data: { summary: {} }, savedAt: 1000 },
        },
      })

      const page = {
        data: { pages: 3 },
        action: 'graft',
        path: 'data.summary',
        csrfToken: '',
        assets: [],
        defers: [],
        fragments: [],
      }

      return store
        .dispatch(saveAndProcessPage('/files/report.pdf', page))
        .then(() => {
          expect(store.getState().pages['/files/report.pdf'].data).toEqual({
            summary: { pages: 3 },
          })
        })
    })

    it('saves the grafted page', () => {
      const store = buildStore({
        ...initialState(),
        pages: {
          '/foo': {
            heading: {
              cart: {},
            },
            savedAt: 1000,
          },
        },
      })

      const page = {
        data: 'success',
        action: 'graft',
        path: 'heading.cart',
        csrfToken: '',
        assets: [],
        defers: [],
        fragments: [],
      }

      const expectedActions = [
        {
          type: '@@superglue/SAVE_RESPONSE',
          payload: {
            pageKey: '/foo',
            page: {
              heading: {
                cart: 'success',
              },
              savedAt: 1000,
            },
          },
        },
      ]

      return store.dispatch(saveAndProcessPage('/foo', page)).then(() => {
        expect(allSuperglueActions(store)).toEqual(expectedActions)
      })
    })

    //TODO: add tests for when type is mannual

    it('fires a GRAFTING_ERROR when a fetch fails', () => {
      const store = buildStore({
        ...initialState(),
        pages: {
          '/foo': {},
        },
      })

      const page = {
        data: { heading: 'Some heading 2' },
        csrfToken: 'token',
        assets: [],
        fragments: [],
        defers: [{ url: '/some_defered_request?props_at=body', type: 'auto' }],
      }

      const expectedActions = [
        {
          type: '@@superglue/SAVE_RESPONSE',
          payload: {
            pageKey: '/foo',
            page: withoutFragmentsIndex(page),
          },
        },
        {
          type: '@@superglue/BEFORE_REMOTE',
          payload: expect.any(Object),
        },
        {
          type: '@@superglue/BEFORE_FETCH',
          payload: expect.any(Object),
        },
        {
          type: '@@superglue/ERROR',
          payload: expect.any(Object),
        },
        {
          type: '@@superglue/GRAFTING_ERROR',
          payload: {
            url: '/some_defered_request?props_at=body',
            pageKey: '/foo',
            err: expect.any(Object),
            keyPath: 'body',
          },
        },
      ]

      fetchMock.mock(
        'https://example.com/some_defered_request?props_at=body&format=json',
        500
      )

      return store.dispatch(saveAndProcessPage('/foo', page)).then(() => {
        expect(allSuperglueActions(store)).toEqual(expectedActions)
      })
    })

    it('fires a GRAFTING_ERROR when a fetch gets an error response', () => {
      const store = buildStore({
        ...initialState(),
        pages: {
          '/foo': {},
        },
      })

      const page = {
        data: { heading: 'Some heading 2' },
        csrfToken: 'token',
        assets: [],
        fragments: [],
        defers: [{ url: '/some_defered_request?props_at=body', type: 'auto' }],
      }

      const expectedActions = [
        {
          type: '@@superglue/SAVE_RESPONSE',
          payload: {
            pageKey: '/foo',
            page: withoutFragmentsIndex(page),
          },
        },
        {
          type: '@@superglue/BEFORE_REMOTE',
          payload: expect.any(Object),
        },
        {
          type: '@@superglue/BEFORE_FETCH',
          payload: expect.any(Object),
        },
        {
          type: '@@superglue/ERROR',
          payload: expect.any(Object),
        },
        {
          type: '@@superglue/GRAFTING_ERROR',
          payload: {
            url: '/some_defered_request?props_at=body',
            pageKey: '/foo',
            err: expect.any(Object),
            keyPath: 'body',
          },
        },
      ]

      fetchMock.mock(
        'https://example.com/some_defered_request?props_at=body&format=json',
        {
          status: 500,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ status: 500, error: 'Internal Server Error' }),
        }
      )

      return store.dispatch(saveAndProcessPage('/foo', page)).then(() => {
        expect(allSuperglueActions(store)).toEqual(expectedActions)
      })
    })

    it('fires a user defined error when a fetch fails', () => {
      const store = buildStore({
        ...initialState(),
        pages: {
          '/foo': {},
        },
      })

      const page = {
        data: { heading: 'Some heading 2' },
        csrfToken: 'token',
        assets: [],
        fragments: [],
        defers: [
          {
            url: '/some_defered_request?props_at=body',
            type: 'auto',
            failAction: 'FOOBAR',
          },
        ],
      }

      const expectedActions = [
        {
          type: '@@superglue/SAVE_RESPONSE',
          payload: {
            pageKey: '/foo',
            page: withoutFragmentsIndex(page),
          },
        },
        {
          type: '@@superglue/BEFORE_REMOTE',
          payload: expect.any(Object),
        },
        {
          type: '@@superglue/BEFORE_FETCH',
          payload: expect.any(Object),
        },
        {
          type: '@@superglue/ERROR',
          payload: expect.any(Object),
        },
        {
          type: 'FOOBAR',
          payload: {
            url: '/some_defered_request?props_at=body',
            pageKey: '/foo',
            err: expect.any(Object),
            keyPath: 'body',
          },
        },
      ]

      fetchMock.mock(
        'https://example.com/some_defered_request?props_at=body&format=json',
        500
      )

      return store.dispatch(saveAndProcessPage('/foo', page)).then(() => {
        expect(allSuperglueActions(store)).toEqual(expectedActions)
      })
    })

    it('saves fragments inside a stream response once', async () => {
      const store = buildStore({
        ...initialState(),
        pages: {
          '/chat': { data: { messages: { __id: 'messages' } }, savedAt: 1 },
        },
        fragments: { messages: [] },
      })

      const streamResponse = {
        data: [
          {
            handler: 'append',
            fragmentIds: ['messages'],
            data: { id: 1, author: { name: 'Ada' } },
            options: {},
          },
        ],
        fragments: [{ id: 'author_1', path: 'data.0.data.author' }],
        assets: [],
        csrfToken: 'token',
        action: 'handleStreamResponse',
        flash: {},
      }

      await store.dispatch(saveAndProcessPage('/chat', streamResponse))

      const { fragments } = store.getState()
      expect(fragments.author_1).toEqual({ name: 'Ada' })
      expect(fragments.messages).toEqual([
        { id: 1, author: { __id: 'author_1' } },
      ])
    })

    it('handles a streamResponse', () => {
      const page = {
        data: {
          body: {
            footer: {
              note: 'buy paper',
            },
          },
          sideBar: {
            message: 'hello',
          },
          notFragment: {
            chart: 'this should be ignored',
          },
        },
        csrfToken: 'token',
        assets: [],
        action: 'handleFagments',
        fragments: [
          { id: 'footer', path: 'data.body.footer' },
          { id: 'side', path: 'data.sideBar' },
        ],
      }
      const store = buildStore(initialState())

      return store.dispatch(saveAndProcessPage('/foo', page)).then(() => {
        expect(store.getState()).toMatchObject({
          fragments: {
            footer: {
              note: 'buy paper',
            },
            side: {
              message: 'hello',
            },
          },
          pages: {},
        })
      })
    })

    it('does not mutate the original fragments', () => {
      const fragments = [
        { id: 'first', path: 'data.first' },
        { id: 'second', path: 'data.second' },
        { id: 'third', path: 'data.third' },
      ]

      const page = {
        data: {
          first: { value: 'one' },
          second: { value: 'two' },
          third: { value: 'three' },
        },
        csrfToken: 'token',
        assets: [],
        defers: [],
        fragments,
      }

      const store = buildStore(initialState())
      const originalOrder = [...fragments]

      return store.dispatch(saveAndProcessPage('/foo', page)).then(() => {
        expect(fragments).toEqual(originalOrder)
      })
    })
  })
})

// The response's fragments index is used to normalize it, and isn't saved.
function withoutFragmentsIndex(page) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { fragments, ...savedPage } = page
  return savedPage
}
