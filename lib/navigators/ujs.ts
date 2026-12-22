import {
  SuperglueStore,
  ApplicationVisit,
  ApplicationRemote,
  RemoteProps,
  VisitProps,
} from '../types'
import { Handlers, UJSHandlers } from './standalone/types'
import { withFormData } from '../utils'

const VISIT_ATTRIBUTE = 'data-sg-visit'
const REMOTE_ATTRIBUTE = 'data-sg-remote'

export class HandlerBuilder {
  public visit: ApplicationVisit
  public remote: ApplicationRemote
  private store: SuperglueStore
  private baseUrl: string

  constructor({
    visit,
    remote,
    store,
    baseUrl,
  }: {
    visit: ApplicationVisit
    remote: ApplicationRemote
    store: SuperglueStore
    baseUrl: string
  }) {
    this.isUJS = this.isUJS.bind(this)
    this.store = store
    this.baseUrl = baseUrl

    this.handleSubmit = this.handleSubmit.bind(this)
    this.handleClick = this.handleClick.bind(this)

    this.visit = visit
    this.remote = remote
    this.visitOrRemote = this.visitOrRemote.bind(this)
  }

  retrieveLink(target: Element): HTMLAnchorElement | undefined {
    const link = target.closest<HTMLAnchorElement>('a')
    if (link && link.href.length !== 0) {
      return link
    }
  }

  isNonStandardClick(
    event: React.MouseEvent<HTMLElement, MouseEvent>
  ): boolean {
    return (
      event.button > 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
  }

  /** Superglue only requests its own origin; other URLs are the browser's. */
  isSameOrigin(url: string): boolean {
    const { origin } = new URL(this.baseUrl)

    return new URL(url, this.baseUrl).origin === origin
  }

  isUJS(node: HTMLElement): boolean {
    const hasVisit = node.hasAttribute(VISIT_ATTRIBUTE)
    const hasRemote = node.hasAttribute(REMOTE_ATTRIBUTE)

    return hasVisit || hasRemote
  }

  handleSubmit(event: React.FormEvent<HTMLElement>): void {
    const form = event.target

    if (!(form instanceof HTMLFormElement) || event.defaultPrevented) {
      return
    }

    // The button that submitted the form can carry its own attributes.
    const submitter = (event.nativeEvent as SubmitEvent).submitter as
      | HTMLButtonElement
      | HTMLInputElement
      | null
    const elements = submitter ? [form, submitter] : [form]

    const url =
      submitter?.getAttribute('formaction') || form.getAttribute('action')

    const isMarked = elements.some(this.isUJS)
    const staysOnOrigin = !url || this.isSameOrigin(url)

    if (!isMarked || !staysOnOrigin) {
      return
    }

    event.preventDefault()

    if (!url) {
      return
    }

    const method = (
      submitter?.getAttribute('formmethod') ||
      form.getAttribute('method') ||
      'GET'
    ).toUpperCase()

    const body = new FormData(form, submitter)
    const isGet = method === 'GET'
    // A GET's fields go in the URL up front, so a visit sees all of it, e.g.
    // a props_at field to dig with.
    let request: Promise<unknown>

    if (isGet) {
      request = this.visitOrRemote(elements, withFormData(url, body), {
        method,
      })
    } else {
      request = this.visitOrRemote(elements, url, { method, body })
    }

    // Like the browser's own submissions with Turbo: no double submits
    // while the request runs.
    const shouldDisable = !!submitter && !submitter.disabled

    if (submitter && shouldDisable) {
      submitter.disabled = true
      void request.finally(() => {
        submitter.disabled = false
      })
    }
  }

  handleClick(event: React.MouseEvent<HTMLElement, MouseEvent>): void {
    if (!(event.target instanceof Element)) {
      return
    }

    const link = this.retrieveLink(event.target)
    const url = link?.getAttribute('href')
    const isNonStandard =
      event.defaultPrevented || this.isNonStandardClick(event)
    // The browser downloads these, or opens them elsewhere.
    const isFollowable =
      !!link &&
      !!url &&
      this.isUJS(link) &&
      !link.hasAttribute('download') &&
      !link.hasAttribute('target') &&
      this.isSameOrigin(url)

    if (isNonStandard || !link || !url || !isFollowable) {
      return
    }

    event.preventDefault()

    this.visitOrRemote([link], url, { method: 'GET' })
  }

  /**
   * `elements` is the link, or the form and the button that submitted it;
   * a later one's attributes win.
   */
  visitOrRemote(
    elements: HTMLElement[],
    url: string,
    opts: RemoteProps | VisitProps
  ): Promise<unknown> {
    const dataset = Object.assign(
      {},
      ...elements.map((element) => element.dataset)
    )
    const wantsVisit = elements.some((element) =>
      element.hasAttribute(VISIT_ATTRIBUTE)
    )

    if (wantsVisit) {
      return this.visit(url, { ...opts, dataset })
    } else {
      const { currentPageKey } = this.store.getState().superglue
      return this.remote(url, {
        ...opts,
        pageKey: currentPageKey,
        dataset,
      })
    }
  }

  handlers(): Handlers {
    return {
      onClick: this.handleClick,
      onSubmit: this.handleSubmit,
    }
  }
}

export const ujsHandlers: UJSHandlers = ({ visit, remote, store, baseUrl }) => {
  const builder = new HandlerBuilder({
    visit,
    remote,
    store,
    baseUrl,
  })

  return builder.handlers()
}
