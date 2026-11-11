// Factory for API thunks: wraps createAsyncThunk with shared response unwrapping and error handling. `request` gets the
// thunk API, whose `signal` the read thunks pass to axios, so `dispatch(thunk()).abort()` cancels the HTTP request too.
// Imported by: store/thunks/authThunk.js, homeThunk.js, conversationThunk.js, contactThunk.js, helpCenterThunk.js.
import { createAsyncThunk } from '@reduxjs/toolkit'
import { getErrorMessage, isAbortError } from 'services/errorHandler'

/**
 * Creates an async thunk that runs `request(payload, thunkApi)`, returns `res.data.data` on success,
 * and rejects with a readable message (getErrorMessage) on failure so components can toast it. A cancelled request is
 * rethrown as it is, so the thunk ends as aborted (meta.aborted) and unwrap() throws an AbortError instead of a message.
 * `options` go to createAsyncThunk; `condition(payload, { getState })` returning false skips the request (used to ignore a
 * load that is already running).
 * Used in: every thunk in store/thunks/*Thunk.js.
 */
export const createApiThunk = (type, request, options) =>
  createAsyncThunk(
    type,
    async (payload, thunkApi) => {
      try {
        const res = await request(payload, thunkApi)
        return res.data.data
      } catch (err) {
        if (isAbortError(err)) throw err
        return thunkApi.rejectWithValue(getErrorMessage(err))
      }
    },
    options,
  )
