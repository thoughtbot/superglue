import { urlToPageKey, needsRefresh } from '../../utils'
import { saveAndProcessPage } from '../../action_creators'
import { setActivePage, receiveResponse } from '../../actions'
import { PageResponse, SuperglueStore } from '../../types'
import { PageBody } from './envelope'
import { TurboLike } from './types'

/**
 * Pages into the store from what Turbo renders: a server envelope's page
 * is saved, a synthetic one's is in the store already. Making a page the
 * current one also tells Turbo how to cache it, from its restoreStrategy.
 */
export function buildPages({
  store,
  Turbo,
  reload = () => window.location.reload(),
}: {
  store: SuperglueStore
  Turbo: TurboLike
  /** A full page load; specs pass their own. */
  reload?: () => void
}) {
  const locationPageKey = () => urlToPageKey(window.location.href)
  const hasPage = (pageKey: string) => !!store.getState().pages[pageKey]

  const activatePage = (pageKey: string) => {
    store.dispatch(setActivePage({ pageKey }))
    const { restoreStrategy } = store.getState().pages[pageKey]
    const restoresFromCache =
      restoreStrategy === 'fromCacheOnly' ||
      restoreStrategy === 'fromCacheAndRevisitInBackground'

    if (restoresFromCache) {
      Turbo.cache.exemptPageFromPreview()
    } else {
      Turbo.cache.exemptPageFromCache()
    }
  }

  const refreshAfterLoad = () => {
    document.addEventListener(
      'turbo:load',
      () => Turbo.visit(window.location.href, { action: 'replace' }),
      { once: true }
    )
  }

  const restorePage = (pageKey: string) => {
    activatePage(pageKey)
    const { restoreStrategy } = store.getState().pages[pageKey]

    if (restoreStrategy !== 'fromCacheOnly') {
      refreshAfterLoad()
    }
  }

  const saveServerPage = (page: PageResponse, pageKey: string) => {
    const { assets } = store.getState().superglue
    const hasReceivedPage = assets.length > 0
    const isGraft = page.action === 'graft'

    if (hasReceivedPage && needsRefresh(assets, page.assets)) {
      reload()
    } else if (isGraft) {
      // Turbo's requests don't dig (a Superglue visit does, as JSON), so a
      // graft has no page to land in. A full load renders the whole page.
      reload()
    } else {
      store.dispatch(receiveResponse({ pageKey, response: page }))
      store.dispatch(saveAndProcessPage(pageKey, page))
      activatePage(pageKey)
    }
  }

  const saveEnvelope = (body: PageBody): boolean => {
    const savedPageKey = body.savedPageKey()

    if (savedPageKey && hasPage(savedPageKey)) {
      activatePage(savedPageKey)
      return true
    } else if (savedPageKey) {
      // Hotwire Native only: native replayed a navigateTo in another web
      // view (a modal), whose store doesn't have the page. Fetch it.
      refreshAfterLoad()
      return false
    } else {
      // A GET's envelope carries its response path; any other page is the
      // one Turbo shows, as a non-GET renders in place or redirects.
      const responsePath = body.responsePath()
      const pageKey = responsePath
        ? urlToPageKey(responsePath)
        : locationPageKey()

      saveServerPage(body.readPage(), pageKey)
      return true
    }
  }

  return {
    locationPageKey,
    hasPage,
    refreshAfterLoad,
    restorePage,
    saveServerPage,
    saveEnvelope,
  }
}
