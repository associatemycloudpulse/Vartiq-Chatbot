// In-process metrics for monitoring: request counts by status, latency percentiles, rate-limit hits, duplicate
// requests, plus process health (memory, CPU, event-loop delay). Kept per minute for the last 15 minutes; nothing is
// stored. Read by GET /v1/system/metrics (controllers/systemController.js) and by the alert checks (helpers/alerts.js).
// Each server process counts its own requests.
// Imported by app.js (requestMetrics), middleware/rateLimiter.js, middleware/errorHandler.js,
// middleware/duplicateGuard.js, middleware/idempotency.js, queues/monitor.js, helpers/alerts.js and
// controllers/systemController.js.
import { monitorEventLoopDelay } from 'perf_hooks'
import v8 from 'v8'

const MINUTE = 60 * 1000
// Minutes kept, and the most request durations kept per minute (enough for stable percentiles, bounded memory).
// Used in: this file.
const KEEP_MINUTES = 15
const MAX_SAMPLES_PER_MINUTE = 5000

// Event names counted with count(). Used in: this file (emptyBucket) and the callers listed at the top.
export const EVENTS = Object.freeze({
  rateLimited: 'rateLimited',
  duplicateKey: 'duplicateKey',
  duplicateSubmit: 'duplicateSubmit',
  idempotentReplay: 'idempotentReplay',
  requestTimeout: 'requestTimeout',
  jobStalled: 'jobStalled',
})

/**
 * A fresh per-minute bucket starting at `start` (ms). Used in: this file (currentBucket).
 */
const emptyBucket = (start) => ({
  start,
  requests: 0,
  byStatus: { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0 },
  durations: [],
  events: Object.fromEntries(Object.values(EVENTS).map((name) => [name, 0])),
  // Rate-limit hits per limiter name (api, write, heavy, ...).
  limiters: {},
  // Per route "METHOD /path": count and total milliseconds, for the slowest-routes list.
  routes: {},
})

// Newest bucket last. Used in: this file.
const buckets = []

/**
 * The bucket for the current minute, adding it (and dropping ones older than KEEP_MINUTES) when a minute starts.
 * Used in: this file (recordRequest, count).
 */
const currentBucket = () => {
  const start = Math.floor(Date.now() / MINUTE) * MINUTE
  if (buckets.at(-1)?.start !== start) {
    buckets.push(emptyBucket(start))
    while (buckets.length && buckets[0].start <= start - KEEP_MINUTES * MINUTE) buckets.shift()
  }
  return buckets.at(-1)
}

/**
 * Records one finished request: its status code, duration in ms and route label.
 * Used in: this file (requestMetrics).
 */
const recordRequest = (statusCode, ms, route) => {
  const bucket = currentBucket()
  bucket.requests += 1
  const status = `${Math.floor(statusCode / 100)}xx`
  if (status in bucket.byStatus) bucket.byStatus[status] += 1
  if (bucket.durations.length < MAX_SAMPLES_PER_MINUTE) bucket.durations.push(ms)
  const entry = (bucket.routes[route] ??= { count: 0, totalMs: 0 })
  entry.count += 1
  entry.totalMs += ms
}

/**
 * Counts one event (EVENTS) in the current minute; `detail` names the limiter for rateLimited.
 * Used in: the files listed at the top.
 */
export const count = (event, detail) => {
  const bucket = currentBucket()
  bucket.events[event] = (bucket.events[event] ?? 0) + 1
  if (event === EVENTS.rateLimited && detail) bucket.limiters[detail] = (bucket.limiters[detail] ?? 0) + 1
}

/**
 * Express middleware: times every request and records it when the response is sent (or the client leaves).
 * Used in: app.js (first middleware).
 */
export const requestMetrics = (req, res, next) => {
  const started = process.hrtime.bigint()
  let done = false
  const finish = () => {
    if (done) return
    done = true
    const ms = Number(process.hrtime.bigint() - started) / 1e6
    // The matched route pattern (e.g. "/conversations/list"), not the raw URL, so ids do not split the counts.
    const route = req.route ? `${req.method} ${req.baseUrl}${req.route.path}` : `${req.method} (no route)`
    recordRequest(res.statusCode, ms, route)
  }
  res.on('finish', finish)
  res.on('close', finish)
  next()
}

/**
 * The `p`-th percentile (0–100) of the sorted numbers `sorted`, or null when empty. Used in: this file (summary).
 */
const percentile = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : null)

/**
 * Totals of the buckets from the last `minutes` minutes: requests, status classes, error rate, latency percentiles
 * (ms), events, rate-limit hits per limiter and the slowest routes by average time.
 * Used in: helpers/alerts.js and controllers/systemController.js.
 */
export const summary = (minutes = 5) => {
  const since = Date.now() - minutes * MINUTE
  const recent = buckets.filter((bucket) => bucket.start + MINUTE > since)
  const total = { requests: 0, byStatus: { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0 }, events: {}, limiters: {} }
  const durations = []
  const routes = {}
  for (const bucket of recent) {
    total.requests += bucket.requests
    for (const [key, value] of Object.entries(bucket.byStatus)) total.byStatus[key] += value
    for (const [key, value] of Object.entries(bucket.events)) total.events[key] = (total.events[key] ?? 0) + value
    for (const [key, value] of Object.entries(bucket.limiters)) total.limiters[key] = (total.limiters[key] ?? 0) + value
    durations.push(...bucket.durations)
    for (const [key, value] of Object.entries(bucket.routes)) {
      const entry = (routes[key] ??= { count: 0, totalMs: 0 })
      entry.count += value.count
      entry.totalMs += value.totalMs
    }
  }
  durations.sort((a, b) => a - b)
  const round = (value) => (value === null ? null : Math.round(value))
  return {
    minutes,
    ...total,
    errorRate: total.requests ? total.byStatus['5xx'] / total.requests : 0,
    latencyMs: { p50: round(percentile(durations, 50)), p95: round(percentile(durations, 95)), p99: round(percentile(durations, 99)) },
    slowestRoutes: Object.entries(routes)
      .map(([route, { count: calls, totalMs }]) => ({ route, calls, avgMs: Math.round(totalMs / calls) }))
      .sort((a, b) => b.avgMs - a.avgMs)
      .slice(0, 10),
  }
}

// Event-loop delay: how long ready callbacks wait — the clearest sign this process is overloaded.
// Used in: this file (sampleLoad).
const loopDelay = monitorEventLoopDelay({ resolution: 20 })
loopDelay.enable()
// CPU time at the previous sample, and the latest sample of CPU share and loop delay. Used in: this file.
let lastCpu = { usage: process.cpuUsage(), at: process.hrtime.bigint() }
let load = null

/**
 * Takes the CPU share and event-loop delay of the past minute (then starts a new minute). Sampled on a fixed timer so
 * every reader sees the same minute. Used in: this file (timer below).
 */
const sampleLoad = () => {
  const now = process.hrtime.bigint()
  const usage = process.cpuUsage(lastCpu.usage)
  const elapsedMicros = Number(now - lastCpu.at) / 1000
  lastCpu = { usage: process.cpuUsage(), at: now }
  load = {
    cpuPercent: elapsedMicros ? Math.round(((usage.user + usage.system) / elapsedMicros) * 1000) / 10 : 0,
    eventLoopDelayMs: { p50: Math.round(loopDelay.percentile(50) / 1e6), p99: Math.round(loopDelay.percentile(99) / 1e6) },
    sampledAt: new Date().toISOString(),
  }
  loopDelay.reset()
}
setInterval(sampleLoad, MINUTE).unref()

/**
 * Memory (now) plus CPU share and event-loop delay of the last full minute (null during the first minute).
 * Used in: helpers/alerts.js and controllers/systemController.js.
 */
export const processHealth = () => {
  const memory = process.memoryUsage()
  return {
    pid: process.pid,
    uptimeSeconds: Math.round(process.uptime()),
    memoryMb: {
      rss: Math.round(memory.rss / 1048576),
      heapUsed: Math.round(memory.heapUsed / 1048576),
      heapLimit: Math.round(v8.getHeapStatistics().heap_size_limit / 1048576),
    },
    cpuPercent: load?.cpuPercent ?? null,
    eventLoopDelayMs: load?.eventLoopDelayMs ?? null,
    loadSampledAt: load?.sampledAt ?? null,
  }
}
