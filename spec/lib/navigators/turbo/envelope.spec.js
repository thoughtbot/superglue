import { describe, expect, it } from 'vitest'
import {
  denormalizePage,
  buildSyntheticEnvelope,
  ENVELOPE_SCRIPT_ID,
  SAVED_PAGE_ATTRIBUTE,
} from '../../../../lib/navigators/turbo/envelope'
import { normalizeResponse } from '../../../../lib/utils'
import { buildPage } from '../../../support/store'

describe('denormalizePage', () => {
  function buildNormalizedPage() {
    const page = buildPage({
      componentIdentifier: 'posts/index',
      data: {
        header: { __id: 'header' },
        posts: [{ __id: 'post-1' }],
      },
    })
    const fragments = {
      header: { title: 'Hi', menu: { __id: 'menu' } },
      menu: { items: ['a'] },
      'post-1': { id: 1 },
    }

    return { page, fragments }
  }

  it('expands fragment refs and lists their paths, outer before inner', () => {
    const { page, fragments } = buildNormalizedPage()

    const response = denormalizePage(page, fragments)

    expect(response.data).toEqual({
      header: { title: 'Hi', menu: { items: ['a'] } },
      posts: [{ id: 1 }],
    })
    expect(response.fragments).toEqual([
      { id: 'header', path: 'data.header' },
      { id: 'menu', path: 'data.header.menu' },
      { id: 'post-1', path: 'data.posts.0' },
    ])
    expect(response.action).toEqual('savePage')
    expect(response.defers).toEqual([])
    expect(response).not.toHaveProperty('savedAt')
  })

  it('normalizes back to the stored page and fragments', () => {
    const { page, fragments } = buildNormalizedPage()

    const response = denormalizePage(page, fragments)
    const { normalized, fragments: renormalized } = normalizeResponse(response)

    expect(normalized.data).toEqual(page.data)
    expect(renormalized).toEqual(fragments)
  })
})

describe('buildSyntheticEnvelope', () => {
  it('copies the head with the page title and embeds the page safely', () => {
    const head = document.createElement('head')
    head.innerHTML = '<title>Old</title><meta name="kept" content="yes">'
    const page = { data: { body: 'a </script><!-- b' }, fragments: [] }

    const html = buildSyntheticEnvelope({
      head,
      title: 'New title',
      rootElementId: 'app',
      pageKey: '/posts?q="x"',
      page,
    })
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const script = doc.getElementById(ENVELOPE_SCRIPT_ID)

    expect(doc.title).toEqual('New title')
    expect(doc.querySelector('meta[name="kept"]')).not.toBeNull()
    expect(doc.getElementById('app')).not.toBeNull()
    expect(script.getAttribute(SAVED_PAGE_ATTRIBUTE)).toEqual('/posts?q="x"')
    expect(JSON.parse(script.textContent)).toEqual(page)
    expect(head.querySelector('title').textContent).toEqual('Old')
  })
})
