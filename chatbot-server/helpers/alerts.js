// Alerts: once a minute the API checks its own numbers (helpers/metrics.js, queues/monitor.js) against the thresholds
// below. When one is crossed it logs "[alert] ..." once, and "[alert resolved] ..." when it clears; with
// ALERT_WEBHOOK_URL set it also posts both to that URL as { text } (the shape Slack, Teams and Discord-compatible
// incoming webhooks accept). A log watcher (pm2 logs, a hosting provider's alerts) can match on "[alert]".
// Imported by app.js (startAlerts) and controllers/systemController.js (activeAlerts).
import { env } from '../config/env.js'
import { queueStats } from '../queues/monitor.js'
import { EVENTS, processHealth, summary } from './metrics.js'

// Limits that raise an alert, over the last 5 minutes unless said otherwise. Used in: this file (checks).
const THRESHOLDS = Object.freeze({
  // Share of requests answered 5xx, once there are enough requests to tell.
  errorRate: 0.05,
  minRequestsForErrorRate: 20,
  latencyP95Ms: 2000,
  // Event-loop delay (last minute): above this, every request in this process waits.
  eventLoopP99Ms: 500,
  // Share of the heap limit in use.
  heapShare: 0.85,
  rateLimited: 300,
  requestTimeouts: 5,
  // Jobs waiting in one queue, and jobs that newly failed for good since the previous check.
  queueWaiting: 1000,
  newFailedJobs: 10,
  stalledJobs: 1,
})
const CHECK_EVERY_MS = 60 * 1000

// Alerts firing now: key → { message, since }. Failed-job counts at the previous check, per queue.
// Used in: this file.
const firing = new Map()
let lastFailed = null

/**
 * Posts `text` to ALERT_WEBHOOK_URL, if set. Never throws. Used in: this file (raise, clear).
 */
const notify = async (text) => {
  if (!env.alertWebhookUrl) return
  try {
    await fetch(env.alertWebhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(5000),
    })
  } catch (err) {
    console.error(`[alert] could not post to ALERT_WEBHOOK_URL: ${err.message}`)
  }
}

/**
 * The conditions to check now: [{ key, on, message }]. Used in: this file (runChecks).
 */
const checks = async () => {
  const recent = summary(5)
  const health = processHealth()
  const queues = await queueStats()
  const list = [
    {
      key: 'error-rate',
      on: recent.requests >= THRESHOLDS.minRequestsForErrorRate && recent.errorRate > THRESHOLDS.errorRate,
      message: `${(recent.errorRate * 100).toFixed(1)}% of ${recent.requests} requests failed with 5xx in the last 5 minutes`,
    },
    {
      key: 'latency',
      on: (recent.latencyMs.p95 ?? 0) > THRESHOLDS.latencyP95Ms,
      message: `95% of requests took up to ${recent.latencyMs.p95} ms in the last 5 minutes (limit ${THRESHOLDS.latencyP95Ms} ms)`,
    },
    {
      key: 'event-loop',
      on: (health.eventLoopDelayMs?.p99 ?? 0) > THRESHOLDS.eventLoopP99Ms,
      message: `event-loop delay p99 is ${health.eventLoopDelayMs?.p99} ms: process ${health.pid} is overloaded`,
    },
    {
      key: 'memory',
      on: health.memoryMb.heapUsed > health.memoryMb.heapLimit * THRESHOLDS.heapShare,
      message: `heap use is ${health.memoryMb.heapUsed} MB of ${health.memoryMb.heapLimit} MB`,
    },
    {
      key: 'rate-limited',
      on: (recent.events[EVENTS.rateLimited] ?? 0) > THRESHOLDS.rateLimited,
      message: `${recent.events[EVENTS.rateLimited]} requests were rate-limited in the last 5 minutes (${JSON.stringify(recent.limiters)})`,
    },
    {
      key: 'timeouts',
      on: (recent.events[EVENTS.requestTimeout] ?? 0) >= THRESHOLDS.requestTimeouts,
      message: `${recent.events[EVENTS.requestTimeout]} requests hit the 30-second deadline in the last 5 minutes`,
    },
    {
      key: 'stalled-jobs',
      on: (recent.events[EVENTS.jobStalled] ?? 0) >= THRESHOLDS.stalledJobs,
      message: `${recent.events[EVENTS.jobStalled]} background jobs stalled in the last 5 minutes (a worker stopped mid-job)`,
    },
    { key: 'redis', on: queues.mode === 'redis' && !queues.reachable, message: 'Redis is unreachable: background jobs run inside the API' },
  ]
  if (queues.reachable) {
    const failedNow = {}
    for (const [name, counts] of Object.entries(queues.queues)) {
      failedNow[name] = counts.failed
      list.push({
        key: `queue-waiting-${name}`,
        on: counts.waiting + counts.prioritized > THRESHOLDS.queueWaiting,
        message: `${counts.waiting + counts.prioritized} jobs are waiting in the ${name} queue (${counts.workers ?? '?'} workers)`,
      })
      const newFailed = lastFailed ? counts.failed - (lastFailed[name] ?? 0) : 0
      list.push({
        key: `queue-failed-${name}`,
        on: newFailed >= THRESHOLDS.newFailedJobs,
        message: `${newFailed} ${name} jobs failed for good in the last minute`,
      })
    }
    lastFailed = failedNow
  }
  return list
}

/**
 * Runs the checks once: logs (and posts) each alert that starts or clears. Never throws.
 * Used in: this file (startAlerts) and tests.
 */
export const runChecks = async () => {
  try {
    for (const { key, on, message } of await checks()) {
      if (on && !firing.has(key)) {
        firing.set(key, { message, since: new Date().toISOString() })
        console.warn(`[alert] ${key}: ${message}`)
        notify(`[alert] Vartiq API: ${message}`)
      } else if (!on && firing.has(key)) {
        firing.delete(key)
        console.log(`[alert resolved] ${key}`)
        notify(`[alert resolved] Vartiq API: ${key}`)
      } else if (on) {
        firing.get(key).message = message
      }
    }
  } catch (err) {
    console.error(`[alert] checks failed: ${err.message}`)
  }
}

/**
 * The alerts firing now, for the monitoring endpoint. Used in: controllers/systemController.js.
 */
export const activeAlerts = () => [...firing].map(([key, value]) => ({ key, ...value }))

/**
 * Starts the once-a-minute checks; returns a function that stops them. Used in: app.js.
 */
export const startAlerts = () => {
  const timer = setInterval(runChecks, CHECK_EVERY_MS)
  timer.unref()
  return () => clearInterval(timer)
}
