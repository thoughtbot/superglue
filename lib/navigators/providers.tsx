import React, { ReactNode } from 'react'
import { Provider as ReduxProvider, useSelector, useStore } from 'react-redux'
import { urlToPageKey } from '../utils'
import { copyPage } from '../actions'
import { NavigationContext } from '../components/Navigation'
import { CableContext, StreamActions } from '../hooks/useStreamSource'
import {
  ApplicationRemote,
  ApplicationVisit,
  Consumer,
  CopyTo,
  NavigateTo,
  RootState,
  SuperglueStore,
} from '../types'

/** The store and the cable, which every navigator's `Provider` gives. */
export function SuperglueProviders({
  store,
  streamActions,
  cable,
  children,
}: {
  store: SuperglueStore
  streamActions: StreamActions
  cable?: Consumer
  children?: ReactNode
}) {
  return (
    <ReduxProvider store={store}>
      <CableContext.Provider value={{ streamActions, cable: cable ?? null }}>
        {children}
      </CableContext.Provider>
    </ReduxProvider>
  )
}

/**
 * The `NavigationContext` both navigators give: the current page from the
 * store, `copyTo`, and the navigator's own `navigateTo`, `visit` and
 * `remote`.
 */
export function NavigationContextProvider({
  navigateTo,
  visit,
  remote,
  children,
}: {
  navigateTo: NavigateTo
  visit: ApplicationVisit
  remote: ApplicationRemote
  children?: ReactNode
}) {
  const store = useStore<RootState>()
  const pageKey = useSelector<RootState, string>(
    (state) => state.superglue.currentPageKey
  )
  const search = useSelector<RootState, RootState['superglue']['search']>(
    (state) => state.superglue.search
  )

  const copyTo: CopyTo = (path) => {
    const isSamePage = urlToPageKey(path) === pageKey

    if (!isSamePage) {
      store.dispatch(copyPage({ from: pageKey, to: path }))
    }
  }

  return (
    <NavigationContext.Provider
      value={{ pageKey, search, navigateTo, copyTo, visit, remote }}
    >
      {children}
    </NavigationContext.Provider>
  )
}
