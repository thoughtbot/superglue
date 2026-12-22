import React, {
  useEffect,
  useLayoutEffect,
  forwardRef,
  useImperativeHandle,
  ForwardedRef,
} from 'react'
import { urlToPageKey } from '../../utils'
import { removePage, setActivePage, copyPage } from '../../actions'
import { NavigationContext } from '../../components/Navigation'
import { buildNavigateTo, ShowStoredPage } from '../navigateTo'
import { RootState, NavigateTo, CopyTo, SuperglueState } from '../../types'
import { HistoryState, NavigationProviderProps } from './types'
import { Update } from 'history'
import { useDispatch, useSelector, useStore } from 'react-redux'

const hasWindow = typeof window !== 'undefined'

const setWindowScroll = (posX: number, posY: number): void => {
  hasWindow && window.scrollTo(posX, posY)
}

const NavigationProvider = forwardRef(function NavigationProvider(
  { history, visit, remote, children }: NavigationProviderProps,
  ref: ForwardedRef<{ navigateTo: NavigateTo | null }>
) {
  const dispatch = useDispatch()
  const superglue = useSelector<RootState, SuperglueState>(
    (state) => state.superglue
  )
  const currentPageKey = useSelector<RootState, string>(
    (state) => state.superglue.currentPageKey
  )
  const store = useStore<RootState>()

  useEffect(() => {
    return history.listen(onHistoryChange)
  }, [])

  useLayoutEffect(() => {
    const state = history.location.state as HistoryState
    if (state && 'superglue' in state) {
      const { posX, posY } = state
      setWindowScroll(posX, posY)
    }
  }, [currentPageKey])

  useImperativeHandle(
    ref,
    () => {
      return {
        navigateTo,
      }
    },
    []
  )

  const onHistoryChange = ({ location, action }: Update): void => {
    const state = location.state as HistoryState

    if (action !== 'POP') {
      return
    }

    const pages = store.getState().pages

    if (!state && location.hash !== '') {
      const nextPageKey = urlToPageKey(location.pathname + location.search)
      const containsKey = !!pages[nextPageKey]
      if (containsKey) {
        history.replace(
          {
            pathname: location.pathname,
            search: location.search,
            hash: location.hash,
          },
          {
            superglue: true,
            posY: window.pageYOffset,
            posX: window.pageXOffset,
          }
        )
      }
    }

    if (state && 'superglue' in state) {
      const pageKey = urlToPageKey(location.pathname + location.search)
      const prevPageKey = store.getState().superglue.currentPageKey
      const containsKey = !!pages[pageKey]

      if (containsKey) {
        const { restoreStrategy } = pages[pageKey]

        switch (restoreStrategy) {
          case 'fromCacheOnly':
            dispatch(setActivePage({ pageKey }))
            break
          case 'fromCacheAndRevisitInBackground':
            dispatch(setActivePage({ pageKey }))
            visit(pageKey, { revisit: true })
            break
          case 'revisitOnly':
          default:
            visit(pageKey, { revisit: true }).then(() => {
              const noNav =
                prevPageKey === store.getState().superglue.currentPageKey
              if (noNav) {
                // When "POP'ed", revisiting (using revisit: true) a page can result in
                // a redirect, or a render of the same page.
                //
                // When its a redirect, calculateNavAction  will correctly set the
                // navigationAction to `replace` this is the noop scenario.
                //
                // When its the same page, navigationAction is set to `none` and
                // no navigation took place. In that case, we have to set the
                // activePage otherwise the user is stuck on the original page.
                dispatch(setActivePage({ pageKey }))
              }
            })
        }
      } else {
        visit(pageKey, { revisit: true }).then(() => {
          const noNav =
            prevPageKey === store.getState().superglue.currentPageKey
          if (noNav) {
            dispatch(setActivePage({ pageKey }))
          }
        })
      }
    }
  }

  const copyTo: CopyTo = (path) => {
    const nextPageKey = urlToPageKey(path)

    if (nextPageKey === currentPageKey) {
      return
    }

    store.dispatch(copyPage({ from: currentPageKey, to: path }))
  }

  const showStoredPage: ShowStoredPage = ({ path, pageKey, action }) => {
    const location = history.location
    const state = location.state as HistoryState
    const prevPageKey = store.getState().superglue.currentPageKey
    const historyArgs = [
      path,
      {
        superglue: true,
        posY: 0,
        posX: 0,
      },
    ] as const

    if (action === 'push') {
      if (hasWindow) {
        history.replace(
          {
            pathname: location.pathname,
            search: location.search,
            hash: location.hash,
          },
          {
            ...state,
            posY: window.scrollY,
            posX: window.scrollX,
          }
        )
      }

      history.push(...historyArgs)
      dispatch(setActivePage({ pageKey }))
    }

    if (action === 'replace') {
      history.replace(...historyArgs)

      if (prevPageKey !== pageKey) {
        dispatch(setActivePage({ pageKey }))
        dispatch(removePage({ pageKey: prevPageKey }))
      }
    }
  }

  const navigateTo = buildNavigateTo(store, { showStoredPage })

  const { search } = superglue

  return (
    <NavigationContext.Provider
      value={{
        pageKey: currentPageKey,
        search,
        navigateTo,
        copyTo,
        visit,
        remote,
      }}
    >
      {children}
    </NavigationContext.Provider>
  )
})

export { NavigationProvider }
