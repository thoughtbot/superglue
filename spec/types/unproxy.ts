// Type-level tests, checked by `tsc -p spec/types` (part of `lint:types`).
// Each `@ts-expect-error` must be an error, and every other line must
// compile.

import { unproxy, useFragment, toFragmentRef } from '../../lib'
import type { Fragment, FragmentRef } from '../../lib'

// Structural type equality: X and Y are assignable to each other.
type Same<X, Y> = [X] extends [Y] ? ([Y] extends [X] ? true : false) : false

type Author = { name: string }
type Post = {
  id: number
  title: string
  author: Fragment<`author_${number}`, Author>
}

declare const post: Fragment<`post_${number}`, Post>
declare const maybePost: Fragment<`post_${number}`, Post> | undefined
declare const posts: Array<Fragment<`post_${number}`, Post>>
declare const content: {
  post: Fragment<`post_${number}`, Post>
  heading: string
}
declare const ref: FragmentRef<Post>

// Unproxying a fragment gives its data, with nested fragments as refs.
const data = unproxy(post)
const title: string = data.title
const authorId: string = data.author.__id
// @ts-expect-error the fragment's own data has no __id
data.__id

// A fragment that may be missing may be missing.
const maybeData = unproxy(maybePost)
const maybeTitle: string | undefined = maybeData?.title
// @ts-expect-error it may be undefined
maybeData.title

// Unproxying a container keeps the fragments inside it as refs.
const postRefs = unproxy(posts)
const firstId: string = postRefs[0].__id
// @ts-expect-error items are refs, not data
postRefs[0].title

const page = unproxy(content)
const postId: string = page.post.__id
const heading: string = page.heading

// Refs inside a container keep whether the fragment may be missing.
declare const mixed: {
  present: Fragment<`post_${number}`, Post>
  optional: Fragment<`post_${number}`, Post> | undefined
  list: Array<Fragment<`post_${number}`, Post>>
}
const unproxiedMixed = unproxy(mixed)
const presentIsARef: Same<
  typeof unproxiedMixed.present,
  FragmentRef<Post>
> = true
const optionalMayBeMissing: Same<
  typeof unproxiedMixed.optional,
  FragmentRef<Post> | undefined
> = true
const listItemIsARef: Same<
  (typeof unproxiedMixed.list)[number],
  FragmentRef<Post>
> = true
const nestedIsARef: Same<typeof data.author, FragmentRef<Author>> = true

// So a ref reads without an undefined check, and a ref that may be missing
// reads as maybe undefined.
const listTitle: string = useFragment(unproxiedMixed.list[0]).title
// @ts-expect-error a ref that may be missing may read undefined
useFragment(unproxiedMixed.optional).title

// A ref passes through unchanged.
const sameRef: FragmentRef<Post> = unproxy(ref)

// A ref is just its id, so a hand-built one is a ref.
const handBuilt: FragmentRef<Post> = { __id: 'post_3' }

// toFragmentRef types a ref by id; add `| undefined` when it may be missing.
const byId: string = useFragment(toFragmentRef<Post>('post_3')).title
const maybeById: string | undefined = useFragment(
  toFragmentRef<Post | undefined>('post_3')
)?.title

export {
  title,
  authorId,
  maybeTitle,
  firstId,
  postId,
  heading,
  sameRef,
  presentIsARef,
  optionalMayBeMissing,
  listItemIsARef,
  nestedIsARef,
  listTitle,
  handBuilt,
  byId,
  maybeById,
}
