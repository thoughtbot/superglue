import { describe, expect, it, vi, afterEach } from 'vitest'
import React, { useContext } from 'react'
import fetchMock from 'fetch-mock'
import { screen } from '@testing-library/react'
import { createApp } from '../../../../lib/navigators/turbo'
import { ENVELOPE_SCRIPT_ID } from '../../../../lib/navigators/turbo/envelope'
import { NavigationContext, useContent } from '../../../../lib/index'
import { buildSaveResponse } from '../../../support/store'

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
      <a href="/posts/1/like" data-turbo-action="sg:remote">
        like
      </a>
      <form action="/posts" method="post">
        <button>create</button>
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

function buildTurbo() {
  return {
    visit: vi.fn(),
    cache: {
      exemptPageFromPreview: vi.fn(),
      exemptPageFromCache: vi.fn(),
    },
  }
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
    expect(app.navigateTo('/missing')).toBe(false)
  })

  it('makes an sg:remote link a remote instead of a visit', () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    bootApp(buildTurbo())
    fetchMock.mock('begin:http://localhost:3000/posts/1/like', {
      body: JSON.stringify(buildPageResponse('Liked')),
      headers: { 'content-type': 'application/json' },
    })
    const link = screen.getByText('like')
    const originalEvent = new MouseEvent('click', { cancelable: true })
    const event = new CustomEvent('turbo:click', {
      bubbles: true,
      cancelable: true,
      detail: { url: 'http://localhost:3000/posts/1/like', originalEvent },
    })

    link.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
    expect(originalEvent.defaultPrevented).toBe(true)
    expect(fetchMock.called('begin:http://localhost:3000/posts/1/like')).toBe(
      true
    )
  })

  it('submits a non-GET form inside the root as a Superglue visit', () => {
    window.history.replaceState({}, '', '/posts')
    document.body.innerHTML = envelopeHTML(buildPageResponse('All posts'))
    bootApp(buildTurbo())
    fetchMock.mock('begin:http://localhost:3000/posts', {
      body: JSON.stringify(buildPageResponse('Created')),
      headers: { 'content-type': 'application/json' },
    })
    const form = document.querySelector('form')
    const event = new Event('submit', { bubbles: true, cancelable: true })

    form.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
    expect(fetchMock.lastOptions().method).toEqual('POST')
  })
})
