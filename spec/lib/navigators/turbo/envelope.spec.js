import { describe, expect, it } from 'vitest'
import {
  buildSyntheticEnvelope,
  ENVELOPE_SCRIPT_ID,
  SAVED_PAGE_ATTRIBUTE,
  PageBody,
} from '../../../../lib/navigators/turbo/envelope'

describe('buildSyntheticEnvelope', () => {
  it('copies the head as is and names the stored page', () => {
    const head = document.createElement('head')
    head.innerHTML = '<title>Old</title><meta name="kept" content="yes">'

    const html = buildSyntheticEnvelope({
      head,
      rootElementId: 'app',
      pageKey: '/posts?q="x"',
    })
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const script = doc.getElementById(ENVELOPE_SCRIPT_ID)

    expect(doc.title).toEqual('Old')
    expect(doc.querySelector('meta[name="kept"]')).not.toBeNull()
    expect(doc.getElementById('app')).not.toBeNull()
    expect(script.getAttribute(SAVED_PAGE_ATTRIBUTE)).toEqual('/posts?q="x"')
    expect(JSON.parse(script.textContent)).toEqual({})
  })
})

describe('PageBody', () => {
  function buildBody(html, attributes = '') {
    const doc = new DOMParser().parseFromString(
      `<body ${attributes}>${html}</body>`,
      'text/html'
    )
    return doc.body
  }

  it('reads a server envelope', () => {
    const body = new PageBody(
      buildBody(
        `<div id="app"></div><script type="application/json" id="${ENVELOPE_SCRIPT_ID}" data-sg-response-path="/about">{"data":{"title":"About"}}</script>`
      )
    )

    expect(body.hasEnvelope()).toBe(true)
    expect(body.isSnapshot()).toBe(false)
    expect(body.responsePath()).toEqual('/about')
    expect(body.savedPageKey()).toBeNull()
    expect(body.readPage()).toEqual({ data: { title: 'About' } })
  })

  it('reads a synthetic envelope', () => {
    const body = new PageBody(
      buildBody(
        `<script type="application/json" id="${ENVELOPE_SCRIPT_ID}" ${SAVED_PAGE_ATTRIBUTE}="/posts/1">{}</script>`
      )
    )

    expect(body.hasEnvelope()).toBe(true)
    expect(body.savedPageKey()).toEqual('/posts/1')
    expect(body.responsePath()).toBeNull()
  })

  it('reads a snapshot and a Turbo page', () => {
    const snapshot = new PageBody(
      buildBody('<div id="app"><p>rendered</p></div>', 'data-sg-app')
    )
    const turboPage = new PageBody(buildBody('<h1>plain</h1>'))

    expect(snapshot.isSnapshot()).toBe(true)
    expect(snapshot.hasEnvelope()).toBe(false)
    expect(turboPage.isSnapshot()).toBe(false)
    expect(turboPage.hasEnvelope()).toBe(false)
  })

  it('marks the body, drops the page script and returns the root on prepareForMount', () => {
    const element = buildBody(
      `<div id="app"></div><script type="application/json" id="${ENVELOPE_SCRIPT_ID}">{}</script>`
    )
    const body = new PageBody(element)

    const root = body.prepareForMount('app')

    expect(root).toBe(element.querySelector('#app'))
    expect(body.isSnapshot()).toBe(true)
    expect(body.hasEnvelope()).toBe(false)
  })

  it('adds the root on prepareForMount when the body has none', () => {
    const element = buildBody('<p>no root</p>')

    const root = new PageBody(element).prepareForMount('app')

    expect(root.id).toEqual('app')
    expect(element.firstElementChild).toBe(root)
  })
})
