// Type-level tests for beforeSave, checked by `tsc -p spec/types`.
// Each `@ts-expect-error` must be an error, and every other line must
// compile.

import { remote } from '../../lib/action_creators'
import type { BeforeSave, Fragment, FragmentRef } from '../../lib'

// Marks values as used; the assignments above it are the assertions.
declare function use(...values: unknown[]): void

// Structural type equality: X and Y are assignable to each other.
type Same<X, Y> = [X] extends [Y] ? ([Y] extends [X] ? true : false) : false

type User = {
  id: number
  name: string
  posts: Fragment<`post${number}`, Post>[]
}
type Post = {
  id: number
  title: string
  author: Fragment<`user${number}`, User>
}
type PostsControl = {
  postsList: Fragment<'postsList', Fragment<`post${number}`, Post>[]>
  sort: string
}
type PostsPage = {
  postsControl: Fragment<'postsControl', PostsControl>
  sidebar: Fragment<'sidebar', { links: string[] }> | undefined
  title: string
}

// The ids and shapes of every fragment come from the page type.
const appendPosts: BeforeSave<PostsPage> = (prevPage, nextPage) => {
  nextPage.fragments.postsList = [
    ...(prevPage?.fragments.postsList ?? []),
    ...(nextPage.fragments.postsList ?? []),
  ]

  // The page holds refs, so reaching through a fragment is an error.
  const controlRef: FragmentRef<PostsControl> = nextPage.data.postsControl
  // @ts-expect-error postsControl is a ref, not the fragment's data
  nextPage.data.postsControl.postsList

  // Fragment data holds refs to the fragments nested in it.
  const control = nextPage.fragments.postsControl
  const listRef: FragmentRef<unknown> | undefined = control?.postsList

  // Template literal ids type every matching fragment.
  const title: string | undefined = nextPage.fragments.post3?.title
  const authorRef: FragmentRef<User> | undefined =
    nextPage.fragments.post3?.author
  const name: string | undefined = nextPage.fragments.user7?.name

  // @ts-expect-error the pages only carry data and fragments
  nextPage.componentIdentifier

  // @ts-expect-error a typo in the id
  nextPage.fragments.postList

  // @ts-expect-error post data where refs belong
  nextPage.fragments.postsList = [{ id: 3, title: 'post 3' } as Post]

  // @ts-expect-error an id that matches no pattern
  nextPage.fragments.post_abc

  use(controlRef, listRef, title, authorRef, name)
  return nextPage
}

// prevPage reads the store: a fragment that can't be missing has no undefined.
const readPrev: BeforeSave<PostsPage> = (prevPage, nextPage) => {
  if (prevPage) {
    const list: FragmentRef<Post>[] = prevPage.fragments.postsList
    // @ts-expect-error sidebar may be missing
    const links: string[] = prevPage.fragments.sidebar.links
    use(list, links)
  }

  return nextPage
}

// nextPage only holds what this save writes, so every fragment may be missing.
const nextIsOptional: Same<
  BeforeSaveNext<PostsPage>['fragments']['postsList'],
  FragmentRef<Post>[] | undefined
> = true
type BeforeSaveNext<T> = Parameters<BeforeSave<T>>[1]

// Fragments without a literal or pattern id are left out of the map.
type LoosePage = { loose: Fragment<string, { body: string }> }
const looseIsLeftOut: Same<
  keyof BeforeSaveNext<LoosePage>['fragments'],
  never
> = true

// Without a page type, fragments are untyped.
const untyped: BeforeSave = (prevPage, nextPage) => {
  nextPage.fragments.anything = { any: 'json' }
  return nextPage
}

// A typed beforeSave can be passed to remote.
remote('/posts?page=2', { beforeSave: appendPosts })
remote('/posts?page=2', { beforeSave: untyped })

export { readPrev, nextIsOptional, looseIsLeftOut }
