// useCustomerData: loads one read-only sample-data thunk of the customer dashboard into local state (nothing goes into the shared store, so
// the customer pages never touch the admin / agent data). Returns { data, error, reload }; a cancelled request is ignored.
// Imported by pages/customer/*.
import { useCallback, useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'
import { isAbortError } from 'services/errorHandler'

/**
 * Runs `thunk(arg)` on mount and whenever `arg` changes; `reload()` runs it again.
 * Used in: CustomerDashboard.jsx, CustomerInbox.jsx, CustomerInsights.jsx.
 */
export default function useCustomerData(thunk, arg) {
  const dispatch = useDispatch()
  const [state, setState] = useState({ data: null, error: '' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (arg === null) return undefined
    const request = dispatch(thunk(arg))
    request
      .unwrap()
      .then((data) => setState({ data, error: '' }))
      .catch((error) => {
        if (!isAbortError(error)) setState({ data: null, error: String(error) })
      })
    return () => request.abort()
  }, [dispatch, thunk, arg, attempt])

  const reload = useCallback(() => setAttempt((count) => count + 1), [])
  return { ...state, reload }
}
