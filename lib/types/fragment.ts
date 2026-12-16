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
 *   cart: Fragment<'userCart', { items: Item[]; totalCost: number }>;
 *   user: Fragment<'currentUser', { name: string; email: string }> | undefined; // May be missing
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
 *  author: Fragment<`user_${number}`, Author>
 *  comments: Array<Fragment<`comment_${number}`, Comment>>
 * }
 *
 * const page = useContent<{ post: Fragment<'post', Post> }>()
 * ```
 *
 * @typeParam Id The fragment's id, as rendered by props_template. Use a
 * literal (`'userCart'`) or a template literal (`` `post_${number}` ``) so
 * {@link BeforeSave} can type the fragment by its id; `string` leaves it out.
 * @typeParam T The shape of the fragment's data.
 *
 * A fragment can be deleted from the store by client side mutations. When it
 * may be missing, say so in the type: `Fragment<Id, T> | undefined`.
 */

export type Fragment<Id extends string, T> = T & { __id: Id }

/**
 * The data of a fragment type, without the `__id` that marks it as one.
 */
export type FragmentData<F> = F extends readonly (infer E)[]
  ? E[]
  : { [K in keyof F as K extends '__id' ? never : K]: F[K] }

/** True when `T` is a {@link FragmentRef}, rather than a fragment's data */
type IsFragmentRef<T> = typeof fragmentType extends keyof T ? true : false

/**
 * The data type of a fragment, given either the fragment or a
 * {@link FragmentRef} to it.
 */
export type FragmentDataOf<F> = IsFragmentRef<F> extends true
  ? F extends FragmentRef<infer T>
    ? T
    : never
  : FragmentData<F>

/**
 * Utility type for unproxy that converts Fragment types to fragment references.
 * This recursively processes objects and arrays to convert Fragment<T> to { __id: string }.
 *
 * A fragment that may be missing, `Fragment<Id, T> | undefined`, becomes a
 * ref that may be missing, `FragmentRef<T> | undefined`.
 */
export type Unproxy<T> = [Exclude<T, undefined>] extends [never]
  ? T
  : IsFragmentRef<Exclude<T, undefined>> extends true
  ? T
  : [Exclude<T, undefined>] extends [{ __id: string }]
  ?
      | FragmentRef<FragmentData<Exclude<T, undefined>>>
      | (undefined extends T ? undefined : never)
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
  : IsFragmentRef<T> extends true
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

type UnionToIntersection<U> = (
  U extends unknown ? (union: U) => void : never
) extends (intersection: infer I) => void
  ? I
  : never

/**
 * Walks a page type and collects each fragment that has a literal or
 * template literal id. With `Mode` `'data'` it gives `{ [id]: data }` for
 * each one; with `'present'` it gives the ids of fragments that can't be
 * missing. `Seen` stops the walk at fragments it already visited, so types
 * that refer to each other terminate.
 */
type CollectFragments<
  T,
  Mode extends 'data' | 'present',
  Seen extends string = never
> = [Exclude<T, undefined>] extends [never]
  ? never
  : Exclude<T, undefined> extends infer Node
  ? Node extends { __id: infer Id extends string }
    ? Id extends Seen
      ? never
      :
          | (string extends Id
              ? never
              : Mode extends 'data'
              ? { [K in Id]: FragmentData<Node> }
              : undefined extends T
              ? never
              : Id)
          | CollectFragments<FragmentData<Node>, Mode, Seen | Id>
    : Node extends readonly (infer E)[]
    ? CollectFragments<E, Mode, Seen>
    : Node extends object
    ? { [K in keyof Node]-?: CollectFragments<Node[K], Mode, Seen> }[keyof Node]
    : never
  : never

/**
 * Every fragment in page type `T` that has a literal or template literal
 * id, keyed by that id. The data is as written in `T`; see
 * {@link NormalizedFragments} for how it's stored.
 */
export type FragmentsIn<T> = UnionToIntersection<CollectFragments<T, 'data'>>

/**
 * The fragments of page type `T`, normalized the way they're stored: nested
 * fragments are {@link FragmentRef}s. Every key is optional.
 */
export type NormalizedFragments<T> = {
  [K in keyof FragmentsIn<T>]?: Unproxy<FragmentsIn<T>[K]>
}

/**
 * Like {@link NormalizedFragments}, but a fragment that can't be missing
 * (its type doesn't include `undefined`) is required. This describes the fragments in the store for a stored page.
 */
export type StoredFragments<T> = {
  [K in keyof FragmentsIn<T> as K extends CollectFragments<T, 'present'>
    ? K
    : never]: Unproxy<FragmentsIn<T>[K]>
} & {
  [K in keyof FragmentsIn<T> as K extends CollectFragments<T, 'present'>
    ? never
    : K]?: Unproxy<FragmentsIn<T>[K]>
}

/**
 * Type-only key that carries a {@link FragmentRef}'s data type. It never
 * exists at runtime.
 */
declare const fragmentType: unique symbol

/**
 * A FragmentRef is a reference to a Fragment. At runtime it's only the id,
 * `{ __id }`; `T` is the type of the fragment's data, carried in the type
 * alone.
 *
 * @prop __id A user supplied string identifying the fragment. This is usually created using
 * [props_template](https://github.com/thoughtbot/props_template?tab=readme-ov-file#jsonfragments)
 * @interface
 */

export type FragmentRef<T = unknown> = {
  __id: string
  readonly [fragmentType]?: T
}

/**
 * The store where all page responses are stored indexed by PageKey. You are encouraged
 * to mutate the Pages in this store.
 */
export type AllFragments = Record<string, JSONMappable>
