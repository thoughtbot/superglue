import React, { createContext } from 'react'
import {
  RootState,
  NavigationContextProps,
  NavigationOutletProps,
  AllPages,
} from '../types'
import { useSelector } from 'react-redux'

const NavigationContext = createContext<NavigationContextProps>(
  {} as NavigationContextProps
)

const notFound = (identifier: string | undefined): never => {
  let reminder = ''
  if (!identifier) {
    reminder =
      'Did you forget to add `json.componentIdentifier` in your application.json.props layout?'
  }

  const error = new Error(
    `Superglue Nav component was looking for ${identifier} but could not find it in your mapping. ${reminder}`
  )

  throw error
}

function NavigationOutlet({ mapping }: NavigationOutletProps) {
  const pages = useSelector<RootState, AllPages>((state) => state.pages)
  const currentPageKey = useSelector<RootState, string>(
    (state) => state.superglue.currentPageKey
  )
  const { componentIdentifier } = pages[currentPageKey]
  const Component = mapping[componentIdentifier]

  if (!Component) {
    notFound(componentIdentifier)
  }

  return <Component />
}

export { NavigationContext, NavigationOutlet }
