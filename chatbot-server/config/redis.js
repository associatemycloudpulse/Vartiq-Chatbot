// Redis connections (ioredis). Redis is optional: when REDIS_URL is not set, sharedRedis() returns null and every caller
// keeps its state in memory, which is correct for the single-process setup (ecosystem.config.cjs, README "One process").
// Set REDIS_URL so the rate-limit counters (middleware/rateLimiter.js) survive restarts and are shared by every server
// process; the background-job queues (queues/queue.js) and the Socket.IO adapter / emitter (socket/index.js) use it too.
// Imported by middleware/rateLimiter.js, queues/queue.js, socket/index.js and app.js (closeRedis on shutdown).
import Redis from 'ioredis'
import { env } from './env.js'

/**
 * Opens a Redis connection named `name` (shown by CLIENT LIST), or returns null when REDIS_URL is not set.
 * `options` are passed to ioredis. A connection problem is logged once per distinct message, not on every reconnect try.
 * Used in: this file (sharedRedis).
 */
export const createRedis = (name, options = {}) => {
  if (!env.redis.url) return null
  const client = new Redis(env.redis.url, { connectionName: `vartiq-${name}`, ...options })
  let lastError = null
  client.on('error', (err) => {
    if (err.message === lastError) return
    lastError = err.message
    console.error(`[redis:${name}] ${err.message}`)
  })
  client.on('ready', () => {
    if (lastError) console.log(`[redis:${name}] connected again`)
    lastError = null
  })
  return client
}

// The app's shared connection, created on first use; undefined = not created yet, null = Redis is off.
let shared

/**
 * The shared connection for short commands (rate-limit counters), or null when Redis is off. While Redis is not
 * connected a command fails at once instead of queueing for the reconnect, so a request is never held up by it (the
 * limiters then let it through); ioredis keeps reconnecting in the background.
 * Used in: middleware/rateLimiter.js.
 */
export const sharedRedis = () => {
  if (shared === undefined) shared = createRedis('app', { enableOfflineQueue: false, maxRetriesPerRequest: 1 })
  return shared
}

/**
 * Closes the shared connection, if one was opened. Used in: app.js (shutdown).
 */
export const closeRedis = async () => {
  if (shared) await shared.quit().catch(() => shared.disconnect())
}
