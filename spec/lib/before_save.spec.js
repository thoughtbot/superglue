import { describe, it, expect, vi } from 'vitest'
import { saveAndProcessPage } from '../../lib/action_creators'
import {
  buildStore,
  buildPage,
  buildGraftResponse,
  buildSaveResponse,
  initialState,
  allSuperglueActions,
} from '../support/store'

describe('beforeSave', () => {
  describe('guards', () => {
    it('throws when nothing is returned', () => {
      const store = buildPostsStore()
      const response = buildPostsGraft()

      expect(() =>
        store.dispatch(
          saveAndProcessPage('/posts', response, { beforeSave: () => {} })
        )
      ).toThrow('beforeSave must return the page to save')
    })

    it('throws when fragments.set is called after returning', async () => {
      const store = buildPostsStore()
      let fragmentsAfterReturn

      await store.dispatch(
        saveAndProcessPage('/posts', buildPostsGraft(), {
          beforeSave: (prevPage, nextPage, { fragments }) => {
            fragmentsAfterReturn = fragments
            return nextPage
          },
        })
      )

      expect(() => fragmentsAfterReturn.set('post_1', {})).toThrow(
        'fragments.set was called after beforeSave returned'
      )
    })

    it('does not save a received fragment the page no longer references', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const store = buildPostsStore()

      await store.dispatch(
        saveAndProcessPage('/posts', buildPostsGraft(), {
          beforeSave: (prevPage, nextPage) => {
            nextPage.data.posts.list = prevPage.data.posts.list
            return nextPage
          },
        })
      )

      expect(store.getState().fragments.post_3).toBeUndefined()
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(
          'fragment "post_3" was received but is not referenced'
        )
      )
      warn.mockRestore()
    })

    it('warns about refs to fragments that do not exist', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const store = buildPostsStore()

      await store.dispatch(
        saveAndProcessPage('/posts', buildPostsGraft(), {
          beforeSave: (prevPage, nextPage) => {
            nextPage.data.pinned = { __id: 'post_404' }
            return nextPage
          },
        })
      )

      expect(store.getState().pages['/posts'].data.pinned).toEqual({
        __id: 'post_404',
      })
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(
          'references fragment "post_404", which does not exist'
        )
      )
      warn.mockRestore()
    })

    it('is skipped for a fragment graft when no page is stored', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const beforeSave = vi.fn()
      const store = buildStore({
        ...initialState(),
        fragments: { comment_1: { body: 'hello', likes: 1 } },
      })
      const response = buildGraftResponse({
        path: 'likes',
        fragmentContext: 'comment_1',
        data: 9,
      })

      await store.dispatch(
        saveAndProcessPage('/posts/1', response, { beforeSave })
      )

      expect(beforeSave).not.toHaveBeenCalled()
      expect(store.getState().fragments.comment_1).toEqual({
        body: 'hello',
        likes: 9,
      })
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('beforeSave was skipped')
      )
      warn.mockRestore()
    })
  })

  describe('arguments', () => {
    it('receives the stored page normalized', async () => {
      const store = buildPostsStore()
      let receivedPrevPage

      await store.dispatch(
        saveAndProcessPage('/posts', buildPostsGraft(), {
          beforeSave: (prevPage, nextPage) => {
            receivedPrevPage = prevPage
            return nextPage
          },
        })
      )

      expect(receivedPrevPage.data.posts.list).toEqual([
        { __id: 'post_1' },
        { __id: 'post_2' },
      ])
    })

    it('receives undefined as prevPage when no page is stored', async () => {
      const store = buildStore(initialState())
      let receivedPrevPage = 'not called'

      await store.dispatch(
        saveAndProcessPage(
          '/posts',
          buildSaveResponse({ data: { title: 'Posts' } }),
          {
            beforeSave: (prevPage, nextPage) => {
              receivedPrevPage = prevPage
              return nextPage
            },
          }
        )
      )

      expect(receivedPrevPage).toBeUndefined()
    })

    it('receives a graft as the full page with the node in place', async () => {
      const store = buildPostsStore()
      let receivedNextPage

      await store.dispatch(
        saveAndProcessPage('/posts', buildPostsGraft(), {
          beforeSave: (prevPage, nextPage) => {
            receivedNextPage = JSON.parse(JSON.stringify(nextPage))
            return nextPage
          },
        })
      )

      expect(receivedNextPage.data).toEqual({
        title: 'Posts',
        posts: { list: [{ __id: 'post_3' }] },
        sidebar: { badge: 5 },
      })
    })

    it('receives the action and graft target', async () => {
      const store = buildPostsStore()
      let receivedInfo

      await store.dispatch(
        saveAndProcessPage('/posts', buildPostsGraft(), {
          beforeSave: (prevPage, nextPage, info) => {
            receivedInfo = info
            return nextPage
          },
        })
      )

      expect(receivedInfo.action).toEqual('graft')
      expect(receivedInfo.target).toEqual({ kind: 'page', path: 'data.posts' })
    })

    it('reads received fragments first, then the store', async () => {
      const store = buildPostsStore()
      const reads = {}

      await store.dispatch(
        saveAndProcessPage('/posts', buildPostsGraft(), {
          beforeSave: (prevPage, nextPage, { prevFragments, fragments }) => {
            reads.receivedFromFragments = fragments.get('post_3')
            reads.receivedFromPrev = prevFragments.get('post_3')
            reads.storedFromFragments = fragments.get({ __id: 'post_1' })
            reads.has = [fragments.has('post_3'), prevFragments.has('post_3')]
            return nextPage
          },
        })
      )

      expect(reads).toEqual({
        receivedFromFragments: { id: 3, title: 'post 3' },
        receivedFromPrev: undefined,
        storedFromFragments: { id: 1, title: 'post 1' },
        has: [true, false],
      })
    })

    it('gives a nextPage that can be mutated without touching the store', async () => {
      const store = buildPostsStore()
      const storedPage = store.getState().pages['/posts']

      await store.dispatch(
        saveAndProcessPage('/posts', buildPostsGraft(), {
          beforeSave: (prevPage, nextPage) => {
            nextPage.data.sidebar.badge = 0
            return nextPage
          },
        })
      )

      expect(storedPage.data.sidebar).toEqual({ badge: 5 })
      expect(store.getState().pages['/posts'].data.sidebar).toEqual({
        badge: 0,
      })
    })
  })

  describe('saving', () => {
    it('appends refs onto the stored list', async () => {
      const store = buildPostsStore()

      await store.dispatch(
        saveAndProcessPage('/posts', buildPostsGraft(), {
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
      expect(savedFragmentIds(store)).toEqual(['post_3'])
      expect(pages['/posts'].savedAt).toEqual(1000)
    })

    it('appends onto a list that is itself a fragment', async () => {
      const store = buildListFragmentStore()
      const response = buildGraftResponse({
        path: '',
        fragmentContext: 'posts_list',
        data: [{ id: 3, greet: 'hey' }],
        fragments: [
          { id: 'posts_list', path: 'data' },
          { id: 'post_3', path: 'data.0' },
        ],
      })

      await store.dispatch(
        saveAndProcessPage('/posts', response, {
          beforeSave: (prevPage, nextPage, { prevFragments, fragments }) => {
            const listRef = nextPage.data.posts
            fragments.set(listRef, [
              ...prevFragments.get(listRef),
              ...fragments.get(listRef),
            ])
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
      expect(fragments.post_3).toEqual({ id: 3, greet: 'hey' })
      expect(fragments.post_1).toEqual({ id: 1, greet: 'hi' })
    })

    it('prepends and drops duplicates by reading fragment data', async () => {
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
          beforeSave: (prevPage, nextPage, { fragments }) => {
            const newer = nextPage.data.posts.list
            const newerIds = new Set(newer.map((ref) => fragments.get(ref).id))
            const older = prevPage.data.posts.list.filter(
              (ref) => !newerIds.has(fragments.get(ref).id)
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

    it('saves a fragment set during beforeSave', async () => {
      const store = buildPostsStore()

      await store.dispatch(
        saveAndProcessPage('/posts', buildPostsGraft(), {
          beforeSave: (prevPage, nextPage, { fragments }) => {
            fragments.set('post_2', {
              ...fragments.get('post_2'),
              highlighted: true,
            })
            return nextPage
          },
        })
      )

      expect(store.getState().fragments.post_2).toEqual({
        id: 2,
        title: 'post 2',
        highlighted: true,
      })
    })

    it('keeps a ref placed on the page', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const store = buildPostsStore()

      await store.dispatch(
        saveAndProcessPage('/posts', buildPostsGraft(), {
          beforeSave: (prevPage, nextPage) => {
            nextPage.data.pinned = { __id: 'post_1' }
            return nextPage
          },
        })
      )

      expect(store.getState().pages['/posts'].data.pinned).toEqual({
        __id: 'post_1',
      })
      expect(warn).not.toHaveBeenCalled()
      warn.mockRestore()
    })

    it('saves the returned page on a full save', async () => {
      const store = buildPostsStore()
      const response = buildSaveResponse({
        data: { title: 'Posts', posts: { list: [{ id: 4, title: 'post 4' }] } },
        fragments: [{ id: 'post_4', path: 'data.posts.list.0' }],
      })

      await store.dispatch(
        saveAndProcessPage('/posts', response, {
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
        { __id: 'post_4' },
      ])
      expect(fragments.post_4).toEqual({ id: 4, title: 'post 4' })
      expect(pages['/posts']).not.toHaveProperty('fragments')
    })
  })
})

function savedFragmentIds(store) {
  return allSuperglueActions(store)
    .filter(({ type }) => type === '@@superglue/SAVE_FRAGMENT')
    .map(({ payload }) => payload.fragmentId)
}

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
          sidebar: { badge: 5 },
        },
      }),
    },
    fragments: {
      post_1: { id: 1, title: 'post 1' },
      post_2: { id: 2, title: 'post 2' },
    },
  })
}

function buildPostsGraft() {
  return buildGraftResponse({
    path: 'data.posts',
    data: { list: [{ id: 3, title: 'post 3' }] },
    fragments: [{ id: 'post_3', path: 'data.list.0' }],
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
      post_1: { id: 1, greet: 'hi' },
      post_2: { id: 2, greet: 'ho' },
    },
  })
}
