import { configureStore } from '@reduxjs/toolkit'
import { beforeFetch, beforeVisit, beforeRemote, visitEnd } from './actions'
import { rootReducer } from './reducers'
import { createPageEvictionMiddleware } from './middleware'
import { SuperglueStore, ExtraArgument } from './types'

export interface StoreResult {
  store: SuperglueStore
  extra: ExtraArgument
}

export function createStore(devTools: boolean = false): StoreResult {
  const extra: ExtraArgument = {
    config: {
      baseUrl: '',
      maxPages: 20,
    },
    lastVisitController: {
      abort: () => {
        // noop
      },
    },
  }

  const store = configureStore({
    devTools,
    reducer: rootReducer,
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({
        thunk: { extraArgument: extra },
        serializableCheck: {
          ignoredActions: [
            beforeFetch.type,
            beforeVisit.type,
            beforeRemote.type,
            visitEnd.type,
          ],
        },
      }).concat(createPageEvictionMiddleware(extra)),
  })

  return { store, extra }
}
