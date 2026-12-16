import { describe, it, expect, vi } from 'vitest'
import { saveAndProcessPage } from '../../lib/action_creators'
import {
  buildStore,
  buildPage,
  buildGraftResponse,
  initialState,
} from '../support/store'

// These specs describe grafting through the resulting store state only, so
// they hold regardless of which actions or reducers perform the graft.

describe('grafting', () => {
  describe('onto the page', () => {
    it('places the received node at the path', async () => {
      const store = buildPostsStore()
      const response = buildGraftResponse({
        path: 'data.posts',
        data: { list: [{ id: 3 }], nextPagePath: '/posts?page=3' },
      })

      await store.dispatch(saveAndProcessPage('/posts', response))

      const page = store.getState().pages['/posts']
      expect(page.data.posts).toEqual({
        list: [{ id: 3 }],
        nextPagePath: '/posts?page=3',
      })
      expect(page.data.title).toEqual('Posts')
    })

    it('normalizes fragments inside the received node', async () => {
      const store = buildPostsStore()
      const response = buildGraftResponse({
        path: 'data.posts',
        data: { list: [{ id: 3, title: 'post 3' }] },
        fragments: [{ id: 'post_3', path: 'data.list.0' }],
      })

      await store.dispatch(saveAndProcessPage('/posts', response))

      const { pages, fragments } = store.getState()
      expect(pages['/posts'].data.posts.list).toEqual([{ __id: 'post_3' }])
      expect(fragments.post_3).toEqual({ id: 3, title: 'post 3' })
    })

    it('keeps the page metadata and savedAt', async () => {
      const store = buildPostsStore()
      const response = buildGraftResponse({
        path: 'data.posts',
        data: { list: [] },
        componentIdentifier: 'posts/index',
      })

      await store.dispatch(saveAndProcessPage('/posts', response))

      const page = store.getState().pages['/posts']
      expect(page.componentIdentifier).toEqual('posts/index')
      expect(page.restoreStrategy).toEqual('fromCacheOnly')
      expect(page.savedAt).toEqual(1000)
    })

    it('does not store the fragments index', async () => {
      const store = buildPostsStore()
      const response = buildGraftResponse({
        path: 'data.posts',
        data: { list: [{ id: 3 }] },
        fragments: [{ id: 'post_3', path: 'data.list.0' }],
      })

      await store.dispatch(saveAndProcessPage('/posts', response))

      expect(store.getState().pages['/posts']).not.toHaveProperty('fragments')
    })

    it('warns and leaves the page alone when no node is returned', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const store = buildPostsStore()
      const response = buildGraftResponse({
        path: 'data.posts',
        data: undefined,
      })

      await store.dispatch(saveAndProcessPage('/posts', response))

      expect(store.getState().pages['/posts'].data.posts).toEqual({
        list: [{ id: 1 }],
      })
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('There was no node returned in the response')
      )
      warn.mockRestore()
    })

    it('throws when the page does not exist', () => {
      const store = buildStore(initialState())
      const response = buildGraftResponse({
        path: 'data.posts',
        data: { list: [] },
      })

      expect(() =>
        store.dispatch(saveAndProcessPage('/posts', response))
      ).toThrow('Superglue was looking for /posts in your state')
    })
    it('writes none of the received fragments when the page does not exist', () => {
      const store = buildStore({
        ...initialState(),
        fragments: { user_1: { name: 'Ada' } },
      })
      const response = buildGraftResponse({
        path: 'data.posts',
        data: {
          list: [{ id: 3, title: 'post 3' }],
          author: { name: 'Ada Lovelace' },
        },
        fragments: [
          { id: 'post_3', path: 'data.list.0' },
          { id: 'user_1', path: 'data.author' },
        ],
      })

      expect(() =>
        store.dispatch(saveAndProcessPage('/posts', response))
      ).toThrow('Superglue was looking for /posts in your state')

      const { fragments } = store.getState()
      expect(fragments.post_3).toBeUndefined()
      expect(fragments.user_1).toEqual({ name: 'Ada' })
    })
  })

  describe('into a fragment', () => {
    it('replaces the whole fragment when the path is empty', async () => {
      const store = buildCommentStore()
      const response = buildGraftResponse({
        path: '',
        fragmentContext: 'comment_1',
        data: { body: 'edited', details: { likes: 5 } },
        fragments: [{ id: 'comment_1', path: 'data' }],
      })

      await store.dispatch(saveAndProcessPage('/posts/1', response))

      const { pages, fragments } = store.getState()
      expect(fragments.comment_1).toEqual({
        body: 'edited',
        details: { likes: 5 },
      })
      expect(pages['/posts/1'].data.comment).toEqual({ __id: 'comment_1' })
    })

    it('places the received node at the path inside the fragment', async () => {
      const store = buildCommentStore()
      const response = buildGraftResponse({
        path: 'details',
        fragmentContext: 'comment_1',
        data: { likes: 9 },
      })

      await store.dispatch(saveAndProcessPage('/posts/1', response))

      const { pages, fragments } = store.getState()
      expect(fragments.comment_1).toEqual({
        body: 'hello',
        details: { likes: 9 },
      })
      expect(pages['/posts/1'].data.comment).toEqual({ __id: 'comment_1' })
      expect(pages['/posts/1'].savedAt).toEqual(1000)
    })

    it('throws when the page does not exist', () => {
      const store = buildStore({
        ...initialState(),
        fragments: { comment_1: { body: 'hello', details: { likes: 1 } } },
      })
      const response = buildGraftResponse({
        path: 'details',
        fragmentContext: 'comment_1',
        data: { likes: 9 },
      })

      expect(() =>
        store.dispatch(saveAndProcessPage('/posts/1', response))
      ).toThrow(
        'Superglue was looking for /posts/1 in your state to graft into comment_1'
      )
    })

    it('writes nothing when the page does not exist', () => {
      const store = buildStore({
        ...initialState(),
        fragments: { comment_1: { body: 'hello', details: { likes: 1 } } },
      })
      const response = buildGraftResponse({
        path: 'details',
        fragmentContext: 'comment_1',
        data: { likes: 9, author: { name: 'Bob' } },
        fragments: [{ id: 'user_2', path: 'data.author' }],
      })

      expect(() =>
        store.dispatch(saveAndProcessPage('/posts/1', response))
      ).toThrow('Superglue was looking for /posts/1 in your state')

      const { fragments } = store.getState()
      expect(fragments.comment_1).toEqual({
        body: 'hello',
        details: { likes: 1 },
      })
      expect(fragments.user_2).toBeUndefined()
    })

    it('throws when the fragment does not exist', () => {
      const store = buildCommentStore()
      const response = buildGraftResponse({
        path: 'details',
        fragmentContext: 'comment_404',
        data: { likes: 9 },
      })

      expect(() =>
        store.dispatch(saveAndProcessPage('/posts/1', response))
      ).toThrow(
        'Superglue was looking for comment_404 in your fragments, but could not find it.'
      )
    })

    it('writes none of the received fragments when the fragment does not exist', () => {
      const store = buildCommentStore()
      const response = buildGraftResponse({
        path: 'details',
        fragmentContext: 'comment_404',
        data: { likes: 9, author: { name: 'Bob' } },
        fragments: [{ id: 'user_2', path: 'data.author' }],
      })

      expect(() =>
        store.dispatch(saveAndProcessPage('/posts/1', response))
      ).toThrow('Superglue was looking for comment_404 in your fragments')

      expect(store.getState().fragments.user_2).toBeUndefined()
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
        data: { title: 'Posts', posts: { list: [{ id: 1 }] } },
      }),
    },
    fragments: {},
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
