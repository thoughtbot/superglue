import { describe, expect, it, vi } from 'vitest'
import { pageReducer } from '../../lib/reducers'

describe('page reducer', () => {
  describe('SUPERGLUE_HANDLE_GRAFT', () => {
    describe('when receiving a page with fragments', () => {
      it('does not store the received fragments index on the page', () => {
        const prevState = {
          '/foo': {
            data: {
              a: { b: { c: {} } },
            },
          },
        }

        const receivedPage = {
          data: { title: 'header' },
          path: 'data.a.b.c',
          fragments: [{ id: 'header', path: 'data' }],
        }

        const nextState = pageReducer(prevState, {
          type: '@@superglue/HANDLE_GRAFT',
          payload: {
            pageKey: '/foo',
            page: receivedPage,
          },
        })

        expect(nextState).toEqual({
          '/foo': {
            data: {
              a: { b: { c: { title: 'header' } } },
            },
          },
        })
      })
    })

    describe('grafting a received node onto the page', () => {
      it('returns the state when pathToNode is empty', () => {
        const prevState = {
          '/foo': {
            data: { a: { b: { c: {} } } },
            fragments: [],
          },
        }
        const receivedPage = {
          data: { foo: 1 },
          fragments: [],
        }
        const nextState = pageReducer(prevState, {
          type: '@@superglue/HANDLE_GRAFT',
          payload: {
            pageKey: '/foo',
            page: receivedPage,
          },
        })
        expect(nextState).toEqual(prevState)
      })

      it('grafts a received node onto the current page', () => {
        const prevState = {
          '/foo': {
            data: { a: { b: { c: {} } } },
            fragments: [],
          },
        }

        const receivedPage = {
          data: { foo: 1 },
          path: 'data.a.b.c',
          fragments: [],
        }

        const nextState = pageReducer(prevState, {
          type: '@@superglue/HANDLE_GRAFT',
          payload: {
            pageKey: '/foo',
            page: receivedPage,
          },
        })

        expect(nextState).toEqual({
          '/foo': {
            data: { a: { b: { c: { foo: 1 } } } },
            fragments: [],
          },
        })
      })

      it('throws cant find page if the page does not exist for grafting', () => {
        const prevState = {}

        const receivedPage = {
          data: { foo: 1 },
          path: 'data.a.b.c',
        }

        expect(() => {
          pageReducer(prevState, {
            type: '@@superglue/HANDLE_GRAFT',
            payload: {
              pageKey: '/foo',
              page: receivedPage,
            },
          })
        }).toThrow(
          new Error(
            'Superglue was looking for /foo in your state, but could not find it in your mapping. Did you forget to pass in a valid pageKey to this.props.remote or this.props.visit?'
          )
        )
      })

      it('does not mutate the state when search results are empty', () => {
        vi.spyOn(console, 'warn')

        const prevState = {
          '/foo': {
            data: { a: { b: { c: {} } } },
            fragments: [],
          },
        }

        const receivedPage = {
          path: 'data.a.b.c',
        }

        const nextState = pageReducer(prevState, {
          type: '@@superglue/HANDLE_GRAFT',
          payload: {
            pageKey: '/foo',
            page: receivedPage,
          },
        })

        expect(console.warn).toHaveBeenCalledWith(
          'There was no node returned in the response. Do you have the correct key path in your props_at?'
        )
        expect(nextState).toEqual(prevState)
      })
    })
  })

  describe('SUPERGLUE_SAVE_RESPONSE', () => {
    it('saves page', () => {
      const prevState = {}
      const nextState = pageReducer(prevState, {
        type: '@@superglue/SAVE_RESPONSE',
        payload: {
          pageKey: '/foo',
          page: {
            data: {},
            csrfToken: 'token',
            assets: ['application-123.js'],
            fragments: [],
          },
        },
      })

      expect(nextState['/foo']).toEqual(
        expect.objectContaining({
          data: {},
          csrfToken: 'token',
          assets: ['application-123.js'],
          savedAt: expect.any(Number),
        })
      )
      expect(nextState['/foo']).not.toHaveProperty('fragments')
    })

    it('does nothing when there are no prev fragments to use as placeholder', () => {
      const prevState = {
        '/bar': {
          data: {
            foo: {
              bar: {
                greetings: 'hello world',
              },
            },
          },
          defers: [{ url: '/bar?props_at=data.foo.bar', path: 'data.foo.bar' }],
          fragments: [],
        },
      }

      const receivedPage = {
        data: {
          foo: {
            bar: {},
          },
        },
        defers: [{ url: '/foo?props_at=data.foo.bar', path: 'data.foo.bar' }],
        fragments: [{ type: 'info', partial: 'info', path: 'data.foo.bar' }],
      }

      const nextState = pageReducer(prevState, {
        type: '@@superglue/SAVE_RESPONSE',
        payload: {
          pageKey: '/foo',
          page: receivedPage,
        },
      })

      expect(nextState['/foo']).toEqual({
        data: {
          foo: {
            bar: {},
          },
        },
        defers: [{ url: '/foo?props_at=data.foo.bar', path: 'data.foo.bar' }],
        savedAt: expect.any(Number),
      })
    })
  })
})
