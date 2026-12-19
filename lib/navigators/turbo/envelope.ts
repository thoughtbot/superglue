import { isFragmentRef } from '../../utils'
import {
  AllFragments,
  FragmentPath,
  JSONMappable,
  Page,
  SaveResponse,
} from '../../types'

/**
 * A Superglue page response is an HTML "envelope": the layout with the page
 * JSON in `<script type="application/json" id="superglue-page">`.
 */
export const ENVELOPE_SCRIPT_ID = 'superglue-page'
/** Set on a <body> React is mounted into; Turbo's snapshots carry it. */
export const APP_ATTRIBUTE = 'data-superglue-app'
/** On a synthetic envelope: the page is in the store under this key. */
export const SAVED_PAGE_ATTRIBUTE = 'data-saved-page-key'
/** `data-turbo-action` value that makes a link or form a `remote`. */
export const REMOTE_ACTION = 'sg:remote'

export const envelopeScriptIn = (body: Element) =>
  body.querySelector<HTMLScriptElement>(`script#${ENVELOPE_SCRIPT_ID}`)

const escapeAttribute = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

// JSON inside <script>: `</script>` and `<!--` can't appear.
const escapeScriptJSON = (json: unknown) =>
  JSON.stringify(json).replace(/</g, '\\u003c').replace(/>/g, '\\u003e')

/**
 * Turns a stored page back into the response that would save it: fragment
 * refs are replaced with the fragment data, and each one is listed in
 * `fragments` (outer before inner, as props_template lists them) so saving
 * it normalizes them again.
 */
export function denormalizePage(
  page: Page,
  storeFragments: AllFragments
): SaveResponse {
  const fragmentPaths: FragmentPath[] = []

  const expand = (node: JSONMappable, path: string[]): JSONMappable => {
    if (isFragmentRef(node) && node.__id in storeFragments) {
      fragmentPaths.push({ id: node.__id, path: path.join('.') })
      return expand(storeFragments[node.__id], path)
    } else if (Array.isArray(node)) {
      return node.map((child, index) =>
        expand(child as JSONMappable, [...path, String(index)])
      ) as JSONMappable
    } else if (node && typeof node === 'object') {
      return Object.fromEntries(
        Object.entries(node).map(([key, child]) => [
          key,
          expand(child as JSONMappable, [...path, key]),
        ])
      ) as JSONMappable
    } else {
      return node
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { savedAt, ...response } = page
  const data = expand(page.data as JSONMappable, ['data'])

  return {
    ...response,
    data,
    fragments: fragmentPaths,
    defers: [],
    action: 'savePage',
  }
}

/**
 * An envelope for a page in the store. The <head> is a copy of `head` with
 * the page's title, so Turbo's head merge only changes the title. It
 * carries the whole page (fragments expanded), so it also boots a fresh web
 * view: Hotwire Native may replay a pre-loaded response in another session
 * (e.g. a modal) with `loadHTMLString(responseHTML)`.
 */
export function buildSyntheticEnvelope({
  head,
  title,
  rootElementId,
  pageKey,
  page,
}: {
  head: HTMLHeadElement
  title: string
  rootElementId: string
  pageKey: string
  page: SaveResponse
}): string {
  const headCopy = head.cloneNode(true) as HTMLHeadElement
  let titleElement = headCopy.querySelector('title')
  if (!titleElement) {
    titleElement = document.createElement('title')
    headCopy.prepend(titleElement)
  }
  titleElement.textContent = title
  const pageAttribute = `${SAVED_PAGE_ATTRIBUTE}="${escapeAttribute(pageKey)}"`

  return `<!DOCTYPE html><html><head>${
    headCopy.innerHTML
  }</head><body><div id="${rootElementId}"></div><script type="application/json" id="${ENVELOPE_SCRIPT_ID}" ${pageAttribute}>${escapeScriptJSON(
    page
  )}</script></body></html>`
}
