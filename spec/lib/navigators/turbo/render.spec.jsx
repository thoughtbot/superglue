import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { buildRenderer } from '../../../../lib/navigators/turbo/render'
import {
  APP_ATTRIBUTE,
  ENVELOPE_SCRIPT_ID,
  PageBody,
} from '../../../../lib/navigators/turbo/envelope'

let renderer = null

beforeEach(() => {
  document.documentElement.replaceChild(
    document.createElement('body'),
    document.body
  )
})

afterEach(() => {
  renderer?.unmount()
  renderer = null
})

function Page() {
  return <h1>A page</h1>
}

function buildPages({ hasPage = true } = {}) {
  return {
    hasPage: vi.fn(() => hasPage),
    locationPageKey: vi.fn(() => '/posts'),
    restorePage: vi.fn(),
    saveEnvelope: vi.fn(() => true),
    refreshAfterLoad: vi.fn(),
  }
}

function startRenderer(pages) {
  renderer = buildRenderer({
    rootElementId: 'app',
    renderApp: () => <Page />,
    pages,
  })
  return renderer
}

// A Superglue page Turbo rendered, which React mounts on.
function mountOnEnvelope() {
  document.body.innerHTML = `<div id="app"></div><script type="application/json" id="${ENVELOPE_SCRIPT_ID}">{}</script>`
  renderer.mount(new PageBody(document.body))
}

// A body React was mounted on, as Turbo's cache keeps it.
function buildSnapshotBody() {
  const body = document.createElement('body')
  body.setAttribute(APP_ATTRIBUTE, '')
  body.innerHTML = '<div id="app"><h1>A page</h1></div>'
  return body
}

function buildPlainBody() {
  const body = document.createElement('body')
  body.innerHTML = '<h1 id="plain">A plain page</h1>'
  return body
}

// Turbo's own render: the new body replaces the current one.
function buildDefaultRender() {
  return vi.fn((currentBody, newBody) => {
    document.documentElement.replaceChild(newBody, currentBody)
  })
}

function beforeRender(newBody, defaultRender) {
  const event = new CustomEvent('turbo:before-render', {
    detail: { newBody, render: defaultRender },
  })
  renderer.onBeforeRender(event)
  return event.detail
}

function recordMounts() {
  const modes = []
  const record = (event) => modes.push(event.detail.mode)
  document.addEventListener('superglue:mount', record)
  return {
    modes,
    stop: () => document.removeEventListener('superglue:mount', record),
  }
}

const nextTick = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('buildRenderer', () => {
  it('restores a stored snapshot in place while mounted', async () => {
    const pages = buildPages()
    startRenderer(pages)
    mountOnEnvelope()
    const defaultRender = buildDefaultRender()
    const currentBody = document.body

    const detail = beforeRender(buildSnapshotBody(), defaultRender)
    await detail.render(currentBody, detail.newBody)

    expect(defaultRender).not.toHaveBeenCalled()
    expect(document.body).toBe(currentBody)
    expect(pages.restorePage).toHaveBeenCalledWith('/posts')
  })

  it('swaps in a stored snapshot and hydrates it while not mounted', async () => {
    const pages = buildPages()
    startRenderer(pages)
    const defaultRender = buildDefaultRender()
    const snapshotBody = buildSnapshotBody()
    const mounts = recordMounts()

    const detail = beforeRender(snapshotBody, defaultRender)
    await detail.render(document.body, snapshotBody)
    mounts.stop()

    expect(defaultRender).toHaveBeenCalled()
    expect(document.body).toBe(snapshotBody)
    expect(pages.restorePage).toHaveBeenCalledWith('/posts')
    expect(mounts.modes).toEqual(['hydrate'])
  })

  it('swaps in an evicted snapshot, unmounts and refreshes while mounted', async () => {
    const pages = buildPages({ hasPage: false })
    startRenderer(pages)
    mountOnEnvelope()
    const defaultRender = buildDefaultRender()
    const oldRoot = document.getElementById('app')
    const snapshotBody = buildSnapshotBody()

    const detail = beforeRender(snapshotBody, defaultRender)
    await detail.render(document.body, snapshotBody)
    await nextTick()

    expect(defaultRender).toHaveBeenCalled()
    expect(document.body).toBe(snapshotBody)
    expect(pages.refreshAfterLoad).toHaveBeenCalled()
    expect(pages.restorePage).not.toHaveBeenCalled()
    expect(oldRoot.childNodes.length).toEqual(0)
  })

  it("leaves an evicted snapshot to Turbo's render and refreshes while not mounted", () => {
    const pages = buildPages({ hasPage: false })
    startRenderer(pages)
    const defaultRender = buildDefaultRender()

    const detail = beforeRender(buildSnapshotBody(), defaultRender)

    expect(detail.render).toBe(defaultRender)
    expect(pages.refreshAfterLoad).toHaveBeenCalled()
  })

  it("leaves a plain page to Turbo's render while not mounted", () => {
    const pages = buildPages()
    startRenderer(pages)
    const defaultRender = buildDefaultRender()

    const detail = beforeRender(buildPlainBody(), defaultRender)

    expect(detail.render).toBe(defaultRender)
    expect(pages.refreshAfterLoad).not.toHaveBeenCalled()
    expect(pages.restorePage).not.toHaveBeenCalled()
    expect(pages.saveEnvelope).not.toHaveBeenCalled()
  })

  it("keeps React's markup in the old body until Turbo has cloned it", async () => {
    const pages = buildPages()
    startRenderer(pages)
    mountOnEnvelope()
    const defaultRender = buildDefaultRender()
    const oldRoot = document.getElementById('app')
    const plainBody = buildPlainBody()

    const detail = beforeRender(plainBody, defaultRender)
    await detail.render(document.body, plainBody)
    const markupAfterSwap = oldRoot.innerHTML
    await nextTick()

    expect(document.body).toBe(plainBody)
    expect(markupAfterSwap).toEqual('<h1>A page</h1>')
    expect(oldRoot.innerHTML).toEqual('')
  })
})
