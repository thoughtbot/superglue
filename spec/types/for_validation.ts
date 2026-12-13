// Type-level tests for ForValidation, checked by `tsc -p spec/types`.

import type { ForValidation, Fragment } from '../../lib'

// Structural type equality: X and Y are assignable to each other.
type Same<X, Y> = [X] extends [Y] ? ([Y] extends [X] ? true : false) : false

type Post = { id: number; title: string }

// An array fragment loses its __id, the part typia can't validate.
type ListFragment = Fragment<'postsList', Post[]>
const arrayFragmentIsAnArray: Same<
  ForValidation<ListFragment>,
  { id: number; title: string }[]
> = true

// An object fragment keeps its __id, so typia still checks the id.
type PostFragment = Fragment<`post${number}`, Post>
const objectFragmentKeepsId: Same<
  ForValidation<PostFragment>['__id'],
  `post${number}`
> = true

// A fragment that may be missing still may be missing.
type MaybePost = Fragment<`post${number}`, Post> | undefined
const optionalStaysOptional: Same<
  undefined extends ForValidation<MaybePost> ? true : false,
  true
> = true

// Fragments nested in arrays and objects are handled the same way.
type Page = {
  postsControl: Fragment<
    'postsControl',
    { postsList: Fragment<'postsList', Fragment<`post${number}`, Post>[]> }
  >
}
type ValidatedList = ForValidation<Page>['postsControl']['postsList']
const nestedListIsAnArray: Same<
  ValidatedList,
  { id: number; title: string; __id: `post${number}` }[]
> = true

export {
  arrayFragmentIsAnArray,
  objectFragmentKeepsId,
  optionalStaysOptional,
  nestedListIsAnArray,
}
