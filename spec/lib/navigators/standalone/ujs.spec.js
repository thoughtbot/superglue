import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  HandlerBuilder,
  ujsHandlers,
} from '../../../../lib/navigators/standalone/ujs'
import { JSDOM } from 'jsdom'

// The specs below swap these for another JSDOM's or a mock.
const realElement = global.Element
const realHTMLFormElement = global.HTMLFormElement
const realFormData = global.FormData

afterEach(() => {
  global.Element = realElement
  global.HTMLFormElement = realHTMLFormElement
  global.FormData = realFormData
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

// A React event for a handler: its target, and whether its default is
// prevented.
function buildEvent(target, init = {}) {
  return {
    target,
    button: 0,
    defaultPrevented: false,
    nativeEvent: { submitter: null },
    preventDefault() {
      this.defaultPrevented = true
    },
    ...init,
  }
}

// visit and remote resolve, like an ApplicationVisit and ApplicationRemote.
function buildHandlers({
  visit = vi.fn(() => Promise.resolve({ hasError: false })),
  remote = vi.fn(() => Promise.resolve({ hasError: false })),
} = {}) {
  const store = {
    getState: () => ({ superglue: { currentPageKey: '/current' } }),
  }
  return ujsHandlers({
    visit,
    remote,
    store,
    baseUrl: window.location.origin,
  })
}

describe('ujs', () => {
  function createFakeLinkTarget(attrs = {}) {
    const jsdom = new JSDOM('<!doctype html><html><body></body></html>', {
      url: 'http://localhost/',
    })
    global.Element = jsdom.window.Element
    const { document } = jsdom.window

    const parentNode = document.createElement('DIV')
    const link = document.createElement('A')

    parentNode.appendChild(link)
    link.href = '/foo'
    for (const key in attrs) {
      link.setAttribute(key, attrs[key])
    }
    return link
  }

  function createFakeEvent(attrs = {}) {
    return {
      preventDefault: () => {},
      target: createFakeLinkTarget({
        href: '/foo',
        'data-sg-visit': true,
        ...attrs,
      }),
    }
  }

  function createFakeRemoteEvent(attrs = {}) {
    return {
      preventDefault: () => {},
      target: createFakeLinkTarget({
        href: '/foo',
        'data-sg-remote': 'true',
        ...attrs,
      }),
    }
  }

  describe('onClick', () => {
    it('calls visit on a valid link', () => {
      const visit = vi.fn()
      const store = {}

      const builder = new HandlerBuilder({
        baseUrl: 'http://localhost',
        store,
        visit,
      })

      const fakeEvent = createFakeEvent()
      const { onClick } = builder.handlers()
      onClick(fakeEvent)

      expect(visit).toHaveBeenCalledWith('/foo', {
        method: 'GET',
        dataset: { sgVisit: 'true' },
      })
    })

    it('calls visit with the dataset of the element', () => {
      const visit = vi.fn()
      const store = {}

      const builder = new HandlerBuilder({
        baseUrl: 'http://localhost',
        store,
        visit,
      })

      const fakeEvent = createFakeEvent({ 'data-abc-unrelated': 'hello' })
      const { onClick } = builder.handlers()
      onClick(fakeEvent)

      expect(visit).toHaveBeenCalledWith('/foo', {
        method: 'GET',
        dataset: { sgVisit: 'true', abcUnrelated: 'hello' },
      })
    })

    it('calls remote if a link is enabled with remote', () => {
      const remote = vi.fn()
      const store = {
        getState: () => {
          return {
            superglue: {
              currentPageKey: '/current',
            },
          }
        },
      }

      const builder = new HandlerBuilder({
        baseUrl: 'http://localhost',
        store,
        remote,
      })

      const { onClick } = builder.handlers()
      onClick(createFakeRemoteEvent())

      expect(remote).toHaveBeenCalledWith('/foo', {
        method: 'GET',
        pageKey: '/current',
        dataset: { sgRemote: 'true' },
      })
    })

    it('calls remote for a remote attribute without a value', () => {
      const remote = vi.fn()
      const store = {
        getState: () => ({ superglue: { currentPageKey: '/current' } }),
      }
      const builder = new HandlerBuilder({
        baseUrl: 'http://localhost',
        store,
        remote,
      })

      const { onClick } = builder.handlers()
      onClick(createFakeRemoteEvent({ 'data-sg-remote': '' }))

      expect(remote).toHaveBeenCalledWith('/foo', {
        method: 'GET',
        pageKey: '/current',
        dataset: { sgRemote: '' },
      })
    })

    it('calls visit for a visit attribute without a value', () => {
      const visit = vi.fn()
      const builder = new HandlerBuilder({
        baseUrl: 'http://localhost',
        store: {},
        visit,
      })

      const { onClick } = builder.handlers()
      onClick(createFakeEvent({ 'data-sg-visit': '' }))

      expect(visit).toHaveBeenCalledWith('/foo', {
        method: 'GET',
        dataset: { sgVisit: '' },
      })
    })

    it('calls remote with the datasest of the element', () => {
      const remote = vi.fn()
      const store = {
        getState: () => {
          return {
            superglue: {
              currentPageKey: '/current',
            },
          }
        },
      }

      const builder = new HandlerBuilder({
        baseUrl: 'http://localhost',
        store,
        remote,
      })

      const { onClick } = builder.handlers()
      onClick(createFakeRemoteEvent({ 'data-abc-unrelated': '123' }))

      expect(remote).toHaveBeenCalledWith('/foo', {
        method: 'GET',
        pageKey: '/current',
        dataset: { sgRemote: 'true', abcUnrelated: '123' },
      })
    })

    it('does not call visit on an link does not have the visit attribute data-visit', () => {
      const store = {}
      const visit = vi.fn()

      const builder = new HandlerBuilder({
        baseUrl: 'http://localhost',
        store,
        visit,
      })

      const fakeEvent = createFakeEvent()
      fakeEvent.target.getAttribute = (attr) => {
        if (attr === 'href') {
          return '/foo'
        }
      }

      const { onClick } = builder.handlers()
      onClick(fakeEvent)

      expect(visit).not.toHaveBeenCalledWith('/foo', {
        dataset: { sgVisit: 'true' },
      })
    })

    it('does not call visit on an non-standard link', () => {
      const store = {}
      const visit = vi.fn()

      const builder = new HandlerBuilder({
        baseUrl: 'http://localhost',
        visit,
        store,
      })

      const { onClick } = builder.handlers()

      let fakeEvent = createFakeEvent()
      fakeEvent.which = 2
      onClick(fakeEvent)
      expect(visit).not.toHaveBeenCalledWith('/foo', {
        dataset: { sgVisit: 'true' },
      })

      fakeEvent = createFakeEvent()
      fakeEvent.metaKey = 1
      onClick(fakeEvent)
      expect(visit).not.toHaveBeenCalledWith('/foo', {
        dataset: { sgVisit: 'true' },
      })

      fakeEvent = createFakeEvent()
      fakeEvent.metaKey = 1
      onClick(fakeEvent)
      expect(visit).not.toHaveBeenCalledWith('/foo', {
        dataset: { sgVisit: 'true' },
      })

      fakeEvent = createFakeEvent()
      fakeEvent.ctrlKey = 1
      onClick(fakeEvent)
      expect(visit).not.toHaveBeenCalledWith('/foo', {
        dataset: { sgVisit: 'true' },
      })

      fakeEvent = createFakeEvent()
      fakeEvent.shiftKey = 1
      onClick(fakeEvent)
      expect(visit).not.toHaveBeenCalledWith('/foo', {
        dataset: { sgVisit: 'true' },
      })

      fakeEvent = createFakeEvent()
      fakeEvent.altKey = 1
      onClick(fakeEvent)
      expect(visit).not.toHaveBeenCalledWith('/foo', {
        dataset: { sgVisit: 'true' },
      })

      fakeEvent = createFakeEvent()
      onClick(fakeEvent)
      expect(visit).toHaveBeenCalledWith('/foo', {
        method: 'GET',
        dataset: { sgVisit: 'true' },
      })
    })
  })

  describe('onSubmit', () => {
    function createFakeFormTarget(attrs = {}) {
      const jsdom = new JSDOM('<!doctype html><html><body></body></html>', {
        url: 'http://localhost/',
      })
      global.HTMLFormElement = jsdom.window.HTMLFormElement
      const { document } = jsdom.window

      const parentNode = document.createElement('DIV')
      const form = document.createElement('FORM')

      parentNode.appendChild(form)
      form.action = '/foo'
      for (const key in attrs) {
        form.setAttribute(key, attrs[key])
      }
      return form
    }

    function createFakeFormEvent() {
      return {
        preventDefault: () => {},
        nativeEvent: { submitter: null },
        target: createFakeFormTarget({
          action: '/foo',
          method: 'POST',
          'data-sg-visit': 'true',
        }),
      }
    }

    function createFakeRemoteFormEvent() {
      return {
        preventDefault: () => {},
        nativeEvent: { submitter: null },
        target: createFakeFormTarget({
          action: '/foo',
          method: 'POST',
          'data-sg-remote': 'true',
        }),
      }
    }

    it('succssfully posts a form with a visit attribute', () => {
      const store = {}
      const visit = vi.fn()

      const builder = new HandlerBuilder({
        baseUrl: 'http://localhost',
        visit,
        store,
      })
      global.FormData = () => {}
      vi.spyOn(global, 'FormData').mockImplementation(() => ({ some: 'Body' }))

      const { onSubmit } = builder.handlers()
      const fakeFormEvent = createFakeFormEvent()
      onSubmit(fakeFormEvent)

      expect(global.FormData).toHaveBeenCalledWith(fakeFormEvent.target, null)
      expect(visit).toHaveBeenCalledWith('/foo', {
        method: 'POST',
        body: { some: 'Body' },
        dataset: { sgVisit: 'true' },
      })
    })

    it('succssfully posts a form with a remote attribute', () => {
      const store = {
        getState: () => {
          return {
            superglue: {
              currentPageKey: '/current',
            },
          }
        },
      }
      const remote = vi.fn()

      const builder = new HandlerBuilder({
        baseUrl: 'http://localhost',
        store,
        remote,
      })
      global.FormData = () => {}
      vi.spyOn(global, 'FormData').mockImplementation(() => ({ some: 'Body' }))

      const { onSubmit } = builder.handlers()
      const fakeFormEvent = createFakeRemoteFormEvent()
      onSubmit(fakeFormEvent)

      expect(global.FormData).toHaveBeenCalledWith(fakeFormEvent.target, null)
      expect(remote).toHaveBeenCalledWith('/foo', {
        method: 'POST',
        pageKey: '/current',
        body: { some: 'Body' },
        dataset: { sgRemote: 'true' },
      })
    })

    it('does not posts a form without a visit attribute', () => {
      const store = {}
      const visit = vi.fn()

      const builder = new HandlerBuilder({
        baseUrl: 'http://localhost',
        store,
        visit,
      })
      global.FormData = () => {}
      vi.spyOn(global, 'FormData').mockImplementation(() => ({ some: 'Body' }))

      const { onSubmit } = builder.handlers()
      const fakeFormEvent = createFakeFormEvent()
      fakeFormEvent.target.getAttribute = (attr) => {
        if (attr === 'action') {
          return '/foo'
        }
        if (attr === 'method') {
          return 'POST'
        }
        if (attr === 'data-sg-visit') {
          return false
        }
      }
      onSubmit(fakeFormEvent)

      expect(visit).not.toHaveBeenCalledWith('/foo', {
        method: 'POST',
        body: { some: 'Body' },
      })
    })
  })
})

describe('ujs forms', () => {
  it('submits a form without a method as a GET, like the browser', () => {
    document.body.innerHTML = `
      <form action="/search" data-sg-visit>
        <input name="q" value="glue">
      </form>
    `
    const visit = vi.fn()
    const { onSubmit } = buildHandlers({ visit })
    const form = document.querySelector('form')

    onSubmit(buildEvent(form))

    expect(visit).toHaveBeenCalledWith('/search?q=glue', {
      method: 'GET',
      dataset: { sgVisit: '' },
    })
  })

  it("puts a GET form's fields in the URL it visits, so a props_at field digs", () => {
    document.body.innerHTML = `
      <form action="/posts?page=1" method="get" data-sg-visit>
        <input name="props_at" value="data.header">
        <input name="tags[]" value="a">
        <input name="tags[]" value="b">
      </form>
    `
    const visit = vi.fn(() => Promise.resolve({ hasError: false }))
    const { onSubmit } = buildHandlers({ visit })

    onSubmit(buildEvent(document.querySelector('form')))

    const [url, options] = visit.mock.calls[0]
    const { pathname, searchParams } = new URL(url, 'https://example.com')
    expect(pathname).toEqual('/posts')
    expect(searchParams.get('page')).toEqual('1')
    expect(searchParams.get('props_at')).toEqual('data.header')
    expect(searchParams.getAll('tags[]')).toEqual(['a', 'b'])
    expect(options.body).toBeUndefined()
  })

  it('uses the attributes of the button that submitted the form', () => {
    document.body.innerHTML = `
      <form action="/posts/1" method="post">
        <input name="title" value="Hi">
        <button name="commit" value="Archive" formaction="/posts/1/archive"
          formmethod="patch" data-sg-remote data-sg-replace>Archive</button>
      </form>
    `
    const remote = vi.fn(() => Promise.resolve({ hasError: false }))
    const { onSubmit } = buildHandlers({ remote })
    const form = document.querySelector('form')
    const submitter = document.querySelector('button')

    onSubmit(buildEvent(form, { nativeEvent: { submitter } }))

    const [url, options] = remote.mock.calls[0]
    expect(url).toEqual('/posts/1/archive')
    expect(options.method).toEqual('PATCH')
    expect(options.dataset).toEqual({ sgRemote: '', sgReplace: '' })
    expect(options.body.get('title')).toEqual('Hi')
    expect(options.body.get('commit')).toEqual('Archive')
  })

  it('disables the submit button while the request runs', async () => {
    document.body.innerHTML = `
      <form action="/posts/1/like" method="post" data-sg-remote>
        <button>like</button>
      </form>
    `
    let finishRemote
    const remote = vi.fn(
      () => new Promise((resolve) => (finishRemote = resolve))
    )
    const { onSubmit } = buildHandlers({ remote })
    const form = document.querySelector('form')
    const submitter = document.querySelector('button')

    onSubmit(buildEvent(form, { nativeEvent: { submitter } }))
    const disabledDuring = submitter.disabled
    finishRemote({ hasError: false })
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(disabledDuring).toBe(true)
    expect(submitter.disabled).toBe(false)
  })

  it('leaves a form that posts to another origin to the browser', () => {
    document.body.innerHTML = `
      <form action="https://example.com/posts" method="post" data-sg-remote></form>
    `
    const remote = vi.fn()
    const { onSubmit } = buildHandlers({ remote })
    const event = buildEvent(document.querySelector('form'))

    onSubmit(event)

    expect(remote).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })
})

describe('ujs links', () => {
  it('leaves links the browser downloads, opens elsewhere or leaves the origin with', () => {
    document.body.innerHTML = `
      <a href="/report.pdf" data-sg-visit download>download</a>
      <a href="/posts" data-sg-visit target="_blank">new tab</a>
      <a href="https://example.com/posts" data-sg-visit>elsewhere</a>
    `
    const visit = vi.fn()
    const { onClick } = buildHandlers({ visit })

    const events = [...document.querySelectorAll('a')].map((link) => {
      const event = buildEvent(link)
      onClick(event)
      return event
    })

    expect(visit).not.toHaveBeenCalled()
    expect(events.map((event) => event.defaultPrevented)).toEqual([
      false,
      false,
      false,
    ])
  })

  it('leaves a click another handler prevented', () => {
    document.body.innerHTML = `<a href="/posts" data-sg-visit>posts</a>`
    const visit = vi.fn()
    const { onClick } = buildHandlers({ visit })

    onClick(buildEvent(document.querySelector('a'), { defaultPrevented: true }))

    expect(visit).not.toHaveBeenCalled()
  })

  it('visits a link marked with both data-sg-visit and data-sg-remote', () => {
    document.body.innerHTML = `<a href="/posts" data-sg-visit data-sg-remote>posts</a>`
    const visit = vi.fn()
    const remote = vi.fn()
    const { onClick } = buildHandlers({ visit, remote })

    onClick(buildEvent(document.querySelector('a')))

    expect(visit).toHaveBeenCalledTimes(1)
    expect(remote).not.toHaveBeenCalled()
  })
})
