// useAutoRefresh: keeps a list page current without a refresh button. `refresh` runs every `ms` while the tab is visible, and
// once more when the tab is shown again or the connection returns. `refresh` should read quietly (no spinner, a failed read ignored,
// nothing replaced while the person is busy with a dialog), since it runs without the person asking.
// Used in: pages/admin/contacts/Contacts.jsx and pages/admin/campaigns/Campaigns.jsx (the Insights, Activity log and Demo requests
// pages have their own refresh).
import { useEffect, useRef } from 'react'

// Default pause between two reads (ms). Used in: this file (useAutoRefresh).
export const AUTO_REFRESH_MS = 30 * 1000

/**
 * Calls `refresh()` every `ms` while the tab is visible, and when the tab comes back or the browser goes online. The newest
 * `refresh` is always the one called, so it may read fresh state without restarting the timer.
 * Used in: pages/admin/contacts/Contacts.jsx and pages/admin/campaigns/Campaigns.jsx.
 */
export default function useAutoRefresh(refresh, ms = AUTO_REFRESH_MS) {
  const latest = useRef(refresh)
  useEffect(() => {
    latest.current = refresh
  })

  useEffect(() => {
    const run = () => {
      if (!document.hidden) latest.current()
    }
    const timer = setInterval(run, ms)
    document.addEventListener('visibilitychange', run)
    window.addEventListener('online', run)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', run)
      window.removeEventListener('online', run)
    }
  }, [ms])
}
