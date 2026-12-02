// Vartiq service worker. It makes the app installable and shows a friendly page when there is no connection. It is
// deliberately small and caches NOTHING that belongs to a signed-in person:
//   - only a few fixed static files are stored (the offline page and the app icons), all public and identical for everyone;
//   - pages, scripts, styles, API answers, Socket.IO traffic and anything from another origin (the API server, fonts) are
//     never stored: they always come from the network, so there is no stale app after a deploy and no private data on disk;
//   - a page that cannot be reached falls back to /offline.html (nothing is saved from the failed or the successful load).
// Update behaviour: `__BUILD_ID__` is replaced at build time (vite.config.js), so every deploy changes this file; the browser
// installs the new worker, which takes over at once (skipWaiting + clients.claim) and deletes the old cache. Registered by
// src/helpers/serviceWorker.js, production builds only. Served from the site root with "Cache-Control: no-cache" (README).

const BUILD_ID = '__BUILD_ID__'
const CACHE_PREFIX = 'vartiq-shell-'
const CACHE = `${CACHE_PREFIX}${BUILD_ID}`
const OFFLINE_URL = '/offline.html'

// The only files this worker ever stores. Public and the same for every visitor.
const STATIC_FILES = [OFFLINE_URL, '/favicon.svg', '/icons/icon-192.avif', '/icons/icon-512.avif', '/icons/icon-maskable-512.avif', '/icons/apple-touch-icon.avif']

// Paths that are never touched, even when the API is served from this origin behind a proxy.
const NEVER_HANDLE = ['/v1/', '/socket.io/', '/health']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(STATIC_FILES))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      // Every cache of an older version goes; only this version's cache stays.
      .then((names) => Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  // Anything that changes data, and anything from another origin (the API server, fonts), is left to the browser.
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (NEVER_HANDLE.some((prefix) => url.pathname === prefix.replace(/\/$/, '') || url.pathname.startsWith(prefix))) return

  // A page: always from the network; only when the network fails, the offline page. The response is not stored.
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_URL)))
    return
  }

  // A fixed static file (the icons, the offline page's picture): from the cache, which holds this version's copy.
  if (STATIC_FILES.includes(url.pathname)) {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request)))
  }
  // Everything else (scripts, styles, data) is not handled: the browser fetches it as usual.
})
