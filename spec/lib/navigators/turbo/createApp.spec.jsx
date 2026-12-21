import { describe, expect, it, vi, afterEach } from 'vitest'
import React, { useContext } from 'react'
import fetchMock from 'fetch-mock'
import { screen } from '@testing-library/react'
import { createApp } from '../../../../lib/navigators/turbo'
import {
  ENVELOPE_SCRIPT_ID,
  SAVED_PAGE_ATTRIBUTE,
} from '../../../../lib/navigators/turbo/envelope'
import { NavigationContext, useContent } from '../../../../lib/index'
import { buildSaveResponse, buildGraftResponse } from '../../../support/store'

let app = null

afterEach(() => {
  app?.uninstall()
  app = null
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

function buildPageResponse(heading) {
  return buildSaveResponse({
    componentIdentifier: 'posts/index',
    data: { heading },
    title: heading,
  })
}

function envelopeHTML(page) {
  return `<div id="app"></div><script type="application/json" id="${ENVELOPE_SCRIPT_ID}">${JSON.stringify(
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

// Turbo's request for a visit: turbo:before-fetch-request from the document
// (frames and prefetches dispatch it from their element).
function fetchRequestFor(path, target = document.documentElement) {
  const originalUrl = new URL(path, window.location.href)
  const event = new CustomEvent('turbo:before-fetch-request', {
    bubbles: true,
    cancelable: true,
    detail: { url: originalUrl, fetchOptions: {} },
  })
  target.dispatchEvent(event)
  return { event, originalUrl }
}

// Turbo renders the next page: turbo:before-render, at the new URL.
async function renderNextEnvelope(path, headingOrPage) {
  const page =
    typeof headingOrPage === 'string'
      ? buildPageResponse(headingOrPage)
      : headingOrPage
  const newBody = document.createElement('body')
  newBody.innerHTML = envelopeHTML(page)
  const event = turboRenderEvent(newBody, vi.fn())
  document.dispatchEvent(event)
  window.history.replaceState({}, '', path)
  await event.detail.render(document.body, newBody)
  return event
}

function bootApp(Turbo) {
  app = createApp({
    Turbo,
    baseUrl: window.location.origin,
    mapping: { 'posts/index': PostsIndex },
  })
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

  it('sends data-sg-remote links through the remote buildRemote returns', () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    const appRemote = vi.fn(() => Promise.resolve({ hasError: false }))
    const buildRemote = vi.fn(() => appRemote)
    app = createApp({
      Turbo: buildTurbo(),
      baseUrl: window.location.origin,
      mapping: { 'posts/index': PostsIndex },
      buildRemote,
    })
    const link = screen.getByText('like')

    link.dispatchEvent(clickEvent())

    expect(buildRemote).toHaveBeenCalledWith({ remote: expect.any(Function) })
    expect(appRemote).toHaveBeenCalledWith(
      'http://localhost:3000/posts/1/like',
      expect.objectContaining({ pageKey: '/posts' })
    )
    expect(app.remote).toBe(appRemote)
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

  it('handles data-sg-remote where the Layout puts the ujs handlers', () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    const appRemote = vi.fn(() => Promise.resolve({ hasError: false }))
    function Layout({ children, ujs }) {
      return (
        <div>
          <a href="/outside" data-sg-remote="">
            outside
          </a>
          <section onClick={ujs.onClick} onSubmit={ujs.onSubmit}>
            {children}
          </section>
        </div>
      )
    }
    app = createApp({
      Turbo: buildTurbo(),
      baseUrl: window.location.origin,
      mapping: { 'posts/index': PostsIndex },
      buildRemote: () => appRemote,
      Layout,
    })
    const outside = clickEvent()
    const inside = clickEvent()

    screen.getByText('outside').dispatchEvent(outside)
    screen.getByText('like').dispatchEvent(inside)

    expect(seenDefaultPrevented(outside)).toBe(false)
    expect(inside.defaultPrevented).toBe(true)
    expect(appRemote).toHaveBeenCalledTimes(1)
    expect(app.ujs.onClick).toEqual(expect.any(Function))
  })

  it('hands a GET visit to Turbo and returns nothing', () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    const Turbo = buildTurbo()
    bootApp(Turbo)

    const returned = app.visit('/posts/2', { dataset: { sgReplace: 'true' } })

    expect(returned).toBeUndefined()
    expect(Turbo.visit).toHaveBeenCalledWith('http://localhost:3000/posts/2', {
      action: 'replace',
    })
  })

  it('applies a visit beforeSave to the envelope Turbo renders for it', async () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    bootApp(buildTurbo())
    const beforeSave = vi.fn((prev, next) => {
      next.data.heading = next.data.heading + ' (merged)'
      return next
    })

    app.visit('/posts/2', { beforeSave })
    await renderNextEnvelope('/posts/2', 'Page two')

    expect(beforeSave).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Page two (merged)')).toBeTruthy()
  })

  it('drops a pending beforeSave when another visit starts', async () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    bootApp(buildTurbo())
    const beforeSave = vi.fn((prev, next) => next)

    app.visit('/posts/2', { beforeSave })
    startTurboVisit('/posts/3')
    startTurboVisit('/posts/2')
    await renderNextEnvelope('/posts/2', 'Page two')

    expect(beforeSave).not.toHaveBeenCalled()
  })

  it('drops a pending beforeSave when a form submission starts', async () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    bootApp(buildTurbo())
    const beforeSave = vi.fn((prev, next) => next)

    app.visit('/posts/2', { beforeSave })
    // A form submission's request is dispatched from its form.
    const form = document.querySelector('form')
    fetchRequestFor('/posts', form)
    await renderNextEnvelope('/posts/2', 'Page two')

    expect(beforeSave).not.toHaveBeenCalled()
  })

  describe('digging (props_at with a placeholder)', () => {
    it('visits the clean URL and adds props_at to its request only', () => {
      window.history.replaceState({}, '', '/posts')
      document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
      const Turbo = buildTurbo()
      bootApp(Turbo)

      app.visit('/posts/2?props_at=data.heading')
      const { event, originalUrl } = fetchRequestFor('/posts/2')

      expect(Turbo.visit).toHaveBeenCalledWith(
        'http://localhost:3000/posts/2',
        { action: 'advance' }
      )
      expect(event.detail.url.searchParams.get('props_at')).toEqual(
        'data.heading'
      )
      expect(originalUrl.href).toEqual('http://localhost:3000/posts/2')
    })

    it('leaves frame and prefetch requests alone', () => {
      window.history.replaceState({}, '', '/posts')
      document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
      bootApp(buildTurbo())
      const link = document.createElement('a')
      document.body.append(link)

      app.visit('/posts/2?props_at=data.heading')
      const { event } = fetchRequestFor('/posts/2', link)

      expect(event.detail.url.searchParams.has('props_at')).toBe(false)
    })

    it('copies the placeholder and saves the graft into it with beforeSave', async () => {
      window.history.replaceState({}, '', '/posts')
      document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
      bootApp(buildTurbo())
      const beforeSave = vi.fn((prev, next) => {
        next.data.heading = next.data.heading + ' (merged)'
        return next
      })

      app.visit('/posts/2?props_at=data.heading', { beforeSave })
      fetchRequestFor('/posts/2')
      await renderNextEnvelope(
        '/posts/2',
        buildGraftResponse({
          componentIdentifier: 'posts/index',
          data: 'Dug heading',
          path: 'data.heading',
        })
      )
      const { pages } = app.store.getState()

      expect(beforeSave).toHaveBeenCalledTimes(1)
      expect(screen.getByText('Dug heading (merged)')).toBeTruthy()
      expect(pages['/posts'].data.heading).toEqual('All posts')
    })

    it('visits in full when the placeholder is not stored', () => {
      window.history.replaceState({}, '', '/posts')
      document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
      bootApp(buildTurbo())
      vi.spyOn(console, 'warn').mockImplementation(() => {})

      app.visit('/posts/2?props_at=data.heading', {
        placeholderKey: '/missing',
      })
      const { event } = fetchRequestFor('/posts/2')

      expect(event.detail.url.searchParams.has('props_at')).toBe(false)
      expect(console.warn).toHaveBeenCalled()
    })
  })

  it('makes a data-sg-remote form a remote and disables its button meanwhile', async () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    let finishRemote
    const appRemote = vi.fn(
      () => new Promise((resolve) => (finishRemote = resolve))
    )
    app = createApp({
      Turbo: buildTurbo(),
      baseUrl: window.location.origin,
      mapping: { 'posts/index': PostsIndex },
      buildRemote: () => appRemote,
    })
    const button = screen.getByText('like it')

    button.click()
    const disabledDuring = button.disabled
    finishRemote({ hasError: false })
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(appRemote).toHaveBeenCalledWith(
      'http://localhost:3000/posts/1/like',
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
