import { describe, expect, it, vi, afterEach } from 'vitest'
import React, { useContext } from 'react'
import fetchMock from 'fetch-mock'
import { screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { createApp } from '../../../../lib/navigators/turbo'
import { createStore } from '../../../../lib/store'
import {
  ENVELOPE_SCRIPT_ID,
  SAVED_PAGE_ATTRIBUTE,
} from '../../../../lib/navigators/turbo/envelope'
import { NavigationContext, useContent } from '../../../../lib/index'
import { buildSaveResponse, buildGraftResponse } from '../../../support/store'

let app = null

afterEach(() => {
  app?.stop()
  app = null
  delete window.Turbo
  document.body.innerHTML = ''
  fetchMock.restore()
})

function PostsIndex() {
  const { heading } = useContent()
  const { pageKey } = useContext(NavigationContext)

  return (
    <div>
      <h1>{heading}</h1>
      <p>pageKey={pageKey}</p>
      <a href="/posts/2" data-sg-visit="">
        next
      </a>
      <a href="/posts/1/like" data-sg-remote="">
        like
      </a>
      <form action="/posts" method="post">
        <button>create</button>
      </form>
      <form action="/posts/1/like" method="post" data-sg-remote>
        <button>like it</button>
      </form>
    </div>
  )
}

function buildPageResponse(heading, overrides = {}) {
  return buildSaveResponse({
    componentIdentifier: 'posts/index',
    data: { heading },
    title: heading,
    ...overrides,
  })
}

// responsePath: the path a GET's envelope carries, as superglue_page_script does.
function envelopeHTML(page, { responsePath } = {}) {
  const responsePathAttribute = responsePath
    ? ` data-sg-response-path="${responsePath}"`
    : ''
  return `<div id="app"></div><script type="application/json" id="${ENVELOPE_SCRIPT_ID}"${responsePathAttribute}>${JSON.stringify(
    page
  )}</script>`
}

// What navigateTo hands Turbo: it names a page in the store that built it.
function syntheticEnvelopeHTML(pageKey) {
  return `<div id="app"></div><script type="application/json" id="${ENVELOPE_SCRIPT_ID}" ${SAVED_PAGE_ATTRIBUTE}="${pageKey}">{}</script>`
}

function clickEvent(init = {}) {
  return new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    button: 0,
    ...init,
  })
}

// Whether the click's default was prevented before it reached the window,
// where Turbo listens. The window listener then stops jsdom navigating.
const preventedAtWindow = new WeakMap()
window.addEventListener('click', (event) => {
  preventedAtWindow.set(event, event.defaultPrevented)
  const isLinkClick =
    event.target instanceof Element && event.target.closest('a')
  if (isLinkClick) {
    event.preventDefault()
  }
})
function seenDefaultPrevented(event) {
  return preventedAtWindow.get(event)
}

function buildTurbo() {
  return {
    visit: vi.fn(),
    session: {
      navigator: { stop: vi.fn() },
      adapter: {
        showVisitProgressBarAfterDelay: vi.fn(),
        hideVisitProgressBar: vi.fn(),
      },
    },
    cache: {
      exemptPageFromPreview: vi.fn(),
      exemptPageFromCache: vi.fn(),
    },
  }
}

// Turbo dispatches turbo:visit when a visit starts.
function startTurboVisit(path, action = 'advance') {
  document.dispatchEvent(
    new CustomEvent('turbo:visit', {
      detail: { url: new URL(path, window.location.href).href, action },
    })
  )
}

// Like the generated application_visit: a successful visit navigates,
// replacing history with data-sg-replace.
function buildVisitAndRemote({ navigateTo, visit, remote }) {
  const appVisit = (path, { dataset, ...options } = {}) =>
    visit(path, options).then((result) => {
      if (!result.hasError) {
        const wantsReplace = dataset?.sgReplace !== undefined
        const action = wantsReplace ? 'replace' : result.navigationAction
        navigateTo(result.pageKey, { action })
      }
      return result
    })
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const appRemote = (path, { dataset, ...options } = {}) =>
    remote(path, options)

  return { visit: appVisit, remote: appRemote }
}

// What the specs reach for, which createApp doesn't return: the store
// (injected, as core's specs do), the navigateTo, visit and remote that
// buildVisitAndRemote gets and builds, and whether React is mounted.
function createSpecApp({ buildVisitAndRemote: build, ...options }) {
  const storeResult = createStore()
  const handles = {}
  const created = createApp({
    ...options,
    _storeResult: storeResult,
    buildVisitAndRemote: (navigation) => {
      const built = build(navigation)
      handles.navigateTo = navigation.navigateTo
      handles.visit = built.visit
      handles.remote = built.remote
      return built
    },
  })

  return {
    ...created,
    store: storeResult.store,
    navigateTo: (...args) => handles.navigateTo(...args),
    visit: (...args) => handles.visit(...args),
    remote: (...args) => handles.remote(...args),
    isMounted: isReactMounted,
  }
}

// React marks the element it renders into, and clears it on unmount.
function isReactMounted() {
  const container = document.getElementById('app')
  const reactKey = container
    ? Object.keys(container).find((key) => key.startsWith('__reactContainer$'))
    : undefined

  return !!reactKey && container[reactKey] !== null
}

function SpecLayout({ children, onClick, onSubmit }) {
  return (
    <div onClick={onClick} onSubmit={onSubmit}>
      {children}
    </div>
  )
}

// Starts a created app with the tree an app passes to start.
function startApp(createdApp, Layout = SpecLayout) {
  const { Provider, Outlet, ujs } = createdApp
  createdApp.start(() => (
    <Provider>
      <Layout onClick={ujs.onClick} onSubmit={ujs.onSubmit}>
        <Outlet />
      </Layout>
    </Provider>
  ))
  return createdApp
}

function bootApp(Turbo) {
  app = startApp(
    createSpecApp({
      Turbo,
      baseUrl: window.location.origin,
      mapping: { 'posts/index': PostsIndex },
      buildVisitAndRemote,
    })
  )
  return app
}

function turboRenderEvent(newBody, defaultRender) {
  return new CustomEvent('turbo:before-render', {
    cancelable: true,
    detail: { newBody, render: defaultRender },
  })
}

describe('createApp (turbo navigator)', () => {
  it('mounts React from the envelope on a cold load', () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    const Turbo = buildTurbo()

    bootApp(Turbo)

    expect(app.isMounted()).toBe(true)
    expect(screen.getByText('All posts')).toBeTruthy()
    expect(screen.getByText('pageKey=/posts')).toBeTruthy()
    expect(document.getElementById(ENVELOPE_SCRIPT_ID)).toBeNull()
    expect(app.store.getState().superglue.currentPageKey).toEqual('/posts')
    expect(Turbo.cache.exemptPageFromPreview).toHaveBeenCalled()
  })

  it('uses the Turbo that importing @hotwired/turbo puts on window', () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    window.Turbo = buildTurbo()

    app = startApp(
      createSpecApp({
        baseUrl: window.location.origin,
        mapping: { 'posts/index': PostsIndex },
        buildVisitAndRemote,
      })
    )
    app.navigateTo('/posts')

    expect(window.Turbo.cache.exemptPageFromPreview).toHaveBeenCalled()
  })

  it('raises in a browser without Turbo', () => {
    expect(() =>
      createApp({
        baseUrl: window.location.origin,
        mapping: { 'posts/index': PostsIndex },
        buildVisitAndRemote,
      })
    ).toThrow('Import @hotwired/turbo before createApp')
  })

  it('creates, not hydrates, a root with only whitespace and comments', () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(
      buildPageResponse('All posts')
    ).replace('<div id="app"></div>', '<div id="app">\n  <!-- ssr -->\n</div>')
    const mounts = []
    const recordMount = (event) => mounts.push(event.detail.mode)
    document.addEventListener('superglue:mount', recordMount)

    bootApp(buildTurbo())
    document.removeEventListener('superglue:mount', recordMount)

    expect(mounts).toEqual(['create'])
    expect(screen.getByText('All posts')).toBeTruthy()
  })

  it('hydrates what the same tree rendered on the server', async () => {
    const page = buildPageResponse('All posts')
    const serverApp = createApp({
      Turbo: buildTurbo(),
      baseUrl: window.location.origin,
      mapping: { 'posts/index': PostsIndex },
      buildVisitAndRemote,
      initialPage: page,
      path: '/posts',
    })
    const serverHTML = renderToString(
      <serverApp.Provider>
        <SpecLayout
          onClick={serverApp.ujs.onClick}
          onSubmit={serverApp.ujs.onSubmit}
        >
          <serverApp.Outlet />
        </SpecLayout>
      </serverApp.Provider>
    )
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(page).replace(
      '<div id="app"></div>',
      `<div id="app">${serverHTML}</div>`
    )
    const mounts = []
    const recordMount = (event) => mounts.push(event.detail.mode)
    const consoleError = vi.spyOn(console, 'error')
    document.addEventListener('superglue:mount', recordMount)

    bootApp(buildTurbo())
    // Hydration finishes, and reports a mismatch, after the mount.
    await new Promise((resolve) => setTimeout(resolve, 50))
    document.removeEventListener('superglue:mount', recordMount)

    expect(mounts).toEqual(['hydrate'])
    expect(consoleError).not.toHaveBeenCalled()
    expect(screen.getByText('All posts')).toBeTruthy()
  })

  it('neither mounts nor listens to Turbo until start', () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    app = createSpecApp({
      Turbo: buildTurbo(),
      baseUrl: window.location.origin,
      mapping: { 'posts/index': PostsIndex },
      buildVisitAndRemote,
    })
    const event = turboRenderEvent(document.createElement('body'), vi.fn())
    const defaultRender = event.detail.render

    document.dispatchEvent(event)

    expect(app.isMounted()).toBe(false)
    expect(document.getElementById(ENVELOPE_SCRIPT_ID)).not.toBeNull()
    expect(event.detail.render).toBe(defaultRender)
  })

  it('takes the CSRF token from the envelope', () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(
      buildPageResponse('All posts', { csrfToken: 'envelope-token' })
    )
    bootApp(buildTurbo())

    expect(app.store.getState().superglue.csrfToken).toEqual('envelope-token')
  })

  it('waits for an envelope on a plain page', () => {
    document.body.innerHTML = '<p>plain</p>'

    bootApp(buildTurbo())

    expect(app.isMounted()).toBe(false)
  })

  it('renders the next envelope in place while mounted', async () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    bootApp(buildTurbo())
    const newBody = document.createElement('body')
    newBody.innerHTML = envelopeHTML(buildPageResponse('Next page'))
    const defaultRender = vi.fn()
    const event = turboRenderEvent(newBody, defaultRender)

    document.dispatchEvent(event)
    window.history.replaceState({}, '', '/posts/2')
    await event.detail.render(document.body, newBody)

    expect(defaultRender).not.toHaveBeenCalled()
    expect(screen.getByText('Next page')).toBeTruthy()
    expect(app.store.getState().superglue.currentPageKey).toEqual('/posts/2')
  })

  it('saves a redirected GET under its response path', async () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    bootApp(buildTurbo())
    const newBody = document.createElement('body')
    newBody.innerHTML = envelopeHTML(buildPageResponse('About us'), {
      responsePath: '/about',
    })
    const event = turboRenderEvent(newBody, vi.fn())

    // Turbo renders under the URL it requested, then moves to the final one.
    document.dispatchEvent(event)
    window.history.replaceState({}, '', '/redirector')
    await event.detail.render(document.body, newBody)
    const keyWhileRendered = app.store.getState().superglue.currentPageKey
    window.history.replaceState({}, '', '/about')
    document.dispatchEvent(new Event('turbo:load'))

    expect(keyWhileRendered).toEqual('/about')
    expect(app.store.getState().superglue.currentPageKey).toEqual('/about')
    expect(app.store.getState().pages['/about']).toBeDefined()
    expect(app.store.getState().pages['/redirector']).toBeUndefined()
    expect(screen.getByText('About us')).toBeTruthy()
  })

  it('keeps the props_at and format out of the page key', async () => {
    window.history.replaceState({}, '', '/posts?page=2&props_at=data.x')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'), {
      responsePath: '/posts?page=2&props_at=data.x&format=json',
    })
    bootApp(buildTurbo())

    expect(app.store.getState().superglue.currentPageKey).toEqual(
      '/posts?page=2'
    )
  })

  it('lets Turbo swap in a plain page and unmounts React', async () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    bootApp(buildTurbo())
    const newBody = document.createElement('body')
    newBody.innerHTML = '<p>plain</p>'
    const defaultRender = vi.fn()
    const event = turboRenderEvent(newBody, defaultRender)

    document.dispatchEvent(event)
    await event.detail.render(document.body, newBody)
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(defaultRender).toHaveBeenCalled()
    expect(app.isMounted()).toBe(false)
  })

  it('hands navigateTo to Turbo with a synthetic envelope', () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    const Turbo = buildTurbo()
    bootApp(Turbo)

    const navigated = app.navigateTo('/posts', { action: 'replace' })
    const [location, options] = Turbo.visit.mock.calls[0]

    expect(navigated).toBe(true)
    expect(location).toEqual('/posts')
    expect(options.action).toEqual('replace')
    expect(options.response.statusCode).toEqual(200)
    expect(options.response.responseHTML).toContain(
      'data-saved-page-key="/posts"'
    )
    const sent = new DOMParser()
      .parseFromString(options.response.responseHTML, 'text/html')
      .getElementById(ENVELOPE_SCRIPT_ID)
    expect(JSON.parse(sent.textContent)).toEqual({})
    expect(app.navigateTo('/missing')).toBe(false)
  })

  it('updates the stored page before navigateTo hands it to Turbo', () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    const Turbo = buildTurbo()
    bootApp(Turbo)

    const navigated = app.navigateTo('/posts', {
      updateContent: (draft) => {
        draft.heading = 'Updated posts'
      },
    })

    expect(navigated).toBe(true)
    expect(app.store.getState().pages['/posts'].data.heading).toEqual(
      'Updated posts'
    )
    expect(Turbo.visit).toHaveBeenCalledTimes(1)
  })

  it('fetches the page when a fresh web view boots on a synthetic envelope', () => {
    window.history.replaceState({}, '', '/posts/9')
    document.body.innerHTML = syntheticEnvelopeHTML('/posts/9')
    const Turbo = buildTurbo()

    bootApp(Turbo)
    expect(app.isMounted()).toBe(false)
    expect(Turbo.visit).not.toHaveBeenCalled()

    document.dispatchEvent(new Event('turbo:load'))

    expect(Turbo.visit).toHaveBeenCalledWith(window.location.href, {
      action: 'replace',
    })
  })

  it('fetches the page when a synthetic envelope names a page this store does not have', async () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    const Turbo = buildTurbo()
    bootApp(Turbo)
    const newBody = document.createElement('body')
    newBody.innerHTML = syntheticEnvelopeHTML('/posts/9')
    const event = turboRenderEvent(newBody, vi.fn())

    document.dispatchEvent(event)
    window.history.replaceState({}, '', '/posts/9')
    await event.detail.render(document.body, newBody)
    document.dispatchEvent(new Event('turbo:load'))

    expect(app.store.getState().superglue.currentPageKey).toEqual('/posts')
    expect(app.store.getState().pages['/posts']).toBeDefined()
    expect(app.store.getState().pages['/posts/9']).toBeUndefined()
    expect(Turbo.visit).toHaveBeenCalledWith(window.location.href, {
      action: 'replace',
    })
  })

  it('fetches the page, without mounting, when a plain page renders a synthetic envelope for a page it does not have', async () => {
    window.history.replaceState({}, '', '/about')
    document.body.innerHTML = '<p>plain</p>'
    const Turbo = buildTurbo()
    bootApp(Turbo)
    const newBody = document.createElement('body')
    newBody.innerHTML = syntheticEnvelopeHTML('/posts/9')
    const defaultRender = vi.fn()
    const event = turboRenderEvent(newBody, defaultRender)

    document.dispatchEvent(event)
    window.history.replaceState({}, '', '/posts/9')
    await event.detail.render(document.body, newBody)
    document.dispatchEvent(new Event('turbo:load'))

    expect(defaultRender).toHaveBeenCalled()
    expect(app.isMounted()).toBe(false)
    expect(Turbo.visit).toHaveBeenCalledWith(window.location.href, {
      action: 'replace',
    })
  })

  it('sends data-sg-remote links through the remote buildVisitAndRemote returns', () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    const appRemote = vi.fn(() => Promise.resolve({ hasError: false }))
    const buildVisitAndRemote = vi.fn(({ visit }) => ({
      visit,
      remote: appRemote,
    }))
    app = startApp(
      createSpecApp({
        Turbo: buildTurbo(),
        baseUrl: window.location.origin,
        mapping: { 'posts/index': PostsIndex },
        buildVisitAndRemote,
      })
    )
    const link = screen.getByText('like')

    link.dispatchEvent(clickEvent())

    expect(buildVisitAndRemote).toHaveBeenCalledWith({
      navigateTo: expect.any(Function),
      visit: expect.any(Function),
      remote: expect.any(Function),
      setFlash: expect.any(Function),
      clearFlash: expect.any(Function),
    })
    expect(appRemote).toHaveBeenCalledWith(
      '/posts/1/like',
      expect.objectContaining({ pageKey: '/posts' })
    )
  })

  it('gives buildVisitAndRemote setFlash and clearFlash bound to the store', () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    let context = null
    const created = createSpecApp({
      Turbo: buildTurbo(),
      baseUrl: window.location.origin,
      mapping: { 'posts/index': PostsIndex },
      buildVisitAndRemote: (given) => {
        context = given
        return { visit: given.visit, remote: given.remote }
      },
    })

    context.setFlash({ notice: 'Saved!' })
    context.setFlash({ alert: 'Error!' })
    context.clearFlash('notice')

    expect(created.store.getState().flash).toEqual({ alert: 'Error!' })
  })

  it('makes a data-sg-remote link a remote instead of a visit', () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    bootApp(buildTurbo())
    fetchMock.mock('begin:http://localhost:3000/posts/1/like', {
      body: JSON.stringify(buildPageResponse('Liked')),
      headers: { 'content-type': 'application/json' },
    })
    const link = screen.getByText('like')
    const event = clickEvent()

    link.dispatchEvent(event)

    // Turbo skips a click whose default is prevented.
    expect(event.defaultPrevented).toBe(true)
    expect(fetchMock.called('begin:http://localhost:3000/posts/1/like')).toBe(
      true
    )
  })

  it('handles data-sg-remote inside data-turbo="false"', () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    bootApp(buildTurbo())
    fetchMock.mock('begin:http://localhost:3000/posts/1/like', {
      body: JSON.stringify(buildPageResponse('Liked')),
      headers: { 'content-type': 'application/json' },
    })
    const link = screen.getByText('like')
    link.parentElement.setAttribute('data-turbo', 'false')
    const event = clickEvent()

    link.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
    expect(fetchMock.called('begin:http://localhost:3000/posts/1/like')).toBe(
      true
    )
  })

  it('leaves a modified click on a data-sg-remote link to the browser', () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    bootApp(buildTurbo())
    fetchMock.mock('*', 500)
    const link = screen.getByText('like')
    const event = clickEvent({ metaKey: true })

    link.dispatchEvent(event)

    expect(seenDefaultPrevented(event)).toBe(false)
    expect(fetchMock.called()).toBe(false)
  })

  it('handles data-sg-remote where the app puts the ujs handlers', () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    const appRemote = vi.fn(() => Promise.resolve({ hasError: false }))
    function Layout({ children, onClick, onSubmit }) {
      return (
        <div>
          <a href="/outside" data-sg-remote="">
            outside
          </a>
          <section onClick={onClick} onSubmit={onSubmit}>
            {children}
          </section>
        </div>
      )
    }
    app = startApp(
      createSpecApp({
        Turbo: buildTurbo(),
        baseUrl: window.location.origin,
        mapping: { 'posts/index': PostsIndex },
        buildVisitAndRemote: ({ visit }) => ({ visit, remote: appRemote }),
      }),
      Layout
    )
    const outside = clickEvent()
    const inside = clickEvent()

    screen.getByText('outside').dispatchEvent(outside)
    screen.getByText('like').dispatchEvent(inside)

    expect(seenDefaultPrevented(outside)).toBe(false)
    expect(inside.defaultPrevented).toBe(true)
    expect(appRemote).toHaveBeenCalledTimes(1)
    expect(app.ujs.onClick).toEqual(expect.any(Function))
  })

  describe('visit (a Superglue visit handed to Turbo)', () => {
    function mockPage(path, heading, overrides = {}) {
      fetchMock.mock(`begin:http://localhost:3000${path}`, {
        body: JSON.stringify(buildPageResponse(heading, overrides)),
        headers: { 'content-type': 'application/json' },
      })
    }

    function bootOnPosts() {
      window.history.replaceState({}, '', '/posts')
      document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
      const Turbo = buildTurbo()
      bootApp(Turbo)
      return Turbo
    }

    it('fetches the page as JSON, saves it and hands it to Turbo with navigateTo', async () => {
      const Turbo = bootOnPosts()
      mockPage('/posts/2', 'Page two')

      const result = await app.visit('/posts/2')
      const [location, options] = Turbo.visit.mock.calls[0]

      expect(result.hasError).toBe(false)
      expect(result.pageKey).toEqual('/posts/2')
      expect(app.store.getState().pages['/posts/2'].data.heading).toEqual(
        'Page two'
      )
      expect(location).toEqual('/posts/2')
      expect(options.action).toEqual('advance')
      expect(options.response.responseHTML).toContain(
        'data-saved-page-key="/posts/2"'
      )
    })

    it('replaces history with data-sg-replace', async () => {
      const Turbo = bootOnPosts()
      mockPage('/posts/2', 'Page two')

      await app.visit('/posts/2', { dataset: { sgReplace: '' } })

      expect(Turbo.visit.mock.calls[0][1].action).toEqual('replace')
    })

    it('applies beforeSave to the page it saves', async () => {
      bootOnPosts()
      mockPage('/posts/2', 'Page two')
      const beforeSave = vi.fn((prev, next) => ({
        ...next,
        data: { heading: 'changed' },
      }))

      await app.visit('/posts/2', { beforeSave })

      expect(beforeSave).toHaveBeenCalled()
      expect(app.store.getState().pages['/posts/2'].data.heading).toEqual(
        'changed'
      )
    })

    it('digs with props_at into a copy of the placeholder, under the clean URL', async () => {
      const Turbo = bootOnPosts()
      fetchMock.mock(
        'begin:http://localhost:3000/posts/2?props_at=data.heading',
        {
          body: JSON.stringify(
            buildGraftResponse({
              componentIdentifier: 'posts/index',
              data: 'Dug',
              path: 'data.heading',
            })
          ),
          headers: { 'content-type': 'application/json' },
        }
      )

      await app.visit('/posts/2?props_at=data.heading', {
        placeholderKey: '/posts',
      })

      expect(app.store.getState().pages['/posts/2'].data.heading).toEqual('Dug')
      expect(Turbo.visit.mock.calls[0][0]).toEqual('/posts/2')
    })

    it('cancels the visit Turbo is running when it starts, and shows the progress bar', async () => {
      const Turbo = bootOnPosts()
      mockPage('/posts/2', 'Page two')

      const visiting = app.visit('/posts/2')
      const progressShown =
        Turbo.session.adapter.showVisitProgressBarAfterDelay.mock.calls.length
      await visiting

      expect(Turbo.session.navigator.stop).toHaveBeenCalled()
      expect(progressShown).toEqual(1)
      expect(Turbo.session.adapter.hideVisitProgressBar).toHaveBeenCalled()
    })

    it('is cancelled by a Turbo visit that starts meanwhile', async () => {
      const Turbo = bootOnPosts()
      fetchMock.mock('begin:http://localhost:3000/posts/2', {
        body: JSON.stringify(buildPageResponse('Page two')),
        headers: { 'content-type': 'application/json' },
        delay: 20,
      })

      const visiting = app.visit('/posts/2').catch(() => 'aborted')
      startTurboVisit('/about')

      expect(await visiting).toEqual('aborted')
      expect(Turbo.visit).not.toHaveBeenCalled()
      expect(app.store.getState().pages['/posts/2']).toBeUndefined()
    })

    it('is cancelled by a Turbo form submission that starts meanwhile', async () => {
      const Turbo = bootOnPosts()
      fetchMock.mock('begin:http://localhost:3000/posts/2', {
        body: JSON.stringify(buildPageResponse('Page two')),
        headers: { 'content-type': 'application/json' },
        delay: 20,
      })

      const visiting = app.visit('/posts/2').catch(() => 'aborted')
      document.dispatchEvent(new CustomEvent('turbo:submit-start'))

      expect(await visiting).toEqual('aborted')
      expect(Turbo.visit).not.toHaveBeenCalled()
    })

    it('hands an HTML answer to Turbo as it is', async () => {
      const Turbo = bootOnPosts()
      fetchMock.mock('begin:http://localhost:3000/plain', {
        status: 200,
        body: '<html><body><h1>plain</h1></body></html>',
        headers: { 'content-type': 'text/html' },
      })

      app.visit('/plain')
      await vi.waitFor(() => expect(Turbo.visit).toHaveBeenCalled())
      const [location, options] = Turbo.visit.mock.calls[0]

      expect(location).toEqual('http://localhost:3000/plain')
      expect(options.response.statusCode).toEqual(200)
      expect(options.response.responseHTML).toContain('<h1>plain</h1>')
    })

    it('makes a data-sg-visit link a Superglue visit', async () => {
      const Turbo = bootOnPosts()
      mockPage('/posts/2', 'Page two')
      const event = clickEvent()

      screen.getByText('next').dispatchEvent(event)
      await vi.waitFor(() => expect(Turbo.visit).toHaveBeenCalled())

      expect(event.defaultPrevented).toBe(true)
      expect(app.store.getState().pages['/posts/2']).toBeDefined()
    })
  })

  it('makes a data-sg-remote form a remote and disables its button meanwhile', async () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    let finishRemote
    const appRemote = vi.fn(
      () => new Promise((resolve) => (finishRemote = resolve))
    )
    app = startApp(
      createSpecApp({
        Turbo: buildTurbo(),
        baseUrl: window.location.origin,
        mapping: { 'posts/index': PostsIndex },
        buildVisitAndRemote: ({ visit }) => ({ visit, remote: appRemote }),
      })
    )
    const button = screen.getByText('like it')

    button.click()
    const disabledDuring = button.disabled
    finishRemote({ hasError: false })
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(appRemote).toHaveBeenCalledWith(
      '/posts/1/like',
      expect.objectContaining({ method: 'POST', pageKey: '/posts' })
    )
    expect(disabledDuring).toBe(true)
    expect(button.disabled).toBe(false)
  })

  it('leaves a form without data-sg-remote to Turbo', () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    bootApp(buildTurbo())
    fetchMock.mock('*', 500)
    const form = document.querySelector('form')
    const event = new Event('submit', { bubbles: true, cancelable: true })

    form.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(false)
    expect(fetchMock.called()).toBe(false)
  })
})
