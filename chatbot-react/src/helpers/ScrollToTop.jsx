// Scroll restoration on navigation: scrolls to the top, or to the #hash element if the URL has one.
// Imported by: App.jsx.
import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

/**
 * Invisible component (renders nothing) that resets scroll whenever the path or hash changes.
 * Used in: App.jsx (rendered once above the routes).
 */
export default function ScrollToTop() {
  const { pathname, hash } = useLocation()

  // On every path/hash change: scroll to top, or keep trying (up to ~2s) to scroll to the #hash target.
  useEffect(() => {
    if (!hash) {
      window.scrollTo(0, 0)
      return
    }

    // Lazy-loaded pages may not have rendered the anchor yet, so retry briefly.
    let attempts = 0
    const timer = setInterval(() => {
      const target = document.getElementById(hash.slice(1))
      attempts += 1
      if (target) target.scrollIntoView({ behavior: 'smooth' })
      if (target || attempts > 20) clearInterval(timer)
    }, 100)
    return () => clearInterval(timer)
  }, [pathname, hash])

  return null
}
