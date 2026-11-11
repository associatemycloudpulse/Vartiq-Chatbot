// Hooks that protect the API from repeated or stale requests:
// - useAsyncAction: one button action at a time (loading flag for the spinner / disabled state, errors toasted, flag reset
//   in `finally`), so repeated clicks run it once and the button always recovers after success or failure.
// - useLatestRequest: dispatches a read thunk and cancels the previous one (and, by default, the last one when the
//   component closes), so a slow old answer never overwrites a newer one and no request outlives its page.
// Imported by: the admin pages and dialogs with save / delete buttons, and the pages that load or reload lists.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useDispatch } from 'react-redux'
import { isAbortError } from 'services/errorHandler'
import { dismissToast, errorToast } from 'utils/toastMessage'

/**
 * Wraps an async `action` for a button. Returns `[run, busy]`: `run(...args)` calls `action(...args)` unless a call is
 * still running (checked on a ref, so even two clicks in the same moment start it once), hands what it throws (a server
 * message or a translation key) to `onError` (default: an error toast; a cancelled request is ignored) and resolves with
 * its result, or undefined when it was skipped or failed. An error toast from the previous attempt is dismissed when it
 * runs again, so a retry that works does not leave a stale error on screen (an `onError` that toasts returns the id
 * errorToast gives it). `busy` is false while idle, else `key(...args)` (default true), so a list can tell which row is
 * running: `busy === row.id`.
 * Used in: the forms and row actions of pages/admin/** (settings, team, campaigns, help center, profile, inbox, reports).
 */
export function useAsyncAction(action, { key, onError = errorToast } = {}) {
  const latest = useRef({ action, key, onError })
  const running = useRef(false)
  const mounted = useRef(false)
  // Id of the error toast the last failed attempt showed, dismissed when the action runs again.
  const lastError = useRef(null)
  const [busy, setBusy] = useState(false)

  // Always call the newest action (it may read fresh form state) without re-creating `run`.
  useEffect(() => {
    latest.current = { action, key, onError }
  })

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const run = useCallback(async (...args) => {
    if (running.current) return undefined
    running.current = true
    if (lastError.current) dismissToast(lastError.current)
    lastError.current = null
    setBusy(latest.current.key ? latest.current.key(...args) : true)
    try {
      return await latest.current.action(...args)
    } catch (error) {
      if (!isAbortError(error)) {
        const toastId = latest.current.onError(error)
        if (typeof toastId === 'string') lastError.current = toastId
      }
      return undefined
    } finally {
      running.current = false
      // A dialog that closes itself after saving is gone by now; only a mounted component is updated.
      if (mounted.current) setBusy(false)
    }
  }, [])

  return [run, busy]
}

/**
 * Returns `request(thunkAction)`: dispatches it after cancelling the request this hook started before, and gives back
 * the dispatched promise (`.unwrap()` it; a cancelled one throws an error that isAbortError in services/errorHandler
 * recognises). With `abortOnUnmount` (default) the last request is cancelled when the component closes too; pass false
 * for a list the store keeps for other pages (its slice ignores answers to replaced requests by requestId).
 * Used in: pages/admin/inbox/ConversationList.jsx, contacts/Contacts.jsx, campaigns/Campaigns.jsx, CampaignDetail.jsx,
 * AdSetFormModal.jsx, demoRequests/DemoRequests.jsx, reports/useInsights.js.
 */
export function useLatestRequest({ abortOnUnmount = true } = {}) {
  const dispatch = useDispatch()
  const current = useRef(null)

  useEffect(
    () => () => {
      if (abortOnUnmount) current.current?.abort()
    },
    [abortOnUnmount],
  )

  return useCallback(
    (thunkAction) => {
      current.current?.abort()
      const request = dispatch(thunkAction)
      current.current = request
      return request
    },
    [dispatch],
  )
}
