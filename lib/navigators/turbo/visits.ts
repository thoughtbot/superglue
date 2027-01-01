import { urlToPageKey } from '../../utils'
import { isValidContent } from '../../utils/request'
import { webVisit } from '../../action_creators/web'
import {
  ErrorResult,
  ExtraArgument,
  SuperglueStore,
  VisitProps,
  VisitResult,
} from '../../types'
import { ShowStoredPage } from '../navigateTo'
import {
  REMOTE_ATTRIBUTE,
  VISIT_ATTRIBUTE,
  buildSyntheticEnvelope,
} from './envelope'
import { TurboLike, TurboVisitAction } from './types'

/**
 * Superglue visits through Turbo: a visit fetches the page as JSON and
 * hands it to Turbo with navigateTo (showStoredPage), or hands Turbo an
 * answer that isn't JSON as it is. Turbo's own visits and form submissions
 * cancel the Superglue visit in flight, and Superglue links aren't
 * prefetched.
 */
export function buildVisits({
  store,
  extra,
  Turbo,
  baseUrl,
  rootElementId,
}: {
  store: SuperglueStore
  extra: ExtraArgument
  Turbo: TurboLike
  baseUrl: string
  rootElementId: string
}) {
  const cancelSuperglueVisit = () => {
    extra.lastVisitController.abort(
      'Turbo started a visit or a form submission.'
    )
  }

  const onBeforePrefetch = (event: Event) => {
    const link = event.target as Element

    // Neither is a Turbo visit: a prefetched page would go unused.
    const isSuperglueLink =
      link.hasAttribute(REMOTE_ATTRIBUTE) || link.hasAttribute(VISIT_ATTRIBUTE)

    if (isSuperglueLink) {
      event.preventDefault()
    }
  }

  const showStoredPage: ShowStoredPage = ({ pageKey, action }) => {
    const turboAction: TurboVisitAction =
      action === 'push' ? 'advance' : 'replace'
    const responseHTML = buildSyntheticEnvelope({
      head: document.head,
      rootElementId,
      pageKey,
    })

    Turbo.visit(pageKey, {
      action: turboAction,
      response: { statusCode: 200, redirected: false, responseHTML },
    })
  }

  const handToTurbo = (response: Response) => {
    // The page's own URL, not the JSON request's (format=json).
    const pageUrl = new URL(urlToPageKey(response.url), baseUrl).toString()

    void response.text().then((responseHTML) => {
      Turbo.visit(pageUrl, {
        action: 'advance',
        response: {
          statusCode: response.status,
          redirected: response.redirected,
          responseHTML,
        },
      })
    })
  }

  const superglueVisit = (
    visitPath: string,
    options?: VisitProps
  ): Promise<VisitResult | ErrorResult> => {
    const adapter = Turbo.session?.adapter
    Turbo.session?.navigator?.stop?.()
    adapter?.showVisitProgressBarAfterDelay?.()

    return webVisit(store, visitPath, options)
      .finally(() => adapter?.hideVisitProgressBar?.())
      .then((result) => {
        const isHTMLAnswer = result.hasError && !isValidContent(result.response)

        if (isHTMLAnswer) {
          handToTurbo(result.response)
          // Turbo renders it; the visit ends here.
          return new Promise<VisitResult | ErrorResult>(() => undefined)
        } else {
          return result
        }
      })
  }

  return {
    superglueVisit,
    showStoredPage,
    cancelSuperglueVisit,
    onBeforePrefetch,
  }
}
