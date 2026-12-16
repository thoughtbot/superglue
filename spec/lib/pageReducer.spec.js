import { describe, expect, it } from 'vitest'
import { pageReducer } from '../../lib/reducers'

describe('page reducer', () => {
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
            defers: [{ url: '/foo?props_at=data.bar', path: 'data.bar' }],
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
      expect(nextState['/foo']).not.toHaveProperty('defers')
    })

    it('keeps savedAt when saving an already saved page', () => {
      const savedPage = {
        data: { title: 'grafted' },
        csrfToken: 'token',
        assets: [],
        savedAt: 1000,
      }

      const nextState = pageReducer(
        {},
        {
          type: '@@superglue/SAVE_RESPONSE',
          payload: { pageKey: '/foo', page: savedPage },
        }
      )

      expect(nextState['/foo']).toEqual(savedPage)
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
        savedAt: expect.any(Number),
      })
    })
  })
})
