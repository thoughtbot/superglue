import fetchMock from 'fetch-mock'
import { visit, remote } from '../../lib/action_creators'
import * as rsp from '../../spec/fixtures'
import { MismatchedComponentError } from '../../lib/action_creators'
import {
  buildStore,
  allSuperglueActions,
  initialState,
  buildSaveResponse,
  buildStreamResponse,
} from '../support/store'

const successfulBody = () => {
  return JSON.stringify({
    data: { heading: 'Some heading 2' },
    csrfToken: 'token',
    assets: [],
    defers: [],
    fragments: [],
  })
}

const successfulStreamResponseBody = () => {
  return JSON.stringify(
    buildStreamResponse({
      data: [
        {
          type: 'message',
          data: {
            heading: {
              title: 'hello',
              comment: { rating: 'great!' },
            },
          },
          fragmentIds: ['top'],
          action: 'update',
          options: {},
        },
      ],
      fragments: [
        {
          type: 'comment',
          path: 'data.0.data.heading.comment',
        },
      ],
    })
  )
}

describe('remote', () => {
  afterEach(() => {
    fetchMock.reset()
    fetchMock.restore()
  })

  it('fetches with correct headers and fires SAVE_RESPONSE', () => {
    const store = buildStore(initialState())

    fetchMock.mock('https://example.com/foo?format=json', {
      body: successfulBody(),
      headers: {
        'content-type': 'application/json',
      },
    })

    const expectedActions = [
      {
        type: '@@superglue/BEFORE_REMOTE',
        payload: {
          currentPageKey: '/bar',
          fetchArgs: [
            'https://example.com/foo?format=json',
            expect.any(Object),
          ],
        },
      },
      {
        type: '@@superglue/BEFORE_FETCH',
        payload: {
          fetchArgs: [
            'https://example.com/foo?format=json',
            expect.any(Object),
          ],
        },
      },
      {
        type: '@@superglue/RECEIVE_RESPONSE',
        payload: expect.any(Object),
      },
      {
        type: '@@superglue/SAVE_RESPONSE',
        payload: {
          pageKey: '/foo',
          page: {
            data: { heading: 'Some heading 2' },
            csrfToken: 'token',
            assets: [],
            defers: [],
          },
        },
      },
    ]

    return store.dispatch(remote('/foo', { pageKey: '/foo' })).then(() => {
      const requestheaders = fetchMock.lastCall(
        'https://example.com/foo?format=json'
      )[1].headers

      expect(requestheaders).toEqual({
        accept: 'application/json',
        'x-requested-with': 'XMLHttpRequest',
        'x-superglue-request': 'true',
        'x-csrf-token': 'token',
      })

      expect(allSuperglueActions(store)).toEqual(expectedActions)
    })
  })

  it('accepts a beforeSave to modify the response before saving', () => {
    const initialState = {
      pages: {
        '/foo': {
          data: {
            posts: ['post 1'],
          },
          fragments: [],
        },
      },
      superglue: {
        currentPageKey: '/bar',
        csrfToken: 'token',
      },
    }
    const store = buildStore(initialState)

    const body = {
      data: {
        posts: ['post 2'],
      },
      action: 'savePage',
      fragments: [],
      csrfToken: 'token',
      assets: [],
      defers: [],
    }

    fetchMock.mock('https://example.com/foo?format=json', {
      body,
      headers: {
        'content-type': 'application/json',
        'x-response-url': '/foo',
      },
    })

    const expectedActions = [
      {
        type: '@@superglue/BEFORE_REMOTE',
        payload: {
          currentPageKey: '/bar',
          fetchArgs: [
            'https://example.com/foo?format=json',
            expect.any(Object),
          ],
        },
      },
      {
        type: '@@superglue/BEFORE_FETCH',
        payload: {
          fetchArgs: [
            'https://example.com/foo?format=json',
            expect.any(Object),
          ],
        },
      },
      {
        type: '@@superglue/RECEIVE_RESPONSE',
        payload: expect.any(Object),
      },
      {
        type: '@@superglue/SAVE_RESPONSE',
        payload: {
          pageKey: '/foo',
          page: {
            action: 'savePage',
            data: { posts: ['post 1', 'post 2'] },
            csrfToken: 'token',
            assets: [],
            defers: [],
          },
        },
      },
    ]

    const beforeSave = (prevPage, nextPage) => {
      nextPage.data.posts = [...prevPage.data.posts, ...nextPage.data.posts]

      return nextPage
    }

    return store
      .dispatch(remote('/foo', { beforeSave, pageKey: '/foo' }))
      .then(() => {
        expect(allSuperglueActions(store)).toEqual(expectedActions)
      })
  })

  it('passes the normalized page and store fragments to beforeSave in remote', async () => {
    const store = buildStore({
      superglue: {
        currentPageKey: '/bar',
        csrfToken: 'token',
      },
      pages: {
        '/bar': {
          data: {
            header: { __id: 'header_frag' },
          },
          csrfToken: 'token',
          assets: [],
          fragments: [{ id: 'header_frag', path: 'data.header' }],
          componentIdentifier: 'bar',
        },
      },
      fragments: {
        header_frag: {
          title: 'Original Title',
        },
      },
    })

    const responseBody = buildSaveResponse({
      data: { header: { title: 'New Title' } },
      componentIdentifier: 'bar',
    })

    fetchMock.mock('https://example.com/bar?format=json', {
      body: JSON.stringify(responseBody),
      headers: {
        'content-type': 'application/json',
        'content-disposition': 'inline',
      },
    })

    let capturedPrevPage = null
    await store.dispatch(
      remote('/bar', {
        pageKey: '/bar',
        beforeSave: (prevPage, nextPage) => {
          capturedPrevPage = JSON.parse(JSON.stringify(prevPage))
          return nextPage
        },
      })
    )

    expect(capturedPrevPage.data.header).toEqual({ __id: 'header_frag' })
    expect(capturedPrevPage.fragments.header_frag).toEqual({
      title: 'Original Title',
    })
  })

  it('passes the normalized page and store fragments to beforeSave in visit', async () => {
    const store = buildStore({
      superglue: {
        currentPageKey: '/bar',
        csrfToken: 'token',
        assets: [],
      },
      pages: {
        '/bar': {
          data: {
            header: { __id: 'header_frag' },
          },
          csrfToken: 'token',
          assets: [],
          fragments: [{ id: 'header_frag', path: 'data.header' }],
          componentIdentifier: 'bar',
        },
      },
      fragments: {
        header_frag: {
          title: 'Original Title',
        },
      },
    })

    const responseBody = buildSaveResponse({
      data: { header: { title: 'New Title' } },
      componentIdentifier: 'bar',
    })

    fetchMock.mock('https://example.com/bar?format=json', {
      body: JSON.stringify(responseBody),
      headers: {
        'content-type': 'application/json',
        'content-disposition': 'inline',
      },
    })

    let capturedPrevPage = null
    await store.dispatch(
      visit('/bar', {
        beforeSave: (prevPage, nextPage) => {
          capturedPrevPage = JSON.parse(JSON.stringify(prevPage))
          return nextPage
        },
      })
    )

    expect(capturedPrevPage.data.header).toEqual({ __id: 'header_frag' })
    expect(capturedPrevPage.fragments.header_frag).toEqual({
      title: 'Original Title',
    })
  })

  it('defaults to the response url as the pageKey on GET requests', () => {
    const store = buildStore({
      superglue: {
        currentPageKey: '/current_url',
        csrfToken: 'token',
      },
    })

    fetchMock.mock('https://example.com/foobar?format=json', {
      body: successfulBody(),
      headers: {
        'content-type': 'application/json',
      },
    })

    return store.dispatch(remote('/foobar', { method: 'GET' })).then((meta) => {
      expect(meta).toEqual(
        expect.objectContaining({
          pageKey: '/foobar',
        })
      )
    })
  })

  it('defaults to the currentPageKey as the pageKey when a non GET renders', () => {
    const store = buildStore({
      superglue: {
        currentPageKey: '/current_url',
        csrfToken: 'token',
      },
    })

    fetchMock.mock('https://example.com/foobar?format=json', {
      body: successfulBody(),
      headers: {
        'content-type': 'application/json',
      },
    })

    return store
      .dispatch(remote('/foobar', { method: 'POST' }))
      .then((meta) => {
        expect(meta).toEqual(
          expect.objectContaining({
            pageKey: '/current_url',
          })
        )
      })
  })

  it('uses the pageKey option to explicitly specify where to store the response', () => {
    const store = buildStore({
      superglue: {
        currentPageKey: '/url_to_be_overridden',
        csrfToken: 'token',
      },
    })

    fetchMock.mock('https://example.com/foobar?format=json', {
      body: successfulBody(),
      headers: {
        'content-type': 'application/json',
      },
    })

    return store
      .dispatch(
        remote('/foobar', {
          method: 'POST',
          pageKey: '/bar_override',
        })
      )
      .then((meta) => {
        expect(meta).toEqual(
          expect.objectContaining({
            pageKey: '/bar_override',
          })
        )
      })
  })

  it('removes format from params', () =>
    new Promise((done) => {
      const store = buildStore(initialState())

      fetchMock.mock(
        'https://example.com/first?props_at=foo&format=json',
        rsp.visitSuccess()
      )
      store.dispatch(remote('/first?props_at=foo')).then(() => {
        done()
      })
    }))

  it('returns a meta with redirected true if was redirected', () => {
    const store = buildStore(initialState())

    fetchMock.mock('https://example.com/redirecting_url?format=json', {
      status: 200,
      redirectUrl: '/foo',
      headers: {
        'content-type': 'application/json',
        location: '/foo',
      },
      body: successfulBody(),
    })

    return store.dispatch(remote('/redirecting_url')).then((meta) => {
      expect(meta.redirected).toEqual(true)
    })
  })

  it('resolves with hasError and dispatches SUPERGLUE_ERROR on a bad server response status', () => {
    const store = buildStore(initialState())
    fetchMock.mock('https://example.com/foo?format=json', {
      body: '{}',
      status: 500,
    })

    const expectedActions = [
      {
        type: '@@superglue/BEFORE_REMOTE',
        payload: {
          currentPageKey: '/bar',
          fetchArgs: [
            'https://example.com/foo?format=json',
            expect.any(Object),
          ],
        },
      },
      {
        type: '@@superglue/BEFORE_FETCH',
        payload: {
          fetchArgs: [
            'https://example.com/foo?format=json',
            expect.any(Object),
          ],
        },
      },
      {
        type: '@@superglue/ERROR',
        payload: { message: 'Internal Server Error' },
      },
    ]

    return store.dispatch(remote('/foo')).then((result) => {
      expect(result.hasError).toBe(true)
      if (result.hasError) {
        expect(result.response.status).toEqual(500)
        expect(result.response.statusText).toEqual('Internal Server Error')
      }
      expect(allSuperglueActions(store)).toEqual(
        expect.objectContaining(expectedActions)
      )
    })
  })

  it('fires SUPERGLUE_REQUEST_ERROR on a invalid response', () => {
    const store = buildStore(initialState())
    fetchMock.mock('https://example.com/foo?format=json', {
      status: 200,
      headers: {
        'content-type': 'text/bad',
      },
      body: '',
    })

    const expectedActions = [
      {
        type: '@@superglue/BEFORE_REMOTE',
        payload: {
          currentPageKey: '/bar',
          fetchArgs: [
            'https://example.com/foo?format=json',
            expect.any(Object),
          ],
        },
      },
      {
        type: '@@superglue/BEFORE_FETCH',
        payload: {
          fetchArgs: [
            'https://example.com/foo?format=json',
            expect.any(Object),
          ],
        },
      },
      {
        type: '@@superglue/ERROR',
        payload: {
          message:
            'invalid json response body at https://example.com/foo?format=json reason: Unexpected end of JSON input',
        },
      },
    ]

    return store.dispatch(remote('/foo')).catch((err) => {
      expect(err.message).toEqual(
        'invalid json response body at https://example.com/foo?format=json reason: Unexpected end of JSON input'
      )
      expect(err.response.status).toEqual(200)
      expect(allSuperglueActions(store)).toEqual(
        expect.objectContaining(expectedActions)
      )
    })
  })

  it('fires SUPERGLUE_REQUEST_ERROR when the SJR returns nothing', () => {
    const store = buildStore(initialState())

    fetchMock.mock('https://example.com/foo?format=json', {
      body: ``,
      headers: {
        'content-type': 'application/json',
      },
    })

    const expectedActions = [
      {
        type: '@@superglue/BEFORE_REMOTE',
        payload: {
          currentPageKey: '/bar',
          fetchArgs: [
            'https://example.com/foo?format=json',
            expect.any(Object),
          ],
        },
      },
      {
        type: '@@superglue/BEFORE_FETCH',
        payload: {
          fetchArgs: [
            'https://example.com/foo?format=json',
            expect.any(Object),
          ],
        },
      },
      {
        type: '@@superglue/ERROR',
        payload: {
          message:
            'invalid json response body at https://example.com/foo?format=json reason: Unexpected end of JSON input',
        },
      },
    ]

    return store.dispatch(remote('/foo')).catch((err) => {
      expect(err.message).toEqual(
        'invalid json response body at https://example.com/foo?format=json reason: Unexpected end of JSON input'
      )
      expect(err.response.status).toEqual(200)
      expect(allSuperglueActions(store)).toEqual(
        expect.objectContaining(expectedActions)
      )
    })
  })

  it('saves the grafted page when the response is a graft', () =>
    new Promise((done) => {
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
      fetchMock.mock('https://example.com/foo?format=json', {
        body: JSON.stringify({
          data: 'success',
          action: 'graft',
          path: 'heading.cart',
          csrfToken: 'token',
          assets: [],
          fragments: [],
          defers: [],
        }),
        headers: {
          'content-type': 'application/json',
        },
      })

      store.subscribe(() => {
        const actions = allSuperglueActions(store)
        const lastAction = actions[actions.length - 1]
        const { type, payload } = lastAction

        if (type === '@@superglue/SAVE_RESPONSE') {
          expect(payload).toEqual({
            pageKey: '/foo',
            page: {
              heading: {
                cart: 'success',
              },
              savedAt: 1000,
            },
          })

          done()
        }
      })

      store.dispatch(remote('/foo', { pageKey: '/foo' }))
    }))

  it('throws if a received page has a completely component id that the target page it will replace', () => {
    const store = buildStore({
      superglue: {
        currentPageKey: '/bar',
        csrfToken: 'token',
      },
      pages: {
        '/bar': {
          data: {},
          componentIdentifier: 'bar-id',
        },
      },
    })

    const responseBody = buildSaveResponse({
      componentIdentifier: 'foo-id',
    })

    fetchMock.mock('https://example.com/bar?format=json', {
      body: responseBody,
      headers: {
        'content-type': 'application/json',
      },
    })

    expect(() => store.dispatch(remote('/bar'))).rejects.toThrow(
      MismatchedComponentError
    )
  })

  it('forces a remote even if a received page has a completely component id than the target page', () => {
    const store = buildStore({
      superglue: {
        currentPageKey: '/bar',
        csrfToken: 'token',
      },
      pages: {
        '/bar': {
          data: {},
          componentIdentifier: 'bar-id',
        },
      },
    })

    const responseBody = buildSaveResponse({
      data: { greeting: 'hello' },
      componentIdentifier: 'foo-id',
    })

    fetchMock.mock('https://example.com/bar?format=json', {
      body: responseBody,
      headers: {
        'content-type': 'application/json',
      },
    })

    return store.dispatch(remote('/bar', { force: true })).then(() => {
      expect(store.getState().pages['/bar'].data).toEqual(
        expect.objectContaining({
          greeting: 'hello',
        })
      )
    })
  })

  it('does not warn if a received page is not replacing a target page with a different componentIdentifier', () => {
    vi.spyOn(console, 'warn')
    const store = buildStore({
      superglue: {
        currentPageKey: '/bar',
        csrfToken: 'token',
      },
      pages: {
        '/bar': {
          data: {},
          componentIdentifier: 'ForBar',
        },
      },
    })

    const responseBody = buildSaveResponse({
      componentIdentifier: 'ForBar',
    })

    fetchMock.mock('https://example.com/bar?format=json', {
      body: responseBody,
      headers: {
        'content-type': 'application/json',
      },
    })

    return store.dispatch(remote('/bar')).then(() => {
      expect(console.warn).not.toHaveBeenCalled()
    })
  })
})

describe('visit', () => {
  afterEach(() => {
    fetchMock.reset()
    fetchMock.restore()
  })

  it('removes formats json, and props_at params', () =>
    new Promise((done) => {
      const initialState = {
        pages: {},
        superglue: {
          assets: [],
        },
      }

      const store = buildStore(initialState)

      fetchMock.mock(
        'https://example.com/first?format=json',
        rsp.visitSuccess()
      )
      store.dispatch(visit('/first?props_at=foo&format=json')).then(() => {
        done()
      })
    }))

  describe('when initiated with a revisit indicator', () => {
    it('returns a meta with navigationAction of "replace" if was redirected', () => {
      const initialState = {
        pages: {},
        superglue: {
          assets: [],
        },
      }

      const store = buildStore(initialState)

      fetchMock.mock('https://example.com/redirecting_url?format=json', {
        status: 200,
        redirectUrl: '/foo',
        headers: {
          'content-type': 'application/json',
          location: '/foo',
        },
        body: successfulBody(),
      })

      return store
        .dispatch(visit('/redirecting_url', { revisit: true }))
        .then((meta) => {
          expect(meta.redirected).toEqual(true)
          expect(meta.navigationAction).toEqual('replace')
        })
    })

    it('returns a meta with navigationAction of "none" if was not redirected', () => {
      const initialState = {
        pages: {},
        superglue: {
          assets: [],
        },
      }

      const store = buildStore(initialState)

      fetchMock.mock(
        'https://example.com/first?format=json',
        rsp.visitSuccess()
      )

      return store.dispatch(visit('/first', { revisit: true })).then((meta) => {
        expect(meta.redirected).toEqual(false)
        expect(meta.navigationAction).toEqual('none')
      })
    })
  })

  it('returns a meta with navigationAction of "none" if the next page has the same pageKey as the current page', () => {
    const initialState = {
      pages: {},
      superglue: {
        assets: [],
        currentPageKey: '/same_page',
      },
    }

    const store = buildStore(initialState)

    fetchMock.mock(
      'https://example.com/same_page?format=json',
      rsp.visitSuccess()
    )

    return store.dispatch(visit('/same_page')).then((meta) => {
      expect(meta.redirected).toEqual(false)
      expect(meta.navigationAction).toEqual('none')
    })
  })

  it('gets aborted when a new visit starts', () =>
    new Promise((done) => {
      const initialState = {
        pages: {},
        superglue: {
          assets: [],
        },
      }

      const store = buildStore(initialState)

      fetchMock.mock(
        'https://example.com/first?format=json',
        rsp.visitSuccess()
      )
      store.dispatch(visit('/first')).catch((err) => {
        expect(err.message).toEqual('The operation was aborted.')
        done()
      })
      store.dispatch(visit('/first'))
    }))

  it('does not log or report the visit a new visit aborts', () =>
    new Promise((done) => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const store = buildStore({ pages: {}, superglue: { assets: [] } })
      fetchMock.mock(
        'https://example.com/first?format=json',
        rsp.visitSuccess()
      )

      store.dispatch(visit('/first')).catch(() => {
        const reportedErrors = store
          .getState()
          .results.filter((action) => action.type === '@@superglue/ERROR')

        // The test store's serializability warnings are console errors too.
        const loggedAbort = errorSpy.mock.calls.some(([logged]) =>
          String(logged?.message ?? logged).includes('abort')
        )
        expect(loggedAbort).toBe(false)
        expect(reportedErrors).toEqual([])
        errorSpy.mockRestore()
        done()
      })
      store.dispatch(visit('/first'))
    }))

  it('warns when a placeholder is passed but does not exist in state', () =>
    new Promise((done) => {
      vi.spyOn(console, 'warn')
      const initialState = {
        superglue: {
          assets: [],
        },
        pages: {},
      }

      const store = buildStore(initialState)

      fetchMock.mock(
        'https://example.com/first?format=json',
        rsp.visitSuccess()
      )

      const expectedFetchUrl = '/first?props_at=foo&format=json'
      store
        .dispatch(
          visit(expectedFetchUrl, {
            placeholderKey: '/does-not-exist',
          })
        )
        .then(() => {
          expect(console.warn).toHaveBeenCalledWith(
            'Could not find placeholder with key /does-not-exist in state. The props_at param will be ignored'
          )
          done()
        })
    }))

  it('keeps the props_at parameter when a placeholder is passed and exists in state', () =>
    new Promise((done) => {
      const initialState = {
        superglue: {
          assets: [],
        },
        pages: {
          '/does-exist': {},
        },
      }

      const store = buildStore(initialState)

      fetchMock.mock(
        'https://example.com/first?props_at=foo&format=json',
        rsp.visitSuccess()
      )

      const expectedFetchUrl = '/first?props_at=foo&format=json'
      store
        .dispatch(visit(expectedFetchUrl, { placeholderKey: '/does-exist' }))
        .then(() => {
          done()
        })
    }))

  it('uses the currentPageKey as the placeholder implicitly when attempting to graft', () =>
    new Promise((done, fail) => {
      const initialState = {
        superglue: {
          assets: [],
          currentPageKey: '/current',
        },
        pages: {
          '/current': {
            data: {
              address: {},
            },
            csrfToken: 'token',
            assets: ['application-new123.js', 'application-new123.js'],
            fragments: [],
          },
        },
      }

      const store = buildStore(initialState)

      let mockResponse = rsp.graftSuccessWithNewZip()
      fetchMock.mock(
        'https://example.com/details?props_at=data.address&format=json',
        mockResponse
      )

      const expectedActions = [
        {
          type: '@@superglue/BEFORE_VISIT',
          payload: expect.any(Object),
        },
        {
          type: '@@superglue/BEFORE_FETCH',
          payload: expect.any(Object),
        },
        {
          type: '@@superglue/COPY_PAGE',
          payload: { from: '/current', to: '/details' },
        },
        {
          type: '@@superglue/RECEIVE_RESPONSE',
          payload: expect.any(Object),
        },
        {
          type: '@@superglue/SAVE_RESPONSE',
          payload: expect.any(Object),
        },
        {
          type: '@@superglue/VISIT_END',
          payload: expect.any(Object),
        },
      ]

      store
        .dispatch(visit('/details?props_at=data.address'))
        .then(() => {
          expect(allSuperglueActions(store)).toEqual(expectedActions)
        })
        .then(done, fail)
    }))

  it('uses an explicit placeholder when attempting to graft', () =>
    new Promise((done, fail) => {
      const initialState = {
        superglue: {
          assets: [],
          currentPageKey: '/home',
        },
        pages: {
          '/current': {
            data: {
              address: {},
            },
            csrfToken: 'token',
            assets: ['application-new123.js', 'application-new123.js'],
            fragments: [],
          },
        },
      }

      const store = buildStore(initialState)

      let mockResponse = rsp.graftSuccessWithNewZip()
      fetchMock.mock(
        'https://example.com/details?props_at=data.address&format=json',
        mockResponse
      )

      const expectedActions = [
        {
          type: '@@superglue/BEFORE_VISIT',
          payload: expect.any(Object),
        },
        {
          type: '@@superglue/BEFORE_FETCH',
          payload: expect.any(Object),
        },
        {
          type: '@@superglue/COPY_PAGE',
          payload: { from: '/current', to: '/details' },
        },
        {
          type: '@@superglue/RECEIVE_RESPONSE',
          payload: expect.any(Object),
        },
        {
          type: '@@superglue/SAVE_RESPONSE',
          payload: expect.any(Object),
        },
        {
          type: '@@superglue/VISIT_END',
          payload: expect.any(Object),
        },
      ]

      store
        .dispatch(
          visit('/details?props_at=data.address', {
            placeholderKey: '/current',
          })
        )
        .then(() => {
          expect(allSuperglueActions(store)).toEqual(expectedActions)
        })
        .then(done, fail)
    }))

  it('passes the placeholder copy as prevPage when grafting to a new page key', async () => {
    const store = buildStore({
      superglue: { assets: [], currentPageKey: '/current' },
      pages: {
        '/current': {
          data: { address: { zip: 10001 }, title: 'Current' },
          csrfToken: 'token',
          assets: ['123.js', '123.css'],
          savedAt: 1,
        },
      },
    })
    fetchMock.mock(
      'https://example.com/details?props_at=data.address&format=json',
      rsp.graftSuccessWithNewZip()
    )

    let capturedPrevPage = 'not called'
    await store.dispatch(
      visit('/details?props_at=data.address', {
        beforeSave: (prevPage, nextPage) => {
          capturedPrevPage = JSON.parse(JSON.stringify(prevPage ?? null))
          return nextPage
        },
      })
    )

    expect(capturedPrevPage.data).toEqual({
      address: { zip: 10001 },
      title: 'Current',
    })
  })

  it('passes the placeholder copy as prevPage when grafting to a page key already stored', async () => {
    const store = buildStore({
      superglue: { assets: [], currentPageKey: '/current' },
      pages: {
        '/current': {
          data: { address: { zip: 10001 }, title: 'Current' },
          csrfToken: 'token',
          assets: ['123.js', '123.css'],
          savedAt: 1,
        },
        '/details': {
          data: { address: { zip: 99999 }, title: 'Stale details' },
          csrfToken: 'token',
          assets: ['123.js', '123.css'],
          savedAt: 1,
        },
      },
    })
    fetchMock.mock(
      'https://example.com/details?props_at=data.address&format=json',
      rsp.graftSuccessWithNewZip()
    )

    let capturedPrevPage = 'not called'
    await store.dispatch(
      visit('/details?props_at=data.address', {
        beforeSave: (prevPage, nextPage) => {
          capturedPrevPage = JSON.parse(JSON.stringify(prevPage ?? null))
          return nextPage
        },
      })
    )

    expect(capturedPrevPage.data).toEqual({
      address: { zip: 10001 },
      title: 'Current',
    })
  })

  it('throws an error when the componentIdentifer of the placeholder is different when attempting to graft', () => {
    const initialState = {
      superglue: {
        assets: [],
        currentPageKey: '/home',
      },
      pages: {
        '/current': {
          data: {
            address: {},
          },
          csrfToken: 'token',
          assets: ['application-new123.js', 'application-new123.js'],
          fragments: [],
          componentIdentifier: 'Home',
        },
      },
    }

    const store = buildStore(initialState)

    let mockResponse = rsp.graftSuccessWithNewZip()
    mockResponse.componentIdentifier = 'DoesNotExist'
    fetchMock.mock(
      'https://example.com/details?props_at=data.address&format=json',
      mockResponse
    )

    expect(() => {
      return store.dispatch(
        visit('/details?props_at=data.address', {
          placeholderKey: '/current',
        })
      )
    }).rejects.toThrow(MismatchedComponentError)
  })

  it('sets the navigation action on meta to none for fragment responses', () => {
    const store = buildStore({
      superglue: {
        currentPageKey: '/current_url',
        csrfToken: 'token',
      },
    })

    fetchMock.mock('https://example.com/foobar?format=json', {
      body: successfulStreamResponseBody(),
      headers: {
        'content-type': 'application/json',
      },
    })

    return store.dispatch(visit('/foobar')).then((meta) => {
      expect(meta).toEqual(
        expect.objectContaining({
          navigationAction: 'none',
        })
      )
    })
  })

  it('sets isVisiting to true on beforeVisit and false on visitEnd', () => {
    const initialState = {
      pages: {},
      superglue: {
        assets: [],
        isVisiting: false,
      },
    }

    const store = buildStore(initialState)

    fetchMock.mock('https://example.com/first?format=json', rsp.visitSuccess())

    expect(store.getState().superglue.isVisiting).toEqual(false)

    return store.dispatch(visit('/first')).then(() => {
      expect(store.getState().superglue.isVisiting).toEqual(false)
    })
  })

  it('dispatches beforeVisit and visitEnd actions', () => {
    const initialState = {
      pages: {},
      superglue: {
        assets: [],
        isVisiting: false,
      },
    }

    const store = buildStore(initialState)

    fetchMock.mock('https://example.com/first?format=json', rsp.visitSuccess())

    return store.dispatch(visit('/first')).then(() => {
      const actions = allSuperglueActions(store)
      const beforeVisitAction = actions.find(
        (a) => a.type === '@@superglue/BEFORE_VISIT'
      )
      const visitEndAction = actions.find(
        (a) => a.type === '@@superglue/VISIT_END'
      )

      expect(beforeVisitAction).toBeDefined()
      expect(visitEndAction).toBeDefined()
    })
  })
})
