import { describe, expect, it, vi, afterEach } from 'vitest'
import fetchMock from 'fetch-mock'
import { buildVisits } from '../../../../lib/navigators/turbo/visits'
import { createStore } from '../../../../lib/store'

const BASE_URL = 'http://localhost:3000'

afterEach(() => {
  fetchMock.restore()
  document.body.innerHTML = ''
})

function buildTurbo() {
  return {
    visit: vi.fn(),
    cache: {
      exemptPageFromPreview: vi.fn(),
      exemptPageFromCache: vi.fn(),
    },
  }
}

function setup() {
  const { store, extra } = createStore()
  extra.config.baseUrl = BASE_URL
  const Turbo = buildTurbo()
  const visits = buildVisits({
    store,
    extra,
    Turbo,
    baseUrl: BASE_URL,
    rootElementId: 'app',
  })

  return { Turbo, visits }
}

// Turbo dispatches turbo:before-prefetch on the link it's about to prefetch.
function prefetch(visits, link) {
  document.body.appendChild(link)
  const event = new CustomEvent('turbo:before-prefetch', {
    bubbles: true,
    cancelable: true,
  })
  link.addEventListener('turbo:before-prefetch', visits.onBeforePrefetch)
  link.dispatchEvent(event)
  return event
}

function buildLink(attribute) {
  const link = document.createElement('a')
  link.href = '/posts/2'
  if (attribute) {
    link.setAttribute(attribute, '')
  }
  return link
}

describe('buildVisits', () => {
  describe('onBeforePrefetch', () => {
    it("skips prefetching a data-sg-remote link, which isn't a Turbo visit", () => {
      const { visits } = setup()

      const event = prefetch(visits, buildLink('data-sg-remote'))

      expect(event.defaultPrevented).toBe(true)
    })

    it("skips prefetching a data-sg-visit link, which isn't a Turbo visit", () => {
      const { visits } = setup()

      const event = prefetch(visits, buildLink('data-sg-visit'))

      expect(event.defaultPrevented).toBe(true)
    })

    it('lets Turbo prefetch a plain link', () => {
      const { visits } = setup()

      const event = prefetch(visits, buildLink())

      expect(event.defaultPrevented).toBe(false)
    })
  })

  describe('superglueVisit', () => {
    it("hands an error page to Turbo with its status and redirect, under the page's URL", async () => {
      const { Turbo, visits } = setup()
      fetchMock.mock('begin:http://localhost:3000/posts/2', {
        status: 500,
        body: '<html><body><h1>Something went wrong</h1></body></html>',
        headers: { 'content-type': 'text/html' },
        redirectUrl:
          'http://localhost:3000/oops?props_at=data.list&format=json',
      })

      visits.superglueVisit('/posts/2?props_at=data.list')
      await vi.waitFor(() => expect(Turbo.visit).toHaveBeenCalled())
      const [location, options] = Turbo.visit.mock.calls[0]

      expect(location).toEqual('http://localhost:3000/oops')
      expect(options.action).toEqual('advance')
      expect(options.response.statusCode).toEqual(500)
      expect(options.response.redirected).toBe(true)
      expect(options.response.responseHTML).toContain('Something went wrong')
    })
  })
})
