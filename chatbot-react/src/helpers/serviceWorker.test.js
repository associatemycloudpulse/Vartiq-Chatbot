// Tests for the installable-app files: the service worker (public/sw.js) must cache nothing that belongs to a signed-in person,
// update cleanly, and fall back to the offline page; the manifest and its icons must be real and complete; and the
// registration helper must only register in production. Run with `npm test`.
import { readFileSync, statSync } from 'node:fs'
import { describe, expect, test, vi } from 'vitest'
import { registerServiceWorker } from './serviceWorker'

const publicFile = (name) => new URL(`../../public/${name}`, import.meta.url)
const swSource = readFileSync(publicFile('sw.js'), 'utf8')

const ORIGIN = 'https://app.example'

/** A response stand-in that is recognisable by its label. */
const response = (label) => ({ label })

/**
 * Runs public/sw.js against a fake worker scope and returns what it did. \`network\` answers fetch(); \`stored\` is what the
 * caches already hold, as { cacheName: { path: label } }; every write to a cache is recorded in \`writes\`.
 */
const run = ({ network = async (request) => response(`network:${request.url}`), stored = {} } = {}) => {
  const listeners = {}
  const caches = new Map(Object.entries(stored).map(([name, files]) => [name, new Map(Object.entries(files))]))
  const writes = []
  const cacheApi = {
    open: async (name) => {
      if (!caches.has(name)) caches.set(name, new Map())
      const files = caches.get(name)
      return {
        addAll: async (paths) => {
          for (const path of paths) {
            writes.push(path)
            files.set(path, response(`cached:${path}`))
          }
        },
        put: async (request) => {
          writes.push(`PUT ${request.url ?? request}`)
        },
        add: async (request) => {
          writes.push(`ADD ${request.url ?? request}`)
        },
      }
    },
    keys: async () => [...caches.keys()],
    delete: async (name) => caches.delete(name),
    match: async (request) => {
      const path = new URL(typeof request === 'string' ? request : request.url, ORIGIN).pathname
      for (const files of caches.values()) if (files.has(path)) return files.get(path)
      return undefined
    },
  }
  const scope = {
    location: { origin: ORIGIN },
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(async () => {}) },
    addEventListener: (type, handler) => {
      listeners[type] = handler
    },
  }
  new Function('self', 'caches', 'fetch', swSource)(scope, cacheApi, network)

  /** Fires an install / activate event and waits for what it asked the browser to wait for. */
  const lifecycle = async (type) => {
    let pending
    await listeners[type]({ waitUntil: (promise) => (pending = promise) })
    await pending
  }
  /** Fires a fetch event; returns { handled, answer } (handled = the worker took the request). */
  const fetchEvent = async (request) => {
    let answer
    let handled = false
    listeners.fetch({
      request: { method: 'GET', mode: 'cors', ...request },
      respondWith: (promise) => {
        handled = true
        answer = promise
      },
    })
    return { handled, answer: handled ? await answer : undefined }
  }
  return { scope, caches, writes, lifecycle, fetchEvent }
}

describe('install and update', () => {
  test('stores only the fixed public files, and takes over at once', async () => {
    const worker = run()
    await worker.lifecycle('install')
    expect(worker.writes).toEqual(['/offline.html', '/favicon.svg', '/icons/icon-192.avif', '/icons/icon-512.avif', '/icons/icon-maskable-512.avif', '/icons/apple-touch-icon.avif'])
    expect(worker.scope.skipWaiting).toHaveBeenCalled()
  })

  test('deletes the caches of older versions and keeps the current one; foreign caches are left alone', async () => {
    const stamp = swSource.match(/const BUILD_ID = '([^']*)'/)[1]
    const worker = run({ stored: { 'vartiq-shell-old1': {}, 'vartiq-shell-old2': {}, [`vartiq-shell-${stamp}`]: {}, 'other-app-cache': {} } })
    await worker.lifecycle('activate')
    expect([...worker.caches.keys()].sort()).toEqual([`vartiq-shell-${stamp}`, 'other-app-cache'].sort())
    expect(worker.scope.clients.claim).toHaveBeenCalled()
  })

  test('the build id placeholder is in the source, so every build can be stamped', () => {
    expect(swSource).toContain("const BUILD_ID = '__BUILD_ID__'")
  })
})

describe('what is never touched', () => {
  const untouched = [
    ['a data-changing request', { method: 'POST', url: `${ORIGIN}/anything` }],
    ['the API on another origin', { url: 'https://api.example/v1/conversations/list' }],
    ['the API on this origin behind a proxy', { url: `${ORIGIN}/v1/conversations/list` }],
    ['the API root on this origin', { url: `${ORIGIN}/v1` }],
    ['Socket.IO', { url: `${ORIGIN}/socket.io/?EIO=4&transport=polling` }],
    ['a health check', { url: `${ORIGIN}/health/ready` }],
    ['a script', { url: `${ORIGIN}/assets/Team.js` }],
    ['a stylesheet', { url: `${ORIGIN}/assets/index.css` }],
    ['a font from another origin', { url: 'https://fonts.gstatic.com/s/inter.woff2' }],
  ]
  test.each(untouched)('%s is left to the browser', async (name, request) => {
    const worker = run()
    expect((await worker.fetchEvent(request)).handled).toBe(false)
  })
})

describe('pages', () => {
  test('a page comes from the network and is never stored', async () => {
    const worker = run()
    await worker.lifecycle('install')
    worker.writes.length = 0
    const { handled, answer } = await worker.fetchEvent({ url: `${ORIGIN}/admin/inbox`, mode: 'navigate' })
    expect(handled).toBe(true)
    expect(answer).toEqual(response(`network:${ORIGIN}/admin/inbox`))
    expect(worker.writes).toEqual([])
  })

  test('with no connection the offline page is shown instead, and still nothing is stored', async () => {
    const worker = run({ network: async () => Promise.reject(new TypeError('Failed to fetch')) })
    await worker.lifecycle('install')
    worker.writes.length = 0
    const { answer } = await worker.fetchEvent({ url: `${ORIGIN}/admin/inbox`, mode: 'navigate' })
    expect(answer).toEqual(response('cached:/offline.html'))
    expect(worker.writes).toEqual([])
  })
})

describe('static files', () => {
  test('an icon is served from the cache, and fetched when it is not there yet', async () => {
    const worker = run()
    await worker.lifecycle('install')
    expect((await worker.fetchEvent({ url: `${ORIGIN}/icons/icon-192.avif` })).answer).toEqual(response('cached:/icons/icon-192.avif'))
    const empty = run()
    expect((await empty.fetchEvent({ url: `${ORIGIN}/icons/icon-192.avif` })).answer).toEqual(response(`network:${ORIGIN}/icons/icon-192.avif`))
  })
})

describe('no private data can reach the cache', () => {
  test('the worker never writes a request or a response to a cache: only addAll() of its fixed list', () => {
    expect(swSource).not.toMatch(/\.put\(|\.add\(|cache\.match\(request\)\s*\.then\(.*put/)
    expect(swSource.match(/addAll\(/g)).toHaveLength(1)
  })

  test('every stored file is a public static file', () => {
    const list = swSource.match(/const STATIC_FILES = \[([^\]]*)\]/)[1]
    const files = [...list.matchAll(/'([^']+)'/g)].map((match) => match[1]).concat(['/offline.html'])
    for (const file of files) expect(file === '/offline.html' || file === '/favicon.svg' || file.startsWith('/icons/')).toBe(true)
  })
})

describe('manifest', () => {
  const manifest = JSON.parse(readFileSync(publicFile('manifest.webmanifest'), 'utf8'))

  test('has what installing needs', () => {
    expect(manifest.name).toBe('Vartiq')
    expect(manifest.short_name).toBeTruthy()
    expect(manifest.display).toBe('standalone')
    expect(manifest.start_url).toBe('/dashboard')
    expect(manifest.scope).toBe('/')
    expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i)
    expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/i)
  })

  test('starts on a page that works signed in and signed out (signed-in people are sent to their own home)', () => {
    const routes = readFileSync(new URL('../routes/url.js', import.meta.url), 'utf8')
    expect(routes).toContain(`loginOptions: '${manifest.start_url}'`)
  })

  test('lists 192, 512 and maskable icons that exist and are really AVIFs of that size', () => {
    const purposes = manifest.icons.map((icon) => `${icon.sizes}:${icon.purpose}`)
    expect(purposes).toEqual(expect.arrayContaining(['192x192:any', '512x512:any', '512x512:maskable']))
    for (const icon of manifest.icons) {
      const bytes = readFileSync(publicFile(icon.src.slice(1)))
      // AVIF starts with an "ftypavif" box; the image size sits in the "ispe" box (version/flags, width, height).
      expect(bytes.subarray(4, 12).toString()).toBe('ftypavif')
      const ispe = bytes.indexOf('ispe') + 8
      const [width, height] = icon.sizes.split('x').map(Number)
      expect([bytes.readUInt32BE(ispe), bytes.readUInt32BE(ispe + 4)]).toEqual([width, height])
    }
  })

  test('its shortcut and the offline page point at files that exist', () => {
    for (const shortcut of manifest.shortcuts) for (const icon of shortcut.icons) expect(statSync(publicFile(icon.src.slice(1))).isFile()).toBe(true)
    expect(statSync(publicFile('offline.html')).isFile()).toBe(true)
  })

  test('index.html links the manifest and the iOS icon', () => {
    const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"')
    expect(html).toContain('rel="apple-touch-icon" href="/icons/apple-touch-icon.avif"')
  })
})

describe('registerServiceWorker', () => {
  const fakeEnv = () => {
    const handlers = {}
    const registration = { update: vi.fn(async () => {}) }
    const serviceWorker = {
      register: vi.fn(async () => registration),
      getRegistrations: vi.fn(async () => [{ unregister: vi.fn() }, { unregister: vi.fn() }]),
    }
    const doc = { visibilityState: 'visible', addEventListener: vi.fn((type, handler) => (handlers.visibility = handler)) }
    const win = { document: doc, addEventListener: vi.fn((type, handler) => (handlers[type] = handler)) }
    return { nav: { serviceWorker }, win, handlers, serviceWorker, registration, doc }
  }

  test('registers /sw.js after the page loaded, in production', async () => {
    const env = fakeEnv()
    registerServiceWorker({ production: true, nav: env.nav, win: env.win })
    expect(env.serviceWorker.register).not.toHaveBeenCalled()
    env.handlers.load()
    await Promise.resolve()
    expect(env.serviceWorker.register).toHaveBeenCalledWith('/sw.js', { scope: '/', updateViaCache: 'none' })
  })

  test('in development it registers nothing and removes any worker an earlier run left', async () => {
    const env = fakeEnv()
    registerServiceWorker({ production: false, nav: env.nav, win: env.win })
    await Promise.resolve()
    expect(env.serviceWorker.register).not.toHaveBeenCalled()
    expect(env.serviceWorker.getRegistrations).toHaveBeenCalled()
  })

  test('does nothing, and does not fail, in a browser without service workers', () => {
    expect(() => registerServiceWorker({ production: true, nav: {}, win: {} })).not.toThrow()
  })

  test('asks for a newer worker when the tab comes back after an hour, not before', async () => {
    vi.useFakeTimers()
    const env = fakeEnv()
    registerServiceWorker({ production: true, nav: env.nav, win: env.win })
    env.handlers.load()
    await vi.advanceTimersByTimeAsync(0)
    env.handlers.visibility()
    expect(env.registration.update).not.toHaveBeenCalled()
    vi.advanceTimersByTime(61 * 60 * 1000)
    env.handlers.visibility()
    expect(env.registration.update).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
})
