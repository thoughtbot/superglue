// Type-level tests for ForValidation, checked by `tsc -p spec/types`.

import type { ForValidation, Fragment } from '../../lib'

// Exact type equality: true only when X and Y are the same type.
type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y
  ? 1
  : 2
  ? true
  : false

type Post = { id: number; title: string }

// An array fragment loses its __id, the part typia can't validate.
type ListFragment = Fragment<'postsList', Post[], true>
const arrayFragmentIsAnArray: Equal<
  ForValidation<ListFragment>,
  { id: number; title: string }[]
> = true

// An object fragment keeps its __id, so typia still checks the id.
type PostFragment = Fragment<`post${number}`, Post, true>
const objectFragmentKeepsId: Equal<
  ForValidation<PostFragment>['__id'],
  `post${number}`
> = true

// A fragment that may be missing still may be missing.
type MaybePost = Fragment<`post${number}`, Post>
const optionalStaysOptional: Equal<
  undefined extends ForValidation<MaybePost> ? true : false,
  true
> = true

// Fragments nested in arrays and objects are handled the same way.
type Page = {
  postsControl: Fragment<
    'postsControl',
    {
      postsList: Fragment<
        'postsList',
        Fragment<`post${number}`, Post, true>[],
        true
      >
    },
    true
  >
}
type ValidatedList = ForValidation<Page>['postsControl']['postsList']
const nestedListIsAnArray: Equal<
  ValidatedList,
  { id: number; title: string; __id: `post${number}` }[]
> = true

export {
  arrayFragmentIsAnArray,
  objectFragmentKeepsId,
  optionalStaysOptional,
  nestedListIsAnArray,
}
