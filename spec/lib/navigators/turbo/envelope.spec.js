import { describe, expect, it } from 'vitest'
import {
  buildSyntheticEnvelope,
  ENVELOPE_SCRIPT_ID,
  SAVED_PAGE_ATTRIBUTE,
} from '../../../../lib/navigators/turbo/envelope'

describe('buildSyntheticEnvelope', () => {
  it('copies the head with the page title and names the stored page', () => {
    const head = document.createElement('head')
    head.innerHTML = '<title>Old</title><meta name="kept" content="yes">'

    const html = buildSyntheticEnvelope({
      head,
      title: 'New title',
      rootElementId: 'app',
      pageKey: '/posts?q="x"',
    })
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const script = doc.getElementById(ENVELOPE_SCRIPT_ID)

    expect(doc.title).toEqual('New title')
    expect(doc.querySelector('meta[name="kept"]')).not.toBeNull()
    expect(doc.getElementById('app')).not.toBeNull()
    expect(script.getAttribute(SAVED_PAGE_ATTRIBUTE)).toEqual('/posts?q="x"')
    expect(JSON.parse(script.textContent)).toEqual({})
    expect(head.querySelector('title').textContent).toEqual('Old')
  })
})
