// Type-level tests for useUpdateFragment, checked by `tsc -p spec/types`.

import { useUpdateFragment, unproxy } from '../../lib'
import type { Fragment } from '../../lib'

type Author = { name: string }
type Post = {
  title: string
  author: Fragment<`author_${number}`, Author>
}

declare const post: Fragment<`post_${number}`, Post>
declare const page: { post: Fragment<`post_${number}`, Post> }

const update = useUpdateFragment()

// Given the fragment from proxied content, the draft is its stored data.
update(post, (draft) => {
  draft.title = 'edited'
  const authorId: string = draft.author.__id
  // @ts-expect-error nested fragments are refs in the stored data
  draft.author.name
  return authorId
})

// Given a ref from unproxied content, the draft is the same stored data.
update(unproxy(page).post, (draft) => {
  draft.title = 'edited'
  // @ts-expect-error a typo in the fragment's data
  draft.titel = 'edited'
})
