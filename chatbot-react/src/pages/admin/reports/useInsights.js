// Loads the Insights numbers for a date range and, while "Live" is on, keeps them fresh without the person doing anything:
// every 30 seconds, when the browser tab comes back or the connection returns, and a few seconds after the inbox gets a live
// push (a new message, a resolved chat ...). A refresh in the background keeps the numbers on screen (no spinner, no flicker);
// only a new range dims them while it loads.
// Used in: pages/admin/reports/Reports.jsx.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSelector } from 'react-redux'
import { useLatestRequest } from 'helpers/asyncAction'
import { localDayKey } from 'helpers/formatTime'
import { isAbortError } from 'services/errorHandler'
import { fetchInsights } from 'store/thunks/reportThunk'
import { errorToast } from 'utils/toastMessage'

// How often the numbers are read again while the tab is visible. Used in: this file (interval).
const REFRESH_MS = 30 * 1000
// A live push of the inbox is followed by one refresh after this pause, so a burst of messages causes one request. Used in: this file.
const PUSH_DELAY_MS = 3 * 1000
// Coming back to the tab refreshes only when the numbers are older than this. Used in: this file (visibility handler).
const STALE_MS = 10 * 1000

/**
 * { from, to } (day keys) of the last `days` days, today included.
 * Used in: this file (load) and pages/admin/reports/Reports.jsx (preset buttons, first range).
 */
export const presetRange = (days) => ({ from: localDayKey(-(days - 1)), to: localDayKey(0) })

/**
 * Insights for `range` ({ from, to }). `days` is the length of a preset range (7, 30, 90) and null for a custom one: a preset
 * always ends today, so it is worked out again at every refresh and the page follows midnight. `live` turns the automatic
 * refresh on or off.
 * Returns { report, loading, refreshing, failed, updatedAt, reload }: `loading` while a new range loads, `refreshing` during a
 * background refresh, `failed` when the last background refresh did not reach the server (the numbers shown are then older),
 * `updatedAt` (ms) when the shown numbers were worked out, `reload()` to refresh by hand.
 * Used in: pages/admin/reports/Reports.jsx.
 */
export default function useInsights({ range, days, live }) {
  // The inbox overview object changes after every live push (layouts/AdminLayout.jsx reads it again), so it is the signal.
  const overview = useSelector((store) => store.conversation.overview)
  const [state, setState] = useState({ report: null, loading: true, refreshing: false, failed: false, updatedAt: 0 })
  // Only the newest request may update the page, whatever order the answers come back in; starting a new one cancels
  // the one still on its way, and leaving the page cancels the last one.
  const latest = useRef(0)
  const request = useLatestRequest()
  // When the numbers on screen were worked out, for the "coming back to the tab" check (kept in a ref so that check needs no re-render).
  const shownAt = useRef(0)

  const load = useCallback(
    async ({ silent = false } = {}) => {
      const id = ++latest.current
      const wanted = days ? presetRange(days) : range
      setState((current) => (silent ? { ...current, refreshing: true } : { ...current, loading: true }))
      try {
        const report = await request(fetchInsights(wanted)).unwrap()
        if (id !== latest.current) return
        shownAt.current = report.generatedAt ?? Date.now()
        setState({ report, loading: false, refreshing: false, failed: false, updatedAt: shownAt.current })
      } catch (message) {
        if (id !== latest.current || isAbortError(message)) return
        // A background refresh that fails stays quiet (the numbers shown are still real, just older); a new range says why.
        if (!silent) errorToast(message)
        setState((current) => ({ ...current, loading: false, refreshing: false, failed: silent }))
      }
    },
    [request, range, days],
  )

  // A new range (or the first load).
  useEffect(() => {
    load()
  }, [load])

  // Every 30 seconds while the tab is visible.
  useEffect(() => {
    if (!live) return undefined
    const timer = setInterval(() => {
      if (!document.hidden) load({ silent: true })
    }, REFRESH_MS)
    return () => clearInterval(timer)
  }, [live, load])

  // Back on the tab, or back online: catch up at once when the numbers are old.
  useEffect(() => {
    if (!live) return undefined
    const catchUp = () => {
      if (!document.hidden && Date.now() - shownAt.current > STALE_MS) load({ silent: true })
    }
    document.addEventListener('visibilitychange', catchUp)
    window.addEventListener('online', catchUp)
    return () => {
      document.removeEventListener('visibilitychange', catchUp)
      window.removeEventListener('online', catchUp)
    }
  }, [live, load])

  // A live push of the inbox: refresh once, a moment later. The overview that was there when the page opened is not a push.
  const seen = useRef(overview)
  useEffect(() => {
    if (!live || overview === seen.current) return undefined
    seen.current = overview
    const timer = setTimeout(() => load({ silent: true }), PUSH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [live, overview, load])

  const reload = useCallback(() => load({ silent: true }), [load])
  return { ...state, reload }
}
