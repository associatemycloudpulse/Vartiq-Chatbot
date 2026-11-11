// Rate-limit middleware: a global per-IP ceiling for the whole API, a per-session limit for dashboard writes, a tighter
// per-session limit for heavy actions (exports, launches, calls to Meta / mail servers), stricter per-IP limits for auth
// endpoints and public forms, and per-email limits on the password-reset code.
// Counters live in Redis when REDIS_URL is set (shared by every server process, kept across restarts), else in memory.
// While Redis is unreachable each process counts in its own memory instead (RedisWithMemoryFallback), and a Redis error
// mid-request lets the request through (passOnStoreError): a Redis outage must never become an API outage.
// Limits can be tuned with the RATE_LIMIT_* variables (config/env.js, .env.example).
// Imported by app.js, routes/auth, campaign, channel, marketing, report, widget and workspace routers.
import crypto from 'crypto'
import rateLimit, { ipKeyGenerator, MemoryStore } from 'express-rate-limit'
import { RedisStore } from 'rate-limit-redis'
import { StatusCodes } from 'http-status-codes'
import { env } from '../config/env.js'
import { sharedRedis } from '../config/redis.js'
import { readAuthCookie } from '../helpers/authCookie.js'
import { count, EVENTS } from '../helpers/metrics.js'
import sendResponse from '../utils/sendResponse.js'

const MINUTE = 60 * 1000

/**
 * Counter store that uses Redis while it is connected and this process's memory while it is not, so the limits keep
 * working (per process) through a Redis outage instead of being dropped, and nothing is logged per request.
 * Used in: this file (storeFor).
 */
class RedisWithMemoryFallback {
  constructor(client, redisStore) {
    this.client = client
    this.redis = redisStore
    this.memory = new MemoryStore()
  }

  // Called once by express-rate-limit with the limiter's options (windowMs, ...).
  init(options) {
    this.redis.init(options)
    this.memory.init(options)
  }

  // The store to use for this call: Redis when its connection is ready, else memory.
  pick() {
    return this.client.status === 'ready' ? this.redis : this.memory
  }

  increment(key) {
    return this.pick().increment(key)
  }

  decrement(key) {
    return this.pick().decrement(key)
  }

  resetKey(key) {
    return this.pick().resetKey(key)
  }

  get(key) {
    return this.pick().get(key)
  }
}

/**
 * A Redis counter store (memory while Redis is down) for the limiter called `name` (each limiter needs its own key
 * prefix), or undefined when Redis is off, so express-rate-limit uses its in-memory store.
 * Used in: this file (limiter).
 */
const storeFor = (name) => {
  const client = sharedRedis()
  if (!client) return undefined
  const redisStore = new RedisStore({
    prefix: `${env.redis.prefix}rl:${name}:`,
    sendCommand: (command, ...args) => client.call(command, ...args),
  })
  // The store loads its Lua scripts as soon as it is created. If Redis is down then, that promise would reject with no
  // handler; the store loads the scripts again on the next request anyway, so the failure is only marked as handled.
  redisStore.incrementScriptSha.catch(() => {})
  redisStore.getScriptSha.catch(() => {})
  return new RedisWithMemoryFallback(client, redisStore)
}

/**
 * Builds an express-rate-limit middleware called `name` allowing `limit` requests per `windowMs`. Extra requests get a
 * 429 JSON reply with the i18n `message` (default 'common.too_many_requests') and `data.retryAfter` in seconds; the
 * RateLimit / RateLimit-Policy / Retry-After headers are set too. `options` can add a keyGenerator / skip rule
 * (default: one bucket per client IP).
 * Used in: this file (every exported limiter).
 */
const limiter = (name, windowMs, limit, { message = 'common.too_many_requests', ...options } = {}) => {
  const store = storeFor(name)
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    identifier: name,
    legacyHeaders: false,
    passOnStoreError: true,
    ...(store && { store }),
    // Called by express-rate-limit when the limit is hit: replies 429 in the standard JSON shape.
    handler: (req, res) => {
      const resetAt = req.rateLimit?.resetTime?.getTime() ?? Date.now() + windowMs
      const retryAfter = Math.max(1, Math.ceil((resetAt - Date.now()) / 1000))
      count(EVENTS.rateLimited, name)
      sendResponse(res, StatusCodes.TOO_MANY_REQUESTS, { retryAfter }, req.__(message))
    },
    ...options,
  })
}

/**
 * The sign-in token a request carries: a Bearer token, else the sign-in cookie (the React app), else null.
 * It is not verified yet at this point.
 * Used in: this file (sessionKey, writeLimiter).
 */
const requestToken = (req) => {
  const header = req.headers.authorization ?? ''
  if (header.startsWith('Bearer ')) return header.slice(7).trim()
  return readAuthCookie(req)
}

/**
 * SHA-256 of `value` as hex, so tokens and email addresses are never stored as limiter keys.
 * Used in: this file (sessionKey, emailKey).
 */
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')

/**
 * Bucket for a signed-in request: a hash of its token. The global limiters run before the token is verified, so the
 * user id inside it cannot be trusted yet — a forged token naming someone else would otherwise fill that person's
 * bucket; hashing the token gives each real session its own bucket and a forged one only fills its own. Falls back to
 * the IP. Used in: this file (writeLimiter, heavyLimiter).
 */
const sessionKey = (req) => {
  const token = requestToken(req)
  if (!token) return ipKeyGenerator(req.ip)
  return `session:${sha256(token)}`
}

/**
 * Bucket per email address of a password-reset request (mount after yupValidator, which trims and lowercases it).
 * Used in: this file (resetEmailLimiter, resetCodeLimiter).
 */
const emailKey = (req) => `email:${sha256(String(req.body?.email ?? ''))}`

// Read-only methods, which the write limiter ignores. Used in: this file (writeLimiter).
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

const { rateLimit: limits } = env

// 600 requests per minute per IP for the whole API — only stops floods; a busy office behind one IP stays well
// under it. Meta's webhooks (Messenger, Instagram, WhatsApp) are skipped (they arrive in bursts from Meta's servers).
// Used in: app.js (mounted on /v1 before the routers).
export const apiLimiter = limiter('api', MINUTE, limits.apiPerMinute, { skip: (req) => req.path.startsWith('/webhooks/') })
// 120 writes per minute per signed-in session, whether it sends a Bearer token or the sign-in cookie (replies, saves,
// deletes, status changes). Reads, socket traffic and signed-out requests (covered by the limiters below) are not
// counted. Used in: app.js (mounted on /v1).
export const writeLimiter = limiter('write', MINUTE, limits.writesPerMinute, {
  keyGenerator: sessionKey,
  skip: (req) => READ_METHODS.has(req.method) || !requestToken(req),
})
// 10 per minute per signed-in session, shared by every heavy action: actions that start a send to many contacts, build a
// large export, or call Meta / a mail server (connect a channel, create or sync WhatsApp templates). Counts reads too
// (the CSV export is a GET). Used in: routes/campaign, channel and report routers.
export const heavyLimiter = limiter('heavy', MINUTE, limits.heavyPerMinute, {
  keyGenerator: sessionKey,
  message: 'common.too_many_heavy_requests',
})
// 30 requests per 15 minutes per IP. Used in: routes/auth/authRouter.js (login, forgot-password, verify-reset-code,
// reset-password), routes/profile/profileRouter.js (change password), routes/workspace/workspaceRouter.js.
export const authLimiter = limiter('auth', 15 * MINUTE, limits.authPer15Minutes)
// 120 token renewals per 15 minutes per IP (one agent renews about once in 15 minutes; many agents may share an office address).
// Used in: routes/auth/authRouter.js (refresh).
export const refreshLimiter = limiter('refresh', 15 * MINUTE, limits.refreshesPer15Minutes)
// 10 FAILED sign-ins per 15 minutes per email address, whatever IP they come from (a successful sign-in is not counted): the IP limit above
// cannot stop one account from being guessed from many addresses, or from behind a proxy that hides the real address. Mount after
// yupValidator, which lowercases the email. Used in: routes/auth/authRouter.js (admin, agent and customer sign-in).
export const failedLoginLimiter = limiter('failed-login', 15 * MINUTE, limits.failedLoginsPer15Minutes, {
  keyGenerator: emailKey,
  skipSuccessfulRequests: true,
  message: 'auth.too_many_login_attempts',
})
// 5 reset-code emails per hour per email address, whatever IP asks: stops anyone from flooding one inbox with codes
// from many addresses (the IP limit above cannot). Used in: routes/auth/authRouter.js (forgot-password).
export const resetEmailLimiter = limiter('reset-email', 60 * MINUTE, limits.resetEmailsPerHour, {
  keyGenerator: emailKey,
  message: 'auth.too_many_reset_emails',
})
// 20 code checks per 15 minutes per email address, whatever IP sends them. Each code is also cleared after a few wrong
// tries (services/authService.js checkResetCode); this caps guessing across IPs and fresh codes.
// Used in: routes/auth/authRouter.js (verify-reset-code, reset-password).
export const resetCodeLimiter = limiter('reset-code', 15 * MINUTE, 20, { keyGenerator: emailKey })
// 20 requests per minute. Used in: routes/marketing/marketingRouter.js (demo-request form), routes/widget/widgetRouter.js (start chat).
export const publicFormLimiter = limiter('public-form', MINUTE, 20)
// 60 requests per minute. Used in: routes/widget/widgetRouter.js (load chat and send messages).
export const widgetChatLimiter = limiter('widget-chat', MINUTE, 60)
