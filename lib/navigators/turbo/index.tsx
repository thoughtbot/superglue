import React, { ReactNode } from 'react'
import { createStore, StoreResult } from '../../store'
import { urlToPageKey } from '../../utils'
import { webRemote } from '../../action_creators/web'
import { historyChange, flash, clearFlash } from '../../actions'
import { NavigationOutlet } from '../../components/Navigation'
import { StreamActions } from '../../hooks/useStreamSource'
import { RemoteProps } from '../../types'
import { buildNavigateTo } from '../navigateTo'
import { ujsHandlers } from '../ujs'
import { NavigationContextProvider, SuperglueProviders } from '../providers'
import { PageBody } from './envelope'
import { buildPages } from './pages'
import { buildRenderer, Renderer } from './render'
import { buildVisits } from './visits'
import {
  CreateAppArgs,
  CreateAppResult,
  TurboLike,
  TurboUJSHandlers,
} from './types'

export * from './types'
export {
  ENVELOPE_SCRIPT_ID,
  REMOTE_ATTRIBUTE,
  VISIT_ATTRIBUTE,
} from './envelope'

/**
 * A minimal implementation of Turbo used only for SSR.
 */
const serverTurbo: TurboLike = {
  visit() {
    throw new Error('Turbo cannot visit without a window')
  },
  cache: {
    exemptPageFromPreview() {},
    exemptPageFromCache() {},
  },
}

function resolveTurbo(givenTurbo?: TurboLike): TurboLike {
  const hasWindow = typeof window !== 'undefined'
  const windowTurbo = hasWindow
    ? (window as { Turbo?: TurboLike }).Turbo
    : undefined

  if (givenTurbo) {
    return givenTurbo
  } else if (windowTurbo) {
    return windowTurbo
  } else if (hasWindow) {
    throw new Error('Import @hotwired/turbo before createApp')
  } else {
    return serverTurbo
  }
}

export function createApp({
  baseUrl,
  mapping,
  cable,
  devTools,
  Turbo: givenTurbo,
  rootElementId = 'app',
  buildVisitAndRemote,
  initialPage,
  path,
  _storeResult,
}: CreateAppArgs & { _storeResult?: StoreResult }): CreateAppResult {
  const { store, extra } = _storeResult || createStore(devTools)
  const Turbo = resolveTurbo(givenTurbo)
  extra.config.baseUrl = baseUrl

  // Built by start, with the app's tree; until then nothing renders.
  let renderer: Renderer | null = null

  const pages = buildPages({ store, Turbo })
  const { locationPageKey, saveServerPage, saveEnvelope } = pages

  const {
    superglueVisit,
    showStoredPage,
    cancelSuperglueVisit,
    onBeforePrefetch,
  } = buildVisits({ store, extra, Turbo, baseUrl, rootElementId })

  const boundRemote = (remotePath: string, options?: RemoteProps) =>
    webRemote(store, remotePath, options)

  const navigateTo = buildNavigateTo(store, { showStoredPage })

  const { visit, remote } = buildVisitAndRemote({
    navigateTo,
    visit: superglueVisit,
    remote: boundRemote,
    setFlash: (flashState) => store.dispatch(flash({ flash: flashState })),
    clearFlash: (key) => store.dispatch(clearFlash({ key })),
  })

  /**
   * The `data-sg-remote` and `data-sg-visit` handlers from the standalone
   * navigator. They run at the React root, before Turbo's own listeners on
   * the window, and Turbo skips a click or submit whose default they
   * prevented. Every other link and form is Turbo's.
   */
  const ujs: TurboUJSHandlers = ujsHandlers({ visit, remote, store, baseUrl })

  const streamActions = new StreamActions({ store })

  function Provider({ children }: { children?: ReactNode }) {
    return (
      <SuperglueProviders
        store={store}
        streamActions={streamActions}
        cable={cable}
      >
        <NavigationContextProvider
          navigateTo={navigateTo}
          visit={visit}
          remote={remote}
        >
          {children}
        </NavigationContextProvider>
      </SuperglueProviders>
    )
  }

  function Outlet() {
    return <NavigationOutlet mapping={mapping} />
  }

  // Server rendering: the page comes with the request, not in an envelope.
  if (initialPage && path === undefined) {
    throw new Error('Pass path with initialPage')
  } else if (initialPage && path !== undefined) {
    const initialPageKey = urlToPageKey(path)

    store.dispatch(historyChange({ pageKey: initialPageKey }))
    saveServerPage(initialPage, initialPageKey)
  }

  const start = (render: () => ReactNode) => {
    const bootBody = new PageBody(document.body)
    renderer = buildRenderer({ rootElementId, renderApp: render, pages })

    document.addEventListener('turbo:before-render', renderer.onBeforeRender)
    document.addEventListener('turbo:before-prefetch', onBeforePrefetch)
    document.addEventListener('turbo:visit', cancelSuperglueVisit)
    document.addEventListener('turbo:submit-start', cancelSuperglueVisit)

    if (bootBody.hasEnvelope()) {
      store.dispatch(historyChange({ pageKey: locationPageKey() }))
      if (saveEnvelope(bootBody)) {
        renderer.mount(bootBody)
      }
    }
  }

  const stop = () => {
    document.removeEventListener('turbo:before-prefetch', onBeforePrefetch)
    document.removeEventListener('turbo:visit', cancelSuperglueVisit)
    document.removeEventListener('turbo:submit-start', cancelSuperglueVisit)

    if (renderer) {
      document.removeEventListener(
        'turbo:before-render',
        renderer.onBeforeRender
      )
      renderer.unmount()
      renderer = null
    }
  }

  return { Provider, Outlet, ujs, start, stop }
}
