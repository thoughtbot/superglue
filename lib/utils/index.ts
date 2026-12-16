export * from './helpers'
export * from './immutability'
export * from './request'
export * from './ujs'
export * from './url'
export * from './window'

import { AllFragments, FragmentPath, JSONMappable } from '../types'
import { getIn, setIn } from './immutability'

/** True when `node` is a `{ __id }` fragment ref */
export function isFragmentRef(node: unknown): node is { __id: string } {
  return (
    !!node &&
    typeof node === 'object' &&
    typeof (node as { __id?: unknown }).__id === 'string'
  )
}

/**
 * Replaces each fragment in a response with a `{ __id }` ref, and returns
 * the normalized response with each fragment's data in `fragments`, keyed by
 * id. Inner fragments come later in the index, so reversing visits them
 * first, and an outer fragment's data then holds refs to its inner fragments.
 * A node that's missing, or already a ref, is skipped.
 */
export function normalizeResponse<T extends { fragments: FragmentPath[] }>(
  response: T
): { normalized: T; fragments: AllFragments } {
  const fragments: AllFragments = {}
  let normalized = response

  response.fragments
    .slice()
    .reverse()
    .forEach(({ id, path }) => {
      const node = getIn(normalized as unknown as JSONMappable, path) as
        | JSONMappable
        | undefined
      const nodeIsAlreadyARef = isFragmentRef(node)

      if (node && !nodeIsAlreadyARef) {
        fragments[id] = node
        normalized = setIn(normalized, path, { __id: id })
      }
    })

  return { normalized, fragments }
}
