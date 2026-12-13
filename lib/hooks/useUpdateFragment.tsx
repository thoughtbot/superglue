import { useDispatch, useSelector } from 'react-redux'
import { Immer } from 'immer'
import { updateFragment } from '../actions'
import { RootState, FragmentData, FragmentDataOf } from '../types'
import { Unproxy } from '../types'

const immer = new Immer()
immer.setAutoFreeze(false)

/**
 * Utility type to extract the data type from a Fragment wrapper
 * @public
 */
export type Unpack<T> = T extends { __id: string } ? FragmentData<T> : never

type chainableUpdate = {
  reset: () => void
}

/**
 * Hook for mutating fragments using Immer drafts.
 *
 * @example
 * ```tsx
 * const update = useUpdateFragment()
 *
 * // Update via fragment reference
 * update(userRef, draft => {
 *   draft.name = "Updated Name"
 *   draft.email = "new@email.com"
 * })
 *
 * // Update via fragment ID directly
 * update('user_123', draft => {
 *   draft.profile.bio = "Updated bio"
 * })
 * ```
 *
 */
export function useUpdateFragment() {
  const dispatch = useDispatch()
  const fragments = useSelector((state: RootState) => state.fragments)

  /**
   * Updates a fragment, given a {@link FragmentRef} from unproxied content or
   * a {@link Fragment} from proxied content.
   *
   * @param fragmentOrRef - The fragment, or a ref to it
   * @param updater - Immer draft function for mutating fragment data
   */
  function setter<F extends { __id: string }>(
    fragmentOrRef: F,
    updater: (draft: Unproxy<FragmentDataOf<F>>) => void
  ): chainableUpdate {
    const fragmentId = fragmentOrRef.__id

    const currentFragment = fragments[fragmentId]

    if (currentFragment === undefined) {
      throw new Error(`Fragment with id "${fragmentId}" not found`)
    }

    const updatedFragment = immer.produce(currentFragment, updater)

    dispatch(
      updateFragment({
        fragmentId: fragmentId,
        data: updatedFragment,
      })
    )

    function reset(): void {
      dispatch(
        updateFragment({
          fragmentId: fragmentId,
          data: currentFragment,
        })
      )
    }

    return {
      reset,
    }
  }

  return setter
}
