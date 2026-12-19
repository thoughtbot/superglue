import { GraftResponse, SaveResponse } from '../types'

export function isGraft(page: GraftResponse | SaveResponse): boolean {
  return 'action' in page && page.action === 'graft'
}

export function extractNodeAndPath(page: GraftResponse): {
  node: unknown
  pathToNode: string
} {
  const { data: node, action, path: pathToNode } = page

  if (action === 'graft') {
    return { node, pathToNode }
  } else {
    const errMsg =
      'Expected page to be a graft response rendered from node filtering.'
    throw new Error(errMsg)
  }
}
