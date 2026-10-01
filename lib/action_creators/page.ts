import { urlToPageKey, getIn, setIn, propsAtParam } from '../utils'
import {
  saveResponse,
  GRAFTING_ERROR,
  GRAFTING_SUCCESS,
  saveFragment,
  updateFragment,
} from '../actions'
import { remote } from './requests'
import {
  SaveAndProcessPageThunk,
  DefermentThunk,
  Defer,
  JSONMappable,
  PageResponse,
  Page,
  BeforeSave,
  BeforeSavePage,
  BeforeSaveTarget,
  AllFragments,
  Dispatch,
  FragmentReader,
  FragmentRefOrId,
  FragmentStore,
  GraftResponse,
  RootState,
  SaveResponse,
} from '../types'
import { handleStreamResponse } from './stream'
import { createProxy, unproxy } from '../utils/proxy'

function fetchDeferments(
  pageKey: string,
  defers: Defer[] = []
): DefermentThunk {
  pageKey = urlToPageKey(pageKey)
  return (dispatch) => {
    const fetches = defers
      .filter(({ type }) => type === 'auto')
      .map(function ({
        url,
        successAction = GRAFTING_SUCCESS,
        failAction = GRAFTING_ERROR,
      }) {
        // props_at will always be present in a graft response
        // That's why this is marked `as string`
        const keyPath = propsAtParam(url) as string

        return dispatch(remote(url, { pageKey }))
          .then(() => {
            dispatch({
              type: successAction,
              payload: {
                pageKey,
                keyPath,
              },
            })
          })
          .catch((err) => {
            dispatch({
              type: failAction,
              payload: {
                url,
                err,
                pageKey,
                keyPath,
              },
            })
          })
      })

    return Promise.all(fetches)
  }
}

/**
 * Looks up `path` on the stored page, following fragment refs along the way,
 * and returns the node normalized: a fragment becomes a `{ __id }` ref, and
 * anything else is the stored node as is.
 */
function getNormalizedIn(
  storedPage: Page,
  storeFragments: AllFragments,
  path: string
): JSONMappable | undefined {
  const pageProxy = createProxy(
    storedPage,
    { current: storeFragments },
    new Set(),
    new WeakMap()
  )
  const node = getIn(pageProxy, path) as JSONMappable | undefined

  if (isFragmentRef(node)) {
    return { __id: node.__id }
  }

  return unproxy(node) as JSONMappable | undefined
}

function addPlaceholdersToDeferredNodes<T extends PageResponse>(
  storedPage: Page,
  storeFragments: AllFragments,
  page: T
): T {
  const { defers = [] } = storedPage

  return defers.reduce((memo, { path }) => {
    return setIn(memo, path, getNormalizedIn(storedPage, storeFragments, path))
  }, page)
}

function graftNode<T extends JSONMappable>(
  target: T,
  receivedNode: JSONMappable,
  path: string
): T {
  if (!receivedNode) {
    console.warn(
      'There was no node returned in the response. Do you have the correct key path in your props_at?'
    )
    return target
  }

  if (!path) {
    return target
  }

  return setIn(target, path, receivedNode)
}

function isFragmentRef(node: unknown): node is { __id: string } {
  return (
    !!node &&
    typeof node === 'object' &&
    typeof (node as { __id?: unknown }).__id === 'string'
  )
}

/**
 * Replaces each fragment in the response with a `{ __id }` ref, moving its
 * data into `staged`. Inner fragments are visited first, so an outer
 * fragment's data holds refs to its inner fragments.
 */
function normalizeResponse<T extends SaveResponse | GraftResponse>(
  response: T,
  staged: Map<string, JSONMappable>
): T {
  let normalized = response

  response.fragments
    .slice()
    .reverse()
    .forEach(({ id, path }) => {
      const node = getIn(normalized, path) as JSONMappable | undefined

      if (node && !(typeof node === 'object' && '__id' in node)) {
        staged.set(id, node)
        normalized = setIn(normalized, path, { __id: id })
      }
    })

  return normalized
}

type PreparedSave = {
  /** The page to save, or undefined for a fragment graft without a stored page */
  nextPage: SaveResponse | Page | undefined
  staged: Map<string, JSONMappable>
  receivedIds: Set<string>
  /** Fragments edited in place by a graft into a fragment */
  graftedIds: Set<string>
  target?: BeforeSaveTarget
}

function prepareSave(
  pageKey: string,
  response: SaveResponse | GraftResponse,
  state: RootState
): PreparedSave {
  const staged = new Map<string, JSONMappable>()
  const graftedIds = new Set<string>()
  const storedPage = state.pages[pageKey]

  let normalized = response
  if (normalized.action === 'savePage' && storedPage) {
    normalized = addPlaceholdersToDeferredNodes(
      storedPage,
      state.fragments,
      normalized
    )
  }
  normalized = normalizeResponse(normalized, staged)
  const receivedIds = new Set(staged.keys())

  if (normalized.action !== 'graft') {
    return { nextPage: normalized, staged, receivedIds, graftedIds }
  }

  const { data: receivedNode, path, fragmentContext } = normalized

  if (typeof fragmentContext === 'string') {
    const currentFragment = staged.has(fragmentContext)
      ? staged.get(fragmentContext)
      : state.fragments[fragmentContext]

    if (!currentFragment) {
      throw new Error(
        `Superglue was looking for ${fragmentContext} in your fragments, but could not find it.`
      )
    }

    staged.set(fragmentContext, graftNode(currentFragment, receivedNode, path))
    if (!receivedIds.has(fragmentContext)) {
      graftedIds.add(fragmentContext)
    }

    return {
      nextPage: storedPage,
      staged,
      receivedIds,
      graftedIds,
      target: { kind: 'fragment', id: fragmentContext, path },
    }
  }

  if (!storedPage) {
    throw new Error(
      `Superglue was looking for ${pageKey} in your state, but could not find it in your mapping. Did you forget to pass in a valid pageKey to this.props.remote or this.props.visit?`
    )
  }

  return {
    nextPage: graftNode(storedPage, receivedNode, path),
    staged,
    receivedIds,
    graftedIds,
    target: { kind: 'page', path },
  }
}

const isDev = process.env.NODE_ENV !== 'production'

function idOf(refOrId: FragmentRefOrId): string {
  return typeof refOrId === 'string' ? refOrId : refOrId.__id
}

function createFragmentReader(storeFragments: AllFragments): FragmentReader {
  return {
    get: (refOrId: FragmentRefOrId) => storeFragments[idOf(refOrId)],
    has: (refOrId: FragmentRefOrId) => idOf(refOrId) in storeFragments,
  } as FragmentReader
}

function createFragmentStore(
  storeFragments: AllFragments,
  staged: Map<string, JSONMappable>
): { fragments: FragmentStore; close: () => void } {
  let closed = false

  const fragments = {
    get(refOrId: FragmentRefOrId) {
      const id = idOf(refOrId)
      return staged.has(id) ? staged.get(id) : storeFragments[id]
    },
    has(refOrId: FragmentRefOrId) {
      const id = idOf(refOrId)
      return staged.has(id) || id in storeFragments
    },
    set(refOrId: FragmentRefOrId, data: JSONMappable) {
      if (closed) {
        throw new Error(
          'Superglue: fragments.set was called after beforeSave returned. Set fragments inside beforeSave.'
        )
      }
      staged.set(idOf(refOrId), data)
    },
  } as FragmentStore

  return {
    fragments,
    close: () => {
      closed = true
    },
  }
}

/**
 * Collects every fragment id the page references, following refs inside
 * fragments, and the refs that point at no fragment.
 */
function collectReferences(
  page: JSONMappable | undefined,
  staged: Map<string, JSONMappable>,
  storeFragments: AllFragments
): { referenced: Set<string>; dangling: Set<string> } {
  const referenced = new Set<string>()
  const dangling = new Set<string>()

  const visit = (node: unknown) => {
    if (Array.isArray(node)) {
      node.forEach(visit)
      return
    }

    if (!node || typeof node !== 'object') {
      return
    }

    if (isFragmentRef(node)) {
      const id = node.__id
      if (referenced.has(id) || dangling.has(id)) {
        return
      }

      const data = staged.has(id) ? staged.get(id) : storeFragments[id]
      if (data === undefined) {
        dangling.add(id)
      } else {
        referenced.add(id)
        visit(data)
      }
      return
    }

    Object.values(node).forEach(visit)
  }

  visit(page)
  return { referenced, dangling }
}

function runBeforeSave(
  beforeSave: BeforeSave,
  prepared: PreparedSave,
  response: SaveResponse | GraftResponse,
  state: RootState,
  pageKey: string
): SaveResponse | Page | undefined {
  const { nextPage, staged, target } = prepared

  if (!nextPage) {
    if (isDev) {
      console.warn(
        `Superglue: beforeSave was skipped because there is no page at ${pageKey} for this fragment graft.`
      )
    }
    return nextPage
  }

  const prevPage = state.pages[pageKey]
  const draft = JSON.parse(JSON.stringify(nextPage))
  const { fragments, close } = createFragmentStore(state.fragments, staged)

  const result = beforeSave(prevPage as BeforeSavePage, draft, {
    action: response.action === 'graft' ? 'graft' : 'savePage',
    target,
    prevFragments: createFragmentReader(state.fragments),
    fragments,
  })
  close()

  if (!result) {
    throw new Error(
      'Superglue: beforeSave must return the page to save. Did you forget to return nextPage?'
    )
  }

  return result as SaveResponse | Page
}

function commitSave(
  dispatch: Dispatch,
  pageKey: string,
  prepared: PreparedSave,
  page: SaveResponse | Page | undefined,
  { savePage, onlyReferenced }: { savePage: boolean; onlyReferenced: boolean },
  storeFragments: AllFragments
) {
  const { staged, receivedIds, graftedIds } = prepared
  let referenced: Set<string> | undefined

  if (onlyReferenced) {
    const references = collectReferences(page, staged, storeFragments)
    referenced = references.referenced

    if (isDev) {
      references.dangling.forEach((id) => {
        console.warn(
          `Superglue: the saved page at ${pageKey} references fragment "${id}", which does not exist.`
        )
      })
    }
  }

  staged.forEach((data, fragmentId) => {
    const unreferencedReceived =
      referenced && receivedIds.has(fragmentId) && !referenced.has(fragmentId)

    if (unreferencedReceived) {
      if (isDev) {
        console.warn(
          `Superglue: fragment "${fragmentId}" was received but is not referenced by the page beforeSave returned, so it was not saved.`
        )
      }
      return
    }

    if (graftedIds.has(fragmentId)) {
      dispatch(updateFragment({ fragmentId, data }))
    } else {
      dispatch(saveFragment({ fragmentId, data, pageKey }))
    }
  })

  if (savePage && page) {
    dispatch(saveResponse({ pageKey, page }))
  }
}

/**
 * Save and process a rendered view from PropsTemplate. This is the primitive
 * function that `visit` and `remote` calls when it receives a page.
 *
 * If you render a page outside the normal request response cycle, e.g,
 * websocket, you can use this function to save the payload.
 *
 * Pass `beforeSave` to modify what gets saved. See {@link BeforeSave}.
 */
export function saveAndProcessPage(
  pageKey: string,
  page: PageResponse,
  { beforeSave }: { beforeSave?: BeforeSave } = {}
): SaveAndProcessPageThunk {
  return (dispatch, getState) => {
    pageKey = urlToPageKey(pageKey)

    if (page.action === 'handleStreamResponse') {
      // Stream responses normalize their own fragments. We resolve the
      // promise here because fragment responses have deferment disabled.
      dispatch(handleStreamResponse(page))
      return Promise.resolve()
    }

    const state = getState()
    const prepared = prepareSave(pageKey, page, state)
    const isFragmentGraft = prepared.target?.kind === 'fragment'

    const pageToSave = beforeSave
      ? runBeforeSave(beforeSave, prepared, page, state, pageKey)
      : prepared.nextPage

    commitSave(
      dispatch,
      pageKey,
      prepared,
      pageToSave,
      {
        savePage: !isFragmentGraft || !!beforeSave,
        onlyReferenced: !!beforeSave,
      },
      state.fragments
    )

    const hasFetch = typeof fetch != 'undefined'
    if (hasFetch) {
      return dispatch(fetchDeferments(pageKey, page.defers)).then(() =>
        Promise.resolve()
      )
    } else {
      return Promise.resolve()
    }
  }
}
