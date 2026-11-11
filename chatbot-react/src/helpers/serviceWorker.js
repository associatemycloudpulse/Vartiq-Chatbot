// Registers the service worker (public/sw.js) that makes the app installable and gives it an offline page. The worker stores no
// account data and no API answers (see the header of public/sw.js). Only production builds register it: in development a
// worker would only get in the way, so any old one is removed.
// Imported by: main.jsx.

// How long a tab may stay open before it asks the server again for a newer worker. Used in: this file (registerServiceWorker).
const RECHECK_MS = 60 * 60 * 1000

/**
 * In production: registers /sw.js after the page loaded (so it never slows the first paint), checks for a newer worker
 * now and whenever the tab becomes visible again after an hour or more. Otherwise (development, or a browser without service
 * workers): removes any worker an earlier run registered. Never throws: the app works the same without a worker.
 * `env` is for tests ({ production, nav, win }).
 * Used in: main.jsx (startup).
 */
export function registerServiceWorker({ production = import.meta.env.PROD, nav = navigator, win = window } = {}) {
  if (!nav || !('serviceWorker' in nav)) return
  if (!production) {
    nav.serviceWorker
      .getRegistrations?.()
      .then((registrations) => registrations.forEach((registration) => registration.unregister()))
      .catch(() => {})
    return
  }

  win.addEventListener('load', () => {
    nav.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then((registration) => {
        let checkedAt = Date.now()
        win.document?.addEventListener('visibilitychange', () => {
          if (win.document.visibilityState === 'visible' && Date.now() - checkedAt >= RECHECK_MS) {
            checkedAt = Date.now()
            registration.update().catch(() => {})
          }
        })
      })
      .catch((error) => console.warn('Service worker not registered:', error.message))
  })
}
