import { describe, it, expect, vi } from 'vitest'
import { saveAndProcessPage } from '../../lib/action_creators'
import {
  buildStore,
  buildPage,
  buildSaveResponse,
  buildGraftResponse,
  initialState,
} from '../support/store'

describe('beforeSave', () => {
  describe('arguments', () => {
    it('receives the stored page and the store fragments as prevPage', async () => {
      const store = buildPostsStore()
      let receivedPrev

      await store.dispatch(
        saveAndProcessPage('/posts', buildNextPostsGraft(), {
          beforeSave: (prevPage, nextPage) => {
            receivedPrev = prevPage
            return nextPage
          },
        })
      )

      expect(receivedPrev.data).toEqual({
        title: 'Posts',
        posts: { list: [{ __id: 'post_1' }, { __id: 'post_2' }] },
      })
      expect(receivedPrev.fragments).toEqual({
        post_1: { id: 1, title: 'post 1' },
        post_2: { id: 2, title: 'post 2' },
      })
    })

    it('receives only the data and fragments of each page', async () => {
      const store = buildPostsStore()
      let receivedPrev
      let receivedNext

      await store.dispatch(
        saveAndProcessPage('/posts', buildNextPostsGraft(), {
          beforeSave: (prevPage, nextPage) => {
            receivedPrev = prevPage
            receivedNext = nextPage
            return nextPage
          },
        })
      )

      expect(Object.keys(receivedPrev).sort()).toEqual(['data', 'fragments'])
      expect(Object.keys(receivedNext).sort()).toEqual(['data', 'fragments'])
    })

    it('receives undefined as prevPage when no page is stored', async () => {
      const store = buildStore(initialState())
      let receivedPrev = 'not called'

      await store.dispatch(
        saveAndProcessPage('/posts', buildPostsSave(), {
          beforeSave: (prevPage, nextPage) => {
            receivedPrev = prevPage
            return nextPage
          },
        })
      )

      expect(receivedPrev).toBeUndefined()
    })

    it('receives a full save as nextPage, normalized', async () => {
      const store = buildStore(initialState())
      let receivedNext

      await store.dispatch(
        saveAndProcessPage('/posts', buildPostsSave(), {
          beforeSave: (prevPage, nextPage) => {
            receivedNext = nextPage
            return nextPage
          },
        })
      )

      expect(receivedNext.data).toEqual({
        title: 'Posts',
        posts: { list: [{ __id: 'post_1' }] },
      })
      expect(receivedNext.fragments).toEqual({
        post_1: { id: 1, title: 'post 1' },
      })
    })

    it('receives a graft as the full page with the node in place', async () => {
      const store = buildPostsStore()
      let receivedNext

      await store.dispatch(
        saveAndProcessPage('/posts', buildNextPostsGraft(), {
          beforeSave: (prevPage, nextPage) => {
            receivedNext = nextPage
            return nextPage
          },
        })
      )

      expect(receivedNext.data).toEqual({
        title: 'Posts',
        posts: { list: [{ __id: 'post_3' }] },
      })
      expect(receivedNext.fragments).toEqual({
        post_3: { id: 3, title: 'post 3' },
      })
    })

    it('receives a graft into a fragment with the graft applied to it', async () => {
      const store = buildCommentStore()
      let receivedNext

      await store.dispatch(
        saveAndProcessPage(
          '/posts/1',
          buildGraftResponse({
            path: 'details',
            fragmentContext: 'comment_1',
            data: { likes: 9 },
          }),
          {
            beforeSave: (prevPage, nextPage) => {
              receivedNext = nextPage
              return nextPage
            },
          }
        )
      )

      expect(receivedNext.data).toEqual({ comment: { __id: 'comment_1' } })
      expect(receivedNext.fragments).toEqual({
        comment_1: { body: 'hello', details: { likes: 9 } },
      })
    })

    it('gives a nextPage that can be mutated without touching the store', async () => {
      const store = buildCommentStore()
      const storedComment = store.getState().fragments.comment_1

      await store.dispatch(
        saveAndProcessPage(
          '/posts/1',
          buildGraftResponse({
            path: 'details.likes',
            fragmentContext: 'comment_1',
            data: 9,
          }),
          {
            beforeSave: (prevPage, nextPage) => {
              nextPage.fragments.comment_1.body = 'edited'
              nextPage.data.comment.edited = true
              return nextPage
            },
          }
        )
      )

      expect(storedComment).toEqual({ body: 'hello', details: { likes: 1 } })
      expect(store.getState().fragments.comment_1).toEqual({
        body: 'edited',
        details: { likes: 9 },
      })
    })
  })

  describe('saving', () => {
    it('appends refs onto a list on the page', async () => {
      const store = buildPostsStore()

      await store.dispatch(
        saveAndProcessPage('/posts', buildNextPostsGraft(), {
          beforeSave: (prevPage, nextPage) => {
            nextPage.data.posts.list = [
              ...prevPage.data.posts.list,
              ...nextPage.data.posts.list,
            ]
            return nextPage
          },
        })
      )

      const { pages, fragments } = store.getState()
      expect(pages['/posts'].data.posts.list).toEqual([
        { __id: 'post_1' },
        { __id: 'post_2' },
        { __id: 'post_3' },
      ])
      expect(fragments.post_3).toEqual({ id: 3, title: 'post 3' })
    })

    it('appends onto a list that is itself a fragment', async () => {
      const store = buildListFragmentStore()
      const response = buildGraftResponse({
        path: 'data.posts',
        data: [{ id: 3, title: 'post 3' }],
        fragments: [
          { id: 'posts_list', path: 'data' },
          { id: 'post_3', path: 'data.0' },
        ],
      })

      await store.dispatch(
        saveAndProcessPage('/posts', response, {
          beforeSave: (prevPage, nextPage) => {
            nextPage.fragments.posts_list = [
              ...prevPage.fragments.posts_list,
              ...nextPage.fragments.posts_list,
            ]
            return nextPage
          },
        })
      )

      const { pages, fragments } = store.getState()
      expect(pages['/posts'].data.posts).toEqual({ __id: 'posts_list' })
      expect(fragments.posts_list).toEqual([
        { __id: 'post_1' },
        { __id: 'post_2' },
        { __id: 'post_3' },
      ])
      expect(fragments.post_3).toEqual({ id: 3, title: 'post 3' })
    })

    it('prepends and drops duplicates by ref', async () => {
      const store = buildPostsStore()
      const response = buildGraftResponse({
        path: 'data.posts',
        data: {
          list: [
            { id: 3, title: 'post 3' },
            { id: 1, title: 'post 1 edited' },
          ],
        },
        fragments: [
          { id: 'post_3', path: 'data.list.0' },
          { id: 'post_1', path: 'data.list.1' },
        ],
      })

      await store.dispatch(
        saveAndProcessPage('/posts', response, {
          beforeSave: (prevPage, nextPage) => {
            const newer = nextPage.data.posts.list
            const newerIds = new Set(newer.map((ref) => ref.__id))
            const older = prevPage.data.posts.list.filter(
              (ref) => !newerIds.has(ref.__id)
            )
            nextPage.data.posts.list = [...newer, ...older]
            return nextPage
          },
        })
      )

      const { pages, fragments } = store.getState()
      expect(pages['/posts'].data.posts.list).toEqual([
        { __id: 'post_3' },
        { __id: 'post_1' },
        { __id: 'post_2' },
      ])
      expect(fragments.post_1).toEqual({ id: 1, title: 'post 1 edited' })
    })

    it('saves a received fragment the page no longer references', async () => {
      const store = buildPostsStore()

      await store.dispatch(
        saveAndProcessPage('/posts', buildNextPostsGraft(), {
          beforeSave: (prevPage, nextPage) => {
            nextPage.data.posts.list = prevPage.data.posts.list
            return nextPage
          },
        })
      )

      expect(store.getState().fragments.post_3).toEqual({
        id: 3,
        title: 'post 3',
      })
    })

    it('does not save a received fragment removed from nextPage.fragments', async () => {
      const store = buildPostsStore()

      await store.dispatch(
        saveAndProcessPage('/posts', buildNextPostsGraft(), {
          beforeSave: (prevPage, nextPage) => {
            nextPage.data.posts.list = prevPage.data.posts.list
            delete nextPage.fragments.post_3
            return nextPage
          },
        })
      )

      expect(store.getState().fragments.post_3).toBeUndefined()
    })

    it('saves a fragment added to nextPage.fragments', async () => {
      const store = buildPostsStore()

      await store.dispatch(
        saveAndProcessPage('/posts', buildNextPostsGraft(), {
          beforeSave: (prevPage, nextPage) => {
            nextPage.fragments.post_4 = { id: 4, title: 'post 4' }
            nextPage.data.posts.list = [
              ...nextPage.data.posts.list,
              { __id: 'post_4' },
            ]
            return nextPage
          },
        })
      )

      expect(store.getState().fragments.post_4).toEqual({
        id: 4,
        title: 'post 4',
      })
    })

    it('updates a stored fragment set on nextPage.fragments', async () => {
      const store = buildPostsStore()

      await store.dispatch(
        saveAndProcessPage('/posts', buildNextPostsGraft(), {
          beforeSave: (prevPage, nextPage) => {
            nextPage.fragments.post_1 = {
              ...prevPage.fragments.post_1,
              read: true,
            }
            return nextPage
          },
        })
      )

      expect(store.getState().fragments.post_1).toEqual({
        id: 1,
        title: 'post 1',
        read: true,
      })
    })

    it('leaves stored fragments that are not in nextPage.fragments alone', async () => {
      const store = buildPostsStore()
      const storedPost = store.getState().fragments.post_1

      await store.dispatch(
        saveAndProcessPage('/posts', buildNextPostsGraft(), {
          beforeSave: (prevPage, nextPage) => nextPage,
        })
      )

      expect(store.getState().fragments.post_1).toBe(storedPost)
    })

    it('saves the page without the fragments map', async () => {
      const store = buildStore(initialState())

      await store.dispatch(
        saveAndProcessPage('/posts', buildPostsSave(), {
          beforeSave: (prevPage, nextPage) => nextPage,
        })
      )

      expect(store.getState().pages['/posts']).not.toHaveProperty('fragments')
    })

    it('saves the page metadata from the response, whatever beforeSave returns', async () => {
      const store = buildPostsStore()

      await store.dispatch(
        saveAndProcessPage('/posts', buildNextPostsGraft(), {
          beforeSave: (prevPage, nextPage) => ({
            ...nextPage,
            componentIdentifier: 'something/else',
          }),
        })
      )

      const savedPage = store.getState().pages['/posts']
      expect(savedPage.componentIdentifier).toEqual('posts/index')
      expect(savedPage.savedAt).toEqual(1000)
      expect(savedPage.data).toEqual({
        title: 'Posts',
        posts: { list: [{ __id: 'post_3' }] },
      })
    })

    it('saves page edits made during a graft into a fragment', async () => {
      const store = buildCommentStore()

      await store.dispatch(
        saveAndProcessPage(
          '/posts/1',
          buildGraftResponse({
            path: 'details.likes',
            fragmentContext: 'comment_1',
            data: 9,
          }),
          {
            beforeSave: (prevPage, nextPage) => {
              nextPage.data.likedAt = 'now'
              return nextPage
            },
          }
        )
      )

      expect(store.getState().pages['/posts/1'].data).toEqual({
        comment: { __id: 'comment_1' },
        likedAt: 'now',
      })
    })
  })

  describe('guards', () => {
    it('throws and saves nothing when nothing is returned', () => {
      const store = buildPostsStore()
      const stateBefore = store.getState()

      expect(() =>
        store.dispatch(
          saveAndProcessPage('/posts', buildNextPostsGraft(), {
            beforeSave: () => {},
          })
        )
      ).toThrow(TypeError)

      expect(store.getState().pages).toBe(stateBefore.pages)
      expect(store.getState().fragments).toBe(stateBefore.fragments)
    })

    it('throws and saves nothing when what it returns has no fragments', () => {
      const store = buildPostsStore()
      const stateBefore = store.getState()

      expect(() =>
        store.dispatch(
          saveAndProcessPage('/posts', buildNextPostsGraft(), {
            beforeSave: (prevPage, { data }) => ({ data }),
          })
        )
      ).toThrow(TypeError)

      expect(store.getState().pages).toBe(stateBefore.pages)
      expect(store.getState().fragments).toBe(stateBefore.fragments)
    })

    it('is not called when a graft into a fragment has no page', () => {
      const beforeSave = vi.fn()
      const store = buildStore({
        ...initialState(),
        fragments: { comment_1: { body: 'hello', author: null } },
      })
      const response = buildGraftResponse({
        path: 'author',
        fragmentContext: 'comment_1',
        data: { name: 'Ada' },
        fragments: [{ id: 'user_1', path: 'data' }],
      })

      expect(() =>
        store.dispatch(saveAndProcessPage('/posts/1', response, { beforeSave }))
      ).toThrow('Superglue was looking for /posts/1 in your state')

      expect(beforeSave).not.toHaveBeenCalled()
    })
  })
})

function buildStoredPage(overrides) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { fragments, ...page } = buildPage({ savedAt: 1000, ...overrides })
  return page
}

function buildPostsStore() {
  return buildStore({
    ...initialState(),
    pages: {
      '/posts': buildStoredPage({
        componentIdentifier: 'posts/index',
        data: {
          title: 'Posts',
          posts: { list: [{ __id: 'post_1' }, { __id: 'post_2' }] },
        },
      }),
    },
    fragments: {
      post_1: { id: 1, title: 'post 1' },
      post_2: { id: 2, title: 'post 2' },
    },
  })
}

function buildListFragmentStore() {
  return buildStore({
    ...initialState(),
    pages: {
      '/posts': buildStoredPage({
        componentIdentifier: 'posts/index',
        data: { posts: { __id: 'posts_list' } },
      }),
    },
    fragments: {
      posts_list: [{ __id: 'post_1' }, { __id: 'post_2' }],
      post_1: { id: 1, title: 'post 1' },
      post_2: { id: 2, title: 'post 2' },
    },
  })
}

function buildCommentStore() {
  return buildStore({
    ...initialState(),
    pages: {
      '/posts/1': buildStoredPage({
        componentIdentifier: 'posts/show',
        data: { comment: { __id: 'comment_1' } },
      }),
    },
    fragments: {
      comment_1: { body: 'hello', details: { likes: 1 } },
    },
  })
}

function buildPostsSave() {
  return buildSaveResponse({
    componentIdentifier: 'posts/index',
    data: {
      title: 'Posts',
      posts: { list: [{ id: 1, title: 'post 1' }] },
    },
    fragments: [{ id: 'post_1', path: 'data.posts.list.0' }],
  })
}

function buildNextPostsGraft() {
  return buildGraftResponse({
    componentIdentifier: 'posts/index',
    path: 'data.posts',
    data: { list: [{ id: 3, title: 'post 3' }] },
    fragments: [{ id: 'post_3', path: 'data.list.0' }],
  })
}
