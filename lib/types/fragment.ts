import { JSONMappable } from './json'

/**
 * A Fragment is a rendered Rails partial with an identity. The use
 * of this type is optional, but it makes usage with unproxy,
 * useUpdateFragment, and beforeSave type friendly.
 *
 * In general, Fragments enable normalized state management where Rails partials
 * become referenceable entities on the client. The server renders partials as
 * fragments with unique IDs, then Superglue normalizes them into a separate
 * fragments store while replacing the original data with fragment references.
 *
 * @example Server Response (normalized)
 * ```json
 * {
 *   "data": { "cart": { items: [...], totalCost: 69.97 } },
 *   "fragments": [{ "type": "userCart", "path": ["cart"] }]
 * }
 * ```
 *
 * @example Client State (denormalized)
 * ```js
 * {
 *   pages: { "/page": { data: { cart: { __id: "userCart" } } } },
 *   fragments: { "userCart": { items: [...], totalCost: 69.97 } }
 * }
 * ```
 *
 * @example Usage
 * ```tsx
 * type PageData = {
 *   cart: Fragment<'userCart', { items: Item[]; totalCost: number }, true>;
 *   user?: Fragment<'currentUser', { name: string; email: string }>; // Optional fragment
 * }
 *
 * const content = useContent<PageData>()
 * const cart = content.cart // Resolves fragment reference to actual data
 * ```
 *
 * @example Usage
 * ```tsx
 * // You can also nest fragments within other fragments. A template literal
 * // id types every fragment whose id matches it.
 * interface Post {
 *  title: string
 *  author: Fragment<`user_${number}`, Author, true>
 *  comments: Array<Fragment<`comment_${number}`, Comment, true>>
 * }
 *
 * const page = useContent<{ post: Fragment<'post', Post, true> }>()
 * ```
 *
 * @typeParam Id The fragment's id, as rendered by props_template. Use a
 * literal (`'userCart'`) or a template literal (`` `post_${number}` ``) to
 * type the fragment by its id; `string` leaves the id untyped.
 * @typeParam T The shape of the fragment's data.
 * @typeParam Present Indicates whether the fragment is guaranteed to be
 * present. It's possible that a fragment was deleted from the store due to
 * client side mutations. If you are sure that the fragment will ALWAYS be
 * present, set this to `true`, otherwise its `false` by default.
 */

export type Fragment<
  Id extends string,
  T,
  Present = false
> = Present extends true ? T & { __id: Id } : (T & { __id: Id }) | undefined

/**
 * The data of a fragment type, without the `__id` that marks it as one.
 */
export type FragmentData<F> = F extends readonly (infer E)[]
  ? E[]
  : Omit<F, '__id'>

/**
 * Utility type for unproxy that converts Fragment types to fragment references.
 * This recursively processes objects and arrays to convert Fragment<T> to { __id: string }.
 *
 * Whether a fragment is always present is read from the type itself: a
 * `Fragment<Id, T, true>` has no `undefined` in it and becomes
 * `FragmentRef<T, true>`, while a `Fragment<Id, T>` includes `undefined` and
 * becomes `FragmentRef<T, false>`.
 */
export type Unproxy<T> = [Exclude<T, undefined>] extends [never]
  ? T
  : [Exclude<T, undefined>] extends [FragmentRef<unknown, boolean>]
  ? T
  : [Exclude<T, undefined>] extends [{ __id: string }]
  ? FragmentRef<
      FragmentData<Exclude<T, undefined>>,
      undefined extends T ? false : true
    >
  : T extends (infer U)[]
  ? Unproxy<U>[]
  : T extends object
  ? { [K in keyof T]: Unproxy<T[K]> }
  : T

/**
 * The type {@link unproxy} returns for a value read from {@link useContent}.
 *
 * `unproxy` returns what's stored at the node passed in. A fragment is stored
 * as its data, so unproxying a fragment gives that data, with any fragments
 * nested inside it as refs. A container is stored with refs, so unproxying a
 * container gives the fragments inside it as refs. A ref, `undefined`, or
 * `null` is returned as is.
 */
export type Unproxied<T> = T extends undefined | null
  ? T
  : T extends FragmentRef<unknown, boolean>
  ? T
  : T extends { __id: string }
  ? Unproxy<FragmentData<T>>
  : Unproxy<T>

/**
 * The type the typia plugin validates page data against, in place of the
 * page type itself.
 *
 * It's the page type with `__id` dropped from array fragments. An array
 * fragment is typed `T[] & { __id }`, an array with a property, which typia
 * refuses to build a validator for. Object fragments keep their `__id`, so
 * their ids are still checked.
 *
 * The typia plugin declares the same type in each file it rewrites, as
 * `__superglueForValidation` (plugins/typia/go/driver/superglue.go), so it
 * resolves without importing this package. Keep the two in step.
 */
export type ForValidation<T> = T extends readonly (infer E)[]
  ? ForValidation<E>[]
  : T extends object
  ? { [K in keyof T]: ForValidation<T[K]> }
  : T

/**
 * A FragmentRef is a reference to a Fragment.
 *
 * @prop __id A user supplied string identifying the fragment. This is usually created using
 * [props_template](https://github.com/thoughtbot/props_template?tab=readme-ov-file#jsonfragments)
 * @interface
 */

export type FragmentRef<T = unknown, Present extends boolean = false> = {
  __ref: true
  __id: string
  __type?: T
  __present?: Present
}

/**
 * The store where all page responses are stored indexed by PageKey. You are encouraged
 * to mutate the Pages in this store.
 */
export type AllFragments = Record<string, JSONMappable>
