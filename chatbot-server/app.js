// Entry point of the API server (`npm start` / `npm run dev`): sets up Express middleware, i18n and /v1 routes,
// attaches Socket.IO for live chat, connects to MongoDB and starts listening.
// Not imported by any other file.
import { env } from './config/env.js'
import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import http from 'http'
import i18n from 'i18n'
import morgan from 'morgan'
import path from 'path'
import { fileURLToPath } from 'url'
import { StatusCodes } from 'http-status-codes'
import { assertTransactionsSupported, connectDB, disconnectDB } from './config/db.js'
import { closeRedis, sharedRedis } from './config/redis.js'
import { closeQueues, queuesEnabled, startWorkers } from './queues/queue.js'
import helper from './helpers/helper.js'
import { isAllowedOrigin } from './helpers/origin.js'
import mongoose from 'mongoose'
import { startAlerts } from './helpers/alerts.js'
import { auditService } from './services/auditService.js'
import { requestMetrics } from './helpers/metrics.js'
import { watchQueueEvents } from './queues/monitor.js'
import { errorHandler, notFound, redactSecrets } from './middleware/errorHandler.js'
import { apiLimiter, writeLimiter } from './middleware/rateLimiter.js'
import requestTimeout from './middleware/requestTimeout.js'
import sendResponse from './utils/sendResponse.js'
import { startReassign } from './services/assignmentService.js'
import { startSnoozeWatcher } from './services/snoozeService.js'
import { startAutoResolve } from './services/autoResolveService.js'
import { startCampaignScheduler } from './services/campaignService.js'
import { startEmailPoller } from './services/emailService.js'
import { encryptStoredSecrets } from './services/channelService.js'
import { helpCenterService } from './services/helpCenterService.js'
import { workspaceService } from './services/workspaceService.js'
import { closeSocket, dropSocketConnections, initSocket } from './socket/index.js'

import CampaignDelivery from './models/campaignDelivery.model.js'
import Contact from './models/contact.model.js'
import User from './models/user.model.js'
import IdempotencyKey from './models/idempotencyKey.model.js'
import Message from './models/message.model.js'
import apiRouters from './routes/index.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Translations for response messages (req.__('key')) are loaded from locales/*.json.
i18n.configure({
  locales: ['en'],
  directory: path.join(__dirname, 'locales'),
  defaultLocale: 'en',
  objectNotation: true,
  updateFiles: false,
})

const app = express()

app.disable('x-powered-by')
// How many proxies sit in front of this server (config/env.js, TRUST_PROXY): the client's address (rate limits, audit trail) is read from
// X-Forwarded-For counting that many hops from the right, so a visitor cannot choose it by sending their own header.
app.set('trust proxy', env.trustProxy)
// Dynamic JSON APIs must not use ETags — identical bodies would return 304 and skip fresh data.
app.set('etag', false)
// Times every request and counts it by status (helpers/metrics.js, read by GET /v1/system/metrics).
app.use(requestMetrics)
app.use(helmet())
app.use(
  cors({
    // Called by cors for each request to allow or block the caller's origin.
    origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
    // The browser sends the sign-in cookie only when the API allows credentials for the page's origin.
    credentials: true,
  }),
)
// Keep browser/proxy caches from reusing admin/inbox API responses.
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  res.setHeader('Pragma', 'no-cache')
  res.setHeader('Expires', '0')
  next()
})
app.use(i18n.init)
// Switches the response language when the client sends a supported `language` header; otherwise answers in the
// workspace language chosen in Settings → General (services/workspaceService.js).
app.use((req, res, next) => {
  const lang = req.headers.language
  if (lang && i18n.getLocales().includes(lang)) req.setLocale(lang)
  else req.setLocale(workspaceService.language())
  next()
})
// The raw body is kept so Messenger webhook signatures (HMAC of the exact bytes) can be checked.
app.use(express.json({ limit: '100kb', verify: (req, res, buffer) => (req.rawBody = buffer) }))
app.use(express.urlencoded({ extended: true, limit: '100kb' }))
app.use(morgan(env.isProduction ? 'combined' : 'dev'))

// GET /health (public): simple liveness check for uptime monitors.
app.get('/health', (req, res) => sendResponse(res, StatusCodes.OK, { status: 'ok' }, 'Vartiq API is running.'))
// GET /health/ready (public): readiness for a load balancer — 503 while MongoDB is not connected. Redis is reported but
// does not fail the check: without it the API still works (memory rate limits, jobs run in-process).
app.get('/health/ready', (req, res) => {
  const mongo = mongoose.connection.readyState === 1 ? 'up' : 'down'
  const redis = env.redis.url ? (sharedRedis()?.status === 'ready' ? 'up' : 'down') : 'off'
  const ready = mongo === 'up'
  sendResponse(res, ready ? StatusCodes.OK : StatusCodes.SERVICE_UNAVAILABLE, { mongo, redis }, ready ? 'Ready.' : 'Not ready.')
})

// All API routes live under /v1 (see routes/*), behind a 30-second response deadline, a per-IP ceiling and a
// per-session limit on writes (middleware/requestTimeout.js, middleware/rateLimiter.js).
app.use(
  '/v1',
  requestTimeout(30 * 1000),
  apiLimiter,
  writeLimiter,
  ...apiRouters,
)

app.use(notFound)
app.use(errorHandler)

// One HTTP server shared by the REST API and Socket.IO (live chat updates).
const server = http.createServer(app)
// Drop clients that are too slow to send their request (headers within 20 s, the whole request within 30 s).
server.headersTimeout = 20 * 1000
server.requestTimeout = 30 * 1000
initSocket(server, isAllowedOrigin)

// Background-job workers running in this process (QUEUE_WORKERS_IN_API, the default with Redis); empty otherwise.
// Used in: this file (startup, shutdown).
let workers = []
// Stops the queue-event listener and the alert checks. Used in: this file (startup, shutdown).
let stopQueueEvents = async () => {}
let stopAlerts = () => {}

/**
 * Stops accepting requests, lets open ones finish and running jobs end, closes MongoDB and Redis and exits. A second signal, or 10 seconds without
 * finishing, exits right away. Used in: this file (SIGTERM from pm2 / containers, SIGINT from Ctrl+C, uncaught errors).
 */
let shuttingDown = false
const shutdown = async (signal, exitCode = 0) => {
  if (shuttingDown) process.exit(1)
  shuttingDown = true
  console.log(`${signal}: shutting down…`)
  setTimeout(() => process.exit(1), 10 * 1000).unref()
  try {
    const closed = new Promise((resolve) => server.close(resolve))
    // Live sockets would hold the server open until the time limit; the browsers reconnect by themselves.
    dropSocketConnections()
    await closed
    stopAlerts()
    await stopQueueEvents()
    await closeQueues(workers)
    await disconnectDB()
    await closeSocket()
    await closeRedis()
  } catch (err) {
    console.error('Shutdown failed:', err.message)
    exitCode = 1
  }
  process.exit(exitCode)
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))

// Errors that escaped every handler. A stray rejected promise is only logged; an uncaught exception leaves the
// process in an unknown state, so it shuts down and pm2 (ecosystem.config.cjs) starts a fresh one.
process.on('unhandledRejection', (reason) => console.error(redactSecrets(`Unhandled promise rejection: ${reason?.stack ?? reason}`)))
process.on('uncaughtException', (err) => {
  console.error(redactSecrets(`Uncaught exception: ${err?.stack ?? err}`))
  shutdown('uncaughtException', 1)
})

// Startup: connect to MongoDB, create the default help-center categories on an empty database, load the workspace
// language, start the auto-resolve timer, then listen.
try {
  await connectDB()
  await assertTransactionsSupported()
  // Rebuilds contact indexes when the schema changes (email became optional for Messenger contacts).
  await Contact.syncIndexes()
  // Builds the unique email / userId / phone indexes of accounts. A database that already holds two accounts with one phone number
  // cannot build the phone index: that is logged, not fatal; run npm run migrate:identity to find and fix them.
  await User.syncIndexes().catch((err) => console.error(`User indexes were not all built: ${err.message}`))
  await Message.syncIndexes()
  // The unique key index is what stops two copies of one request from both running (middleware/idempotency.js), so it
  // must exist before the first request is accepted, not be built in the background.
  await IdempotencyKey.syncIndexes()
  // The unique adSet + contact index is what keeps a resumed campaign send from emailing anyone twice.
  await CampaignDelivery.syncIndexes()
  await helpCenterService.ensureDefaultCategories()
  await workspaceService.loadLanguage()
  if (!env.encryptionKey && env.isProduction) {
    console.warn('ENCRYPTION_KEY is not set: the Messenger Page token and app secret are stored unencrypted in MongoDB.')
  }
  const encrypted = await encryptStoredSecrets()
  if (encrypted) console.log(`Encrypted ${encrypted} saved Messenger secret(s).`)
  // These timers and the in-memory settings they read assume exactly ONE server process (see README, "One process").
  startAutoResolve()
  startReassign()
  auditService.startAuditPrune()
  await startSnoozeWatcher()
  if (queuesEnabled() && env.queue.workersInApi) {
    workers = await startWorkers()
    console.log('Background jobs: Redis queues, workers running in this process.')
  } else if (queuesEnabled()) {
    console.log('Background jobs: Redis queues, run by worker.js (QUEUE_WORKERS_IN_API=false).')
  }
  startCampaignScheduler()
  // Monitoring: stalled-job counts from the queues, and the once-a-minute alert checks (helpers/alerts.js).
  stopQueueEvents = watchQueueEvents()
  stopAlerts = startAlerts()
  startEmailPoller()
  server.listen(env.port, () => console.log(`Vartiq API listening on http://localhost:${env.port}/v1`))
  await helper.verifyEmailTransport()
} catch (err) {
  console.error('Failed to start server:', err.message)
  process.exit(1)
}
