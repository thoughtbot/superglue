import { Immer } from 'immer'
import { urlToPageKey } from '../utils'
import { updateContent } from '../actions'
import { Keypath, NavigateTo, NavigationAction, SuperglueStore } from '../types'

const immer = new Immer()
immer.setAutoFreeze(false)

/** How a navigator shows a page that `navigateTo` found in the store. */
export type ShowStoredPage = (args: {
  /** The path `navigateTo` was called with, hash included */
  path: Keypath
  pageKey: string
  action: Exclude<NavigationAction, 'none'>
}) => void

/**
 * The `navigateTo` both navigators share: it finds the page in the store and
 * applies `updateContent`, and the navigator's `showStoredPage` shows it.
 */
export function buildNavigateTo(
  store: SuperglueStore,
  { showStoredPage }: { showStoredPage: ShowStoredPage }
): NavigateTo {
  return (path, { action = 'push', updateContent: updater } = {}) => {
    const pageKey = urlToPageKey(path)
    const hasPage = Object.prototype.hasOwnProperty.call(
      store.getState().pages,
      pageKey
    )

    if (action === 'none') {
      return false
    } else if (hasPage) {
      if (updater) {
        const currentData = store.getState().pages[pageKey].data
        const updatedData = immer.produce(currentData, updater)
        store.dispatch(updateContent({ pageKey, data: updatedData }))
      }

      showStoredPage({ path, pageKey, action })
      return true
    } else {
      console.warn(
        `\`navigateTo\` was called , but could not find
        the pageKey in the store. This may happen when the wrong
        content_location was set in your non-get controller action.
        No navigation will take place`
      )
      return false
    }
  }
}
