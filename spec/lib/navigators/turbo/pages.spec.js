import { describe, expect, it, vi } from 'vitest'
import { buildPages } from '../../../../lib/navigators/turbo/pages'
import { createStore } from '../../../../lib/store'
import { buildSaveResponse, buildGraftResponse } from '../../../support/store'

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
  const { store } = createStore()
  const Turbo = buildTurbo()
  const reload = vi.fn()
  const pages = buildPages({ store, Turbo, reload })

  return { store, Turbo, reload, pages }
}

function buildPage(overrides = {}) {
  return buildSaveResponse({
    componentIdentifier: 'posts/index',
    data: { heading: 'Posts' },
    assets: ['/assets/app.js'],
    ...overrides,
  })
}

function finishTurboVisit() {
  document.dispatchEvent(new Event('turbo:load'))
}

describe('buildPages', () => {
  describe("a page's restoreStrategy on Turbo's cache", () => {
    it('keeps fromCacheOnly cached, never as a preview', () => {
      const { Turbo, pages } = setup()

      pages.saveServerPage(
        buildPage({ restoreStrategy: 'fromCacheOnly' }),
        '/posts'
      )

      expect(Turbo.cache.exemptPageFromPreview).toHaveBeenCalled()
      expect(Turbo.cache.exemptPageFromCache).not.toHaveBeenCalled()
    })

    it('keeps fromCacheAndRevisitInBackground cached, never as a preview', () => {
      const { Turbo, pages } = setup()

      pages.saveServerPage(
        buildPage({ restoreStrategy: 'fromCacheAndRevisitInBackground' }),
        '/posts'
      )

      expect(Turbo.cache.exemptPageFromPreview).toHaveBeenCalled()
      expect(Turbo.cache.exemptPageFromCache).not.toHaveBeenCalled()
    })

    it('keeps revisitOnly out of the cache', () => {
      const { Turbo, pages } = setup()

      pages.saveServerPage(
        buildPage({ restoreStrategy: 'revisitOnly' }),
        '/posts'
      )

      expect(Turbo.cache.exemptPageFromCache).toHaveBeenCalled()
      expect(Turbo.cache.exemptPageFromPreview).not.toHaveBeenCalled()
    })

    it('keeps a page without a restoreStrategy out of the cache', () => {
      const { Turbo, pages } = setup()

      pages.saveServerPage(buildPage({ restoreStrategy: undefined }), '/posts')

      expect(Turbo.cache.exemptPageFromCache).toHaveBeenCalled()
      expect(Turbo.cache.exemptPageFromPreview).not.toHaveBeenCalled()
    })
  })

  describe('restorePage', () => {
    it('restores fromCacheOnly without a refresh', () => {
      const { store, Turbo, pages } = setup()
      pages.saveServerPage(
        buildPage({ restoreStrategy: 'fromCacheOnly' }),
        '/posts'
      )
      pages.saveServerPage(
        buildPage({ restoreStrategy: 'fromCacheOnly' }),
        '/about'
      )

      pages.restorePage('/posts')
      finishTurboVisit()

      expect(store.getState().superglue.currentPageKey).toEqual('/posts')
      expect(Turbo.visit).not.toHaveBeenCalled()
    })

    it('restores fromCacheAndRevisitInBackground, then refreshes once Turbo is done', () => {
      const { store, Turbo, pages } = setup()
      pages.saveServerPage(
        buildPage({ restoreStrategy: 'fromCacheAndRevisitInBackground' }),
        '/posts'
      )

      pages.restorePage('/posts')
      const visitedBeforeLoad = Turbo.visit.mock.calls.length
      finishTurboVisit()

      expect(store.getState().superglue.currentPageKey).toEqual('/posts')
      expect(visitedBeforeLoad).toEqual(0)
      expect(Turbo.visit).toHaveBeenCalledWith(window.location.href, {
        action: 'replace',
      })
    })
  })

  describe('saveServerPage', () => {
    it('saves the first page, which no assets are known before', () => {
      const { store, reload, pages } = setup()

      pages.saveServerPage(buildPage(), '/posts')

      expect(reload).not.toHaveBeenCalled()
      expect(store.getState().pages['/posts']).toBeDefined()
      expect(store.getState().superglue.currentPageKey).toEqual('/posts')
    })

    it('reloads, without saving, a page whose assets changed', () => {
      const { store, reload, pages } = setup()
      pages.saveServerPage(buildPage(), '/posts')

      pages.saveServerPage(
        buildPage({ assets: ['/assets/app-v2.js'] }),
        '/about'
      )

      expect(reload).toHaveBeenCalledTimes(1)
      expect(store.getState().pages['/about']).toBeUndefined()
      expect(store.getState().superglue.currentPageKey).toEqual('/posts')
    })

    it('reloads, without saving, a graft that came through Turbo', () => {
      const { store, reload, pages } = setup()
      pages.saveServerPage(buildPage(), '/posts')

      pages.saveServerPage(
        buildGraftResponse({
          componentIdentifier: 'posts/index',
          data: 'Dug',
          path: 'data.heading',
          assets: ['/assets/app.js'],
        }),
        '/posts'
      )

      expect(reload).toHaveBeenCalledTimes(1)
      expect(store.getState().pages['/posts'].data.heading).toEqual('Posts')
    })
  })
})
