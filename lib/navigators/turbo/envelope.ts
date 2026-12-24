/**
 * A Superglue page response is an HTML "envelope": the layout with the page
 * JSON in `<script type="application/json" id="__SUPERGLUE_PAGE__">`.
 */
export const ENVELOPE_SCRIPT_ID = '__SUPERGLUE_PAGE__'
/** Set on a <body> React is mounted into; Turbo's snapshots carry it. */
export const APP_ATTRIBUTE = 'data-sg-app'
/**
 * On a server envelope for a GET: the page's URL. After a redirect Turbo
 * renders under the URL it requested, so the location isn't the page yet.
 */
export const PAGE_KEY_ATTRIBUTE = 'data-sg-page-key'
/** On a synthetic envelope: the page is in the store under this key. */
export const SAVED_PAGE_ATTRIBUTE = 'data-saved-page-key'
/** Makes a link, a form or a form's submit button a `remote`. */
export const REMOTE_ATTRIBUTE = 'data-sg-remote'
/** Makes a link or a form a Superglue visit: JSON, then handed to Turbo. */
export const VISIT_ATTRIBUTE = 'data-sg-visit'

export const envelopeScriptIn = (body: Element) =>
  body.querySelector<HTMLScriptElement>(`script#${ENVELOPE_SCRIPT_ID}`)

const escapeAttribute = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/**
 * An envelope that names a page in the store, for Turbo to render without a
 * request. The <head> is a copy of `head` with the page's title, so Turbo's
 * head merge only changes the title. It doesn't carry the page: a web view
 * without it (Hotwire Native's modal web view) fetches it instead.
 */
export function buildSyntheticEnvelope({
  head,
  title,
  rootElementId,
  pageKey,
}: {
  head: HTMLHeadElement
  title: string
  rootElementId: string
  pageKey: string
}): string {
  const headCopy = head.cloneNode(true) as HTMLHeadElement
  let titleElement = headCopy.querySelector('title')
  if (!titleElement) {
    titleElement = document.createElement('title')
    headCopy.prepend(titleElement)
  }
  titleElement.textContent = title
  const pageAttribute = `${SAVED_PAGE_ATTRIBUTE}="${escapeAttribute(pageKey)}"`

  return `<!DOCTYPE html><html><head>${headCopy.innerHTML}</head><body><div id="${rootElementId}"></div><script type="application/json" id="${ENVELOPE_SCRIPT_ID}" ${pageAttribute}>{}</script></body></html>`
}
