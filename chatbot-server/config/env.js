// Loads .env, checks required variables and exposes typed app settings as `env`.
// The only file that reads process.env; everything else imports `env`.
// Imported by app.js, config/db.js, helpers/helper.js, helpers/messenger.js, middleware/verifyToken.js and services/*.
import dns from 'dns'
import dotenv from 'dotenv'

// Reads variables from the .env file into process.env.
dotenv.config({ quiet: true })

// Optional custom DNS servers (comma separated), e.g. when the default resolver cannot resolve MongoDB SRV records.
if (process.env.DNS_SERVERS) {
  dns.setServers(process.env.DNS_SERVERS.split(',').map((server) => server.trim()))
}

// In production the token-signing secret must be long enough to resist guessing (32+ characters, see .env.example).
if (process.env.NODE_ENV === 'production' && (process.env.JWT_SECRET || '').length < 32) {
  console.error('JWT_SECRET is too short for production: use at least 32 random characters.')
  process.exit(1)
}

// Stop the process early if a required variable is missing.
const required = ['MONGO_URI', 'JWT_SECRET']
const missing = required.filter((key) => !process.env[key])
if (missing.length) {
  console.error(`Missing environment variables: ${missing.join(', ')}. Copy .env.example to .env and fill them in.`)
  process.exit(1)
}

/**
 * Key that encrypts the saved Messenger secrets (32 bytes as 64 hex characters or base64), or null when not set.
 * Stops the process when it is set but is not 32 bytes long. Used in: this file (env.encryptionKey).
 */
const readEncryptionKey = (raw) => {
  if (!raw) return null
  const key = Buffer.from(raw, /^[0-9a-f]{64}$/i.test(raw) ? 'hex' : 'base64')
  if (key.length !== 32) {
    console.error('ENCRYPTION_KEY must be 32 bytes: 64 hex characters or base64 (see .env.example).')
    process.exit(1)
  }
  return key
}

/**
 * Rules of the sign-in cookie: SameSite (lax, strict or none) and Secure. "none" is needed when the web app and the API
 * are on different sites, and browsers only accept it together with Secure. Secure defaults to on in production and
 * with SameSite=none, and can be forced with COOKIE_SECURE=true|false. Stops the process on an unknown SameSite value.
 * Used in: this file (env.cookie).
 */
const readCookieRules = (isProduction) => {
  const sameSite = (process.env.COOKIE_SAMESITE || 'lax').toLowerCase()
  if (!['lax', 'strict', 'none'].includes(sameSite)) {
    console.error('COOKIE_SAMESITE must be lax, strict or none.')
    process.exit(1)
  }
  const forced = process.env.COOKIE_SECURE?.toLowerCase()
  const secure = sameSite === 'none' || (forced ? forced === 'true' : isProduction)
  return { sameSite, secure }
}

/**
 * A whole number of at least 1 from the environment variable `name`, else `fallback`. Used in: this file (env.rateLimit).
 */
const positiveInt = (name, fallback) => {
  const value = Number(process.env[name])
  return Number.isInteger(value) && value >= 1 ? value : fallback
}

/**
 * A whole number of 0 or more from the environment variable `name`, else `fallback`. Used in: this file (env.auditRetentionDays).
 */
const nonNegativeInt = (name, fallback) => {
  const value = Number(process.env[name])
  return process.env[name] !== undefined && process.env[name] !== '' && Number.isInteger(value) && value >= 0 ? value : fallback
}

/**
 * A whole number between `min` and `max` from the environment variable `name`, else `fallback` (also for a value outside
 * the range). Used in: this file (env.socket).
 */
const boundedInt = (name, fallback, min, max) => {
  const value = Number(process.env[name])
  return process.env[name] !== undefined && process.env[name] !== '' && Number.isInteger(value) && value >= min && value <= max ? value : fallback
}

/**
 * App settings read from environment variables (with defaults).
 * Used in: app.js (CORS origins, port, logging), helpers/helper.js (JWT signing),
 * middleware/verifyToken.js (JWT verify).
 */
export const env = {
  isProduction: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT) || 5000,
  // Allowed frontend origins (comma separated).
  clientUrls: (process.env.CLIENT_URL || 'http://localhost:5173').split(',').map((url) => url.trim()),
  jwtSecret: process.env.JWT_SECRET,
  // When true the login reply also carries the JWT as `data.token` and the web app sends it as "Authorization: Bearer", for a web app on another
  // site than the API where the browser blocks the sign-in cookie. TOKEN_IN_BODY=true|false decides; unset = on when COOKIE_SAMESITE=none (the
  // cross-site setup). Leave it off when both share one site: the httpOnly cookie is safer than a token a script can read.
  tokenInBody: process.env.TOKEN_IN_BODY ? process.env.TOKEN_IN_BODY.toLowerCase() === 'true' : (process.env.COOKIE_SAMESITE || '').toLowerCase() === 'none',
  // Country whose phone numbers agents may have (ISO code, default IN = India only). Empty = any country. Phone numbers are not verified by SMS.
  phoneCountry: (process.env.PHONE_COUNTRY ?? 'IN').trim().toUpperCase(),
  // Proxies between the internet and this server (Express `trust proxy`, a number of hops). 1 = one reverse proxy. Hosts with more hops (Render
  // puts its own proxy behind Cloudflare) need a higher number, otherwise the "client" address is a private proxy address and every
  // visitor shares one rate limit. Never set it higher than the real number of hops: a visitor could then fake their address.
  trustProxy: boundedInt('TRUST_PROXY', 1, 0, 5),
  // The browser's sign-in cookie. Used in: helpers/authCookie.js.
  cookie: readCookieRules(process.env.NODE_ENV === 'production'),
  // Encrypts the Messenger Page token and app secret in MongoDB. Used in: helpers/secretBox.js, app.js (startup warning).
  encryptionKey: readEncryptionKey(process.env.ENCRYPTION_KEY),
  // Life of the sign-in token of an admin or demo account. An agent's access token is short (below) and renewed with a refresh token.
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  // Life of an agent's access token (10 to 15 minutes is the usual range) and of the refresh token that renews it. Used in: services/sessionService.js.
  agentAccessExpiresIn: process.env.AGENT_ACCESS_TOKEN_EXPIRES_IN || '15m',
  // MFA_ENABLED=false switches the emailed sign-in code off for every account (for a server with no email set up yet). Anything else keeps it on.
  mfaEnabled: process.env.MFA_ENABLED !== 'false',
  refreshTokenDays: boundedInt('REFRESH_TOKEN_DAYS', 7, 1, 90),
  // How long a website visitor can come back to the same chat. Used in: helpers/helper.js (generateVisitorToken).
  visitorTokenExpiresIn: process.env.VISITOR_TOKEN_EXPIRES_IN || '30d',
  // Public HTTPS address of this server that Meta calls for Messenger webhooks.
  // Used in: services/channelService.js (webhook URL shown in Settings → Inboxes).
  publicServerUrl: (process.env.PUBLIC_SERVER_URL || '').replace(/\/+$/, ''),
  // Meta Graph API version. Used in: helpers/messenger.js.
  metaGraphVersion: process.env.META_GRAPH_VERSION || 'v23.0',
  // How often the Email inbox checks its mailbox for new mail, in seconds. Used in: services/emailService.js.
  emailPollSeconds: Math.max(10, Number(process.env.EMAIL_POLL_SECONDS) || 60),
  // Lets "Connect email" use a mail server on a private address (your own network). Off by default so the server cannot be
  // pointed at its own network. Used in: helpers/mailbox.js.
  allowPrivateMailHosts: process.env.ALLOW_PRIVATE_MAIL_HOSTS === 'true',
  // MongoDB connection string (required above). Used in: config/db.js.
  mongoUri: process.env.MONGO_URI,
  // Optional Redis. `url` empty = Redis off (in-memory state, one process only); `prefix` starts every key this app
  // writes, so several apps can share one Redis. Used in: config/redis.js, middleware/rateLimiter.js.
  redis: {
    url: process.env.REDIS_URL || null,
    prefix: process.env.REDIS_PREFIX || 'vartiq:',
  },
  // Socket.IO heartbeat for the dashboard connections: the server pings every `pingIntervalMs` and closes a connection that
  // has not answered within `pingTimeoutMs`, so an agent whose browser or network died shows offline within about
  // `pingIntervalMs + pingTimeoutMs` (20 s by default). Used in: socket/index.js (initSocket).
  socket: {
    pingIntervalMs: boundedInt('SOCKET_PING_INTERVAL_MS', 10000, 100, 120000),
    pingTimeoutMs: boundedInt('SOCKET_PING_TIMEOUT_MS', 10000, 100, 120000),
  },
  // Background jobs (queues/queue.js). Only used when Redis is on. `workersInApi`: the API process also runs the
  // workers (simplest setup, one process); set QUEUE_WORKERS_IN_API=false when worker.js runs as its own process.
  // `concurrency`: jobs each worker runs at once, per queue. Used in: queues/queue.js, app.js, worker.js.
  queue: {
    workersInApi: process.env.QUEUE_WORKERS_IN_API !== 'false',
    concurrency: {
      campaigns: positiveInt('WORKER_CONCURRENCY_CAMPAIGNS', 1),
      emails: positiveInt('WORKER_CONCURRENCY_EMAILS', 5),
    },
  },
  // How many days an audit-trail entry is kept (AUDIT_RETENTION_DAYS, default 365). Older entries are deleted by a timer in
  // this process; 0 keeps them for ever. Used in: services/auditService.js (prune), app.js (startAuditPrune).
  auditRetentionDays: nonNegativeInt('AUDIT_RETENTION_DAYS', 365),
  // Optional URL that alerts are posted to as { text } (Slack / Teams / Discord-compatible incoming webhook).
  // Used in: helpers/alerts.js.
  alertWebhookUrl: process.env.ALERT_WEBHOOK_URL || null,
  // Request limits (see middleware/rateLimiter.js for what each one covers). Used in: middleware/rateLimiter.js.
  rateLimit: {
    apiPerMinute: positiveInt('RATE_LIMIT_API_PER_MINUTE', 600),
    writesPerMinute: positiveInt('RATE_LIMIT_WRITES_PER_MINUTE', 120),
    heavyPerMinute: positiveInt('RATE_LIMIT_HEAVY_PER_MINUTE', 10),
    authPer15Minutes: positiveInt('RATE_LIMIT_AUTH_PER_15_MINUTES', 30),
    refreshesPer15Minutes: positiveInt('RATE_LIMIT_REFRESH_PER_15_MINUTES', 120),
    failedLoginsPer15Minutes: positiveInt('RATE_LIMIT_FAILED_LOGINS_PER_15_MINUTES', 10),
    resetEmailsPerHour: positiveInt('RATE_LIMIT_RESET_EMAILS_PER_HOUR', 5),
  },
  // SMS provider (Twilio) for mobile verification codes; `configured` is false when any detail is missing (codes are then printed in the
  // server log outside production, and refused in production). Used in: services/smsService.js.
  sms: {
    configured: Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM),
    accountSid: process.env.TWILIO_ACCOUNT_SID,
    authToken: process.env.TWILIO_AUTH_TOKEN,
    from: process.env.TWILIO_FROM,
    // SMS is sent to numbers of this country only (ISO code, "IN" = national SMS). Set SMS_COUNTRY= (empty) to allow every country.
    country: (process.env.SMS_COUNTRY ?? 'IN').trim().toUpperCase(),
  },
  // SMTP settings for invite / password-reset emails; `configured` is false when any login detail is missing
  // (codes are then printed in the terminal). Used in: helpers/helper.js.
  email: {
    // Email works with SMTP (EMAIL_HOST / USER / PASS) or with Brevo's HTTPS API (BREVO_API_KEY + a sender address), the one to use
    // where the host blocks SMTP ports (Render's free plan). The API wins when both are set.
    configured: Boolean(process.env.BREVO_API_KEY && (process.env.EMAIL_FROM || process.env.EMAIL_USER)) || Boolean(process.env.EMAIL_HOST && process.env.EMAIL_USER && process.env.EMAIL_PASS),
    apiKey: (process.env.BREVO_API_KEY || '').trim(),
    // Where a person's answer goes when it should not go to the sender address; optional.
    replyTo: (process.env.EMAIL_REPLY_TO || '').trim(),
    host: process.env.EMAIL_HOST,
    port: Number(process.env.EMAIL_PORT) || 465,
    user: process.env.EMAIL_USER,
    // Gmail shows App Passwords in groups of four; the spaces are not part of the password.
    pass: (process.env.EMAIL_PASS || '').replace(/\s+/g, ''),
    from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
  },
}
