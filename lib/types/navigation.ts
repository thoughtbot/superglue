import { JSONMappable } from './json'
import { NavigationAction, Keypath, ComponentIdentifier } from './page'
import { SuperglueState } from './store'
import { ApplicationVisit, ApplicationRemote } from './requests'

/**
 * Passed to every page component and also available as part of a NavigationContext:
 *
 * ```js
 * import { NavigationContext } from '@thoughtbot/superglue';
 *
 *
 * const { navigateTo } = useContext(NavigationContext)
 * ```
 *
 * Manually navigate using pages that exists in the store and restores scroll
 * position. `navigateTo` is what {@link Visit} in your `application_visit.js`
 * ultimately calls.
 *
 * If there is an existing page in your store `navigateTo` will restore the props,
 * render the correct component, and return `true`. Otherwise, it will return
 * `false`. This is useful if you want to restore an existing page before making a
 * call to `visit` or `remote`.
 *
 * With the Turbo navigator, `navigateTo` is a Turbo visit that renders the
 * stored page without a request, so history, Turbo's cache and Hotwire Native
 * see it like any other visit.
 *
 * On Hotwire Native, your path configuration decides where that visit
 * renders. When it opens in a modal, or leaves one, it renders in another
 * web view, which has a store of its own:
 *
 * - If that store doesn't have the page, the page is fetched from the
 *   server. The modal is blank until it loads, and anything that only exists
 *   in your store, like a page made with `copyTo`, doesn't carry over.
 * - If that store has an older copy of the page, the copy is shown. The
 *   page's `restoreStrategy` applies when going back to it.
 *
 * To keep `navigateTo` out of modals, route its proposals to the default
 * context in your app's navigator delegate. They carry a pre-loaded response
 * with a `data-saved-page-key` attribute:
 *
 * ```swift
 * func handle(proposal: VisitProposal, from navigator: Navigator) -> ProposalResult {
 *     let isNavigateTo = proposal.options.response?.responseHTML?
 *         .contains("data-saved-page-key") == true
 *
 *     if isNavigateTo && proposal.context == .modal {
 *         var properties = proposal.properties
 *         properties["context"] = "default"
 *         navigator.route(VisitProposal(url: proposal.url, options: proposal.options, properties: properties))
 *         return .reject
 *     } else {
 *         return .accept
 *     }
 * }
 * ```
 *
 * @param path
 * @param options.action when `none`, `navigateTo` will immediately return `false`
 * @returns `true` if the navigation was a success, `false` if the page was not found in the
 * store.
 */
export type NavigateTo = (
  path: Keypath,
  options?: {
    action?: NavigationAction
    updateContent?: (draft: JSONMappable) => void
  }
) => boolean

/**
 * Superglue comes with a Navigation component that provides a context with
 * access to {@link Visit}, {@link Remote} and other useful tooling.
 *
 * You can also use this to build your own `<Link>` component.
 *
 * @prop pageKey The pagekey that's being used to render the current page
 * component. Useful when used in combination with {@link Remote} to create
 * requests that target the current page.
 * @prop search The current pageKey (current url) query params as an object.
 * @interface
 */
export type CopyTo = (path: Keypath) => void

export type NavigationContextProps = {
  navigateTo: NavigateTo
  copyTo: CopyTo
  visit: ApplicationVisit
  remote: ApplicationRemote
  pageKey: SuperglueState['currentPageKey']
  search: SuperglueState['search']
}

/**
 * Props for the Superglue navigation outlet. Reads the current page from the
 * Superglue store and renders the matching component from `mapping`.
 * @interface
 */
export type NavigationOutletProps = {
  mapping: Record<ComponentIdentifier, React.ComponentType>
}
