// Type-level tests, checked by `tsc -p spec/types` (part of `lint:types`).
// Each `@ts-expect-error` must be an error, and every other line must
// compile.

import { unproxy, useFragment } from '../../lib'
import type { Fragment, FragmentRef } from '../../lib'

// Exact type equality: true only when X and Y are the same type.
type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y
  ? 1
  : 2
  ? true
  : false

type Author = { name: string }
type Post = {
  id: number
  title: string
  author: Fragment<`author_${number}`, Author, true>
}

declare const post: Fragment<`post_${number}`, Post, true>
declare const maybePost: Fragment<`post_${number}`, Post>
declare const posts: Array<Fragment<`post_${number}`, Post, true>>
declare const content: {
  post: Fragment<`post_${number}`, Post, true>
  heading: string
}
declare const ref: FragmentRef<Post, true>

// Unproxying a fragment gives its data, with nested fragments as refs.
const data = unproxy(post)
const title: string = data.title
const authorId: string = data.author.__id
// @ts-expect-error the fragment's own data has no __id
data.__id

// An optional fragment may be missing.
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

// Refs inside a container keep whether the fragment is always present.
declare const mixed: {
  present: Fragment<`post_${number}`, Post, true>
  optional: Fragment<`post_${number}`, Post>
  list: Array<Fragment<`post_${number}`, Post, true>>
}
const unproxiedMixed = unproxy(mixed)
const presentIsPresent: Equal<
  typeof unproxiedMixed.present,
  FragmentRef<Post, true>
> = true
const optionalIsOptional: Equal<
  typeof unproxiedMixed.optional,
  FragmentRef<Post, false>
> = true
const listItemIsPresent: Equal<
  (typeof unproxiedMixed.list)[number],
  FragmentRef<Post, true>
> = true
const nestedIsPresent: Equal<
  typeof data.author,
  FragmentRef<Author, true>
> = true

// So an always-present ref reads without an undefined check.
const listTitle: string = useFragment(unproxiedMixed.list[0]).title
// @ts-expect-error an optional ref may read undefined
useFragment(unproxiedMixed.optional).title

// A ref passes through unchanged.
const sameRef: FragmentRef<Post, true> = unproxy(ref)

export {
  title,
  authorId,
  maybeTitle,
  firstId,
  postId,
  heading,
  sameRef,
  presentIsPresent,
  optionalIsOptional,
  listItemIsPresent,
  nestedIsPresent,
  listTitle,
}
