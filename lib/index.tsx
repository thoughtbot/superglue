import { urlToPageKey } from './utils'

export { createApp } from './navigators/standalone'
export { NavigationOutlet, NavigationContext } from './components/Navigation'
export { NavigationProvider } from './navigators/standalone/NavigationProvider'
export { webVisit, webRemote } from './action_creators/web'
export { SuperglueResponseError } from './utils/request'
export { ContentValidationError } from './utils/validation'
export * from './types'
export * from './navigators/standalone/types'
export { getIn } from './utils/immutability'
export { urlToPageKey }
export * from './hooks'
export { unproxy } from './hooks/useContent'

if (process.env.NODE_ENV !== 'production') {
  console.info(
    '%cSuperglue Development Mode: ' +
      'Remember to build for production before deploying.',
    'font-weight:bold'
  )
}
