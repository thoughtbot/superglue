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
              fragments: [],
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
              fragments: [],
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
              fragments: [{ id: 'info', path: 'data.foo.bar' }],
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

      // Simulates the output of preparePageForSave after beforeSave copied
      // a fragment ref from prevPage: data.sidebar is already {__id: 'sidebar_1'}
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
            page: page,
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
            page: page,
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
            page: page,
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
            page: page,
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
            page: page,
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
            page: page,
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
