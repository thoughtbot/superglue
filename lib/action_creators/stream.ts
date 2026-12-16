import { ThunkAction } from 'redux-thunk'
import { Action } from '@reduxjs/toolkit'
import { normalizeResponse } from '../utils'
import { appendToFragment, prependToFragment, updateFragment } from '../actions'
import {
  JSONMappable,
  RootState,
  ExtraArgument,
  StreamResponse,
} from '../types'
import { StreamMessage } from '../hooks/useStreamSource'

export type StreamThunk = ThunkAction<void, RootState, ExtraArgument, Action>
export type StreamHandleThunk = ThunkAction<
  void,
  RootState,
  ExtraArgument,
  Action
>

export interface StreamThunkOptions {
  saveAs?: string
}

/**
 * Stream thunk equivalent to StreamActions.prepend()
 * Prepends data to specified fragments, optionally saving as a new fragment
 */
export const streamPrepend = (
  fragments: string[],
  data: JSONMappable,
  options: StreamThunkOptions = {}
): StreamThunk => {
  return (dispatch) => {
    if (options.saveAs) {
      const { saveAs } = options
      dispatch(
        updateFragment({
          fragmentId: saveAs,
          data,
        })
      )

      fragments.forEach((fragmentId) => {
        dispatch(
          prependToFragment({
            fragmentId,
            data: {
              __id: saveAs,
            },
          })
        )
      })
    } else {
      fragments.forEach((fragmentId) => {
        dispatch(
          prependToFragment({
            fragmentId: fragmentId,
            data: data,
          })
        )
      })
    }
  }
}

/**
 * Stream thunk equivalent to StreamActions.append()
 * Appends data to specified fragments, optionally saving as a new fragment
 */
export const streamAppend = (
  fragments: string[],
  data: JSONMappable,
  options: StreamThunkOptions = {}
): StreamThunk => {
  return (dispatch) => {
    if (options.saveAs) {
      const { saveAs } = options
      dispatch(
        updateFragment({
          fragmentId: saveAs,
          data,
        })
      )

      fragments.forEach((fragmentId) => {
        dispatch(
          appendToFragment({
            fragmentId,
            data: {
              __id: saveAs,
            },
          })
        )
      })
    } else {
      fragments.forEach((fragmentId) => {
        dispatch(
          appendToFragment({
            fragmentId,
            data,
          })
        )
      })
    }
  }
}

/**
 * Stream thunk equivalent to StreamActions.update()
 * Updates data for a specific fragment
 */
export const streamUpdate = (
  fragment: string,
  data: JSONMappable
): StreamThunk => {
  return (dispatch) => {
    dispatch(
      updateFragment({
        fragmentId: fragment,
        data,
      })
    )
  }
}

export const handleStreamMessage = (rawMessage: string): StreamHandleThunk => {
  return (dispatch) => {
    const message = JSON.parse(rawMessage) as StreamMessage

    const { normalized: nextMessage, fragments } = normalizeResponse(message)

    Object.entries(fragments).forEach(([fragmentId, data]) => {
      dispatch(updateFragment({ fragmentId, data }))
    })

    if (nextMessage.action === 'handleStreamMessage') {
      if (nextMessage.handler === 'append') {
        dispatch(
          streamAppend(
            nextMessage.fragmentIds,
            nextMessage.data,
            nextMessage.options
          )
        )
      }

      if (nextMessage.handler === 'prepend') {
        dispatch(
          streamPrepend(
            nextMessage.fragmentIds,
            nextMessage.data,
            nextMessage.options
          )
        )
      }

      if (nextMessage.handler === 'update') {
        dispatch(streamUpdate(nextMessage.fragmentIds[0], nextMessage.data))
      }
    }
  }
}

export const handleStreamResponse = (
  response: StreamResponse
): StreamHandleThunk => {
  return (dispatch) => {
    const { normalized: nextResponse, fragments } = normalizeResponse(response)

    Object.entries(fragments).forEach(([fragmentId, data]) => {
      dispatch(updateFragment({ fragmentId, data }))
    })

    nextResponse.data.forEach((message) => {
      if (message.handler === 'append') {
        dispatch(
          streamAppend(message.fragmentIds, message.data, message.options)
        )
      }

      if (message.handler === 'prepend') {
        dispatch(
          streamPrepend(message.fragmentIds, message.data, message.options)
        )
      }

      if (message.handler === 'update') {
        dispatch(streamUpdate(message.fragmentIds[0], message.data))
      }
    })
  }
}
