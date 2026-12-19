import React, { RefObject } from 'react'
import { History, createBrowserHistory, createMemoryHistory } from 'history'
import { Provider as ReduxProvider } from 'react-redux'
import { urlToPageKey } from '../../utils'
import { saveAndProcessPage } from '../../action_creators'
import { webVisit, webRemote } from '../../action_creators/web'
import {
  historyChange,
  setCSRFToken,
  receiveResponse,
  flash,
  clearFlash,
} from '../../actions'
import { createStore, StoreResult } from '../../store'
import { CableContext, StreamActions } from '../../hooks/useStreamSource'
import { NavigationOutlet } from '../../components/Navigation'
import { NavigationProvider } from './NavigationProvider'
import { ujsHandlers } from './ujs'
import { NavigateTo } from '../../types'
import {
  HistoryState,
  CreateAppArgs,
  CreateAppResult,
  ProviderProps,
} from './types'

const hasWindow = typeof window !== 'undefined'

const createHistory = (): History => {
  if (hasWindow) {
    // This is used for client side rendering
    return createBrowserHistory({})
  } else {
    // This is used for server side rendering
    return createMemoryHistory({})
  }
}

function argsForHistory(path: string): [string, HistoryState] {
  const pageKey = urlToPageKey(path)

  return [
    path,
    {
      superglue: true,
      pageKey,
      posX: 0,
      posY: 0,
    },
  ]
}

/**
 * Bootstrap a Superglue application. Performs all of the per-request setup
 * (resetting the store, building visit/remote, installing history, seeding
 * the initial page) and returns a `{ Provider, Outlet }` pair the caller can
 * arrange in their own React tree.
 *
 * ```jsx
 * const { Provider, Outlet, ujs } = createApp({
 *   initialPage: window.SUPERGLUE_INITIAL_PAGE_STATE,
 *   baseUrl: location.origin,
 *   path: location.pathname + location.search + location.hash,
 *   mapping: pageIdentifierToPageComponent,
 *   buildVisitAndRemote,
 * })
 *
 * createRoot(el).render(
 *   <div onClick={ujs.onClick} onSubmit={ujs.onSubmit}>
 *     <Provider>
 *       <AppLayout>
 *         <Outlet />
 *       </AppLayout>
 *     </Provider>
 *   </div>
 * )
 * ```
 */
export function createApp({
  initialPage,
  baseUrl,
  path,
  mapping,
  buildVisitAndRemote,
  history,
  cable,
  devTools,
  _storeResult,
}: CreateAppArgs & { _storeResult?: StoreResult }): CreateAppResult {
  const { store, extra } = _storeResult || createStore(devTools)
  extra.config.baseUrl = baseUrl

  const navigatorRef: RefObject<{ navigateTo: NavigateTo } | null> = {
    current: null,
  }

  const navigateTo: NavigateTo = (pageKey, options) => {
    if (!navigatorRef.current) {
      console.warn(
        '[superglue] navigateTo called before <Provider /> mounted; no-op'
      )
      return false
    }
    return navigatorRef.current.navigateTo(pageKey, options)
  }

  const { visit, remote } = buildVisitAndRemote({
    navigateTo,
    visit: (path, options) => webVisit(store, path, options),
    remote: (path, options) => webRemote(store, path, options),
    setFlash: (flashState) => store.dispatch(flash({ flash: flashState })),
    clearFlash: (key) => store.dispatch(clearFlash({ key })),
  })

  const resolvedHistory = history || createHistory()
  resolvedHistory.replace(...argsForHistory(path))

  const initialPageKey = urlToPageKey(path)
  const { csrfToken } = initialPage
  store.dispatch(historyChange({ pageKey: initialPageKey }))
  store.dispatch(
    receiveResponse({ pageKey: initialPageKey, response: initialPage })
  )
  store.dispatch(saveAndProcessPage(initialPageKey, initialPage))
  store.dispatch(setCSRFToken({ csrfToken }))

  const ujs = ujsHandlers({
    visit,
    remote,
    ujsAttributePrefix: 'data-sg',
    store,
  })

  const streamActions = new StreamActions({ store })

  function Provider({ children }: ProviderProps) {
    return (
      <ReduxProvider store={store}>
        <CableContext.Provider value={{ streamActions, cable: cable ?? null }}>
          <NavigationProvider
            ref={navigatorRef}
            visit={visit}
            remote={remote}
            history={resolvedHistory}
          >
            {children}
          </NavigationProvider>
        </CableContext.Provider>
      </ReduxProvider>
    )
  }

  function Outlet() {
    return <NavigationOutlet mapping={mapping} />
  }

  return { Provider, Outlet, ujs }
}
