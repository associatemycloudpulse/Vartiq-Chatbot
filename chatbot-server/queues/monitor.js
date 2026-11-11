// Queue monitoring: job counts per queue (waiting, active, delayed = waiting for a retry, failed for good, ...), how
// many workers are connected, and stalled jobs (a worker stopped answering mid-job; BullMQ hands the job to another).
// Stalled jobs are counted from BullMQ's queue events, so jobs of workers in worker.js are seen here too.
// Imported by app.js (watchQueueEvents), helpers/alerts.js and controllers/systemController.js (queueStats).
import { QueueEvents } from 'bullmq'
import { createRedis } from '../config/redis.js'
import { count, EVENTS } from '../helpers/metrics.js'
import { PREFIX, producerReady, QUEUE_NAMES, queueFor, queuesEnabled, withTimeout } from './queue.js'

// Longest wait for Redis to answer a stats query. Used in: this file (queueStats).
const STATS_TIMEOUT_MS = 3000

/**
 * Job counts and worker count per queue. Without Redis: { mode: 'in-process' } (jobs run inside the API, nothing is
 * queued). With Redis but unreachable: { mode: 'redis', reachable: false }.
 * Used in: helpers/alerts.js and controllers/systemController.js.
 */
export const queueStats = async () => {
  if (!queuesEnabled()) return { mode: 'in-process' }
  if (!(await producerReady())) return { mode: 'redis', reachable: false }
  const entries = await Promise.all(
    QUEUE_NAMES.map(async (name) => {
      const queue = queueFor(name)
      const [counts, workers] = await Promise.all([
        withTimeout(queue.getJobCounts('waiting', 'active', 'delayed', 'prioritized', 'paused', 'failed', 'completed'), STATS_TIMEOUT_MS, 'Reading job counts'),
        // CLIENT LIST, which this needs, is switched off on some hosted Redis plans: then the count is unknown.
        withTimeout(queue.getWorkersCount(), STATS_TIMEOUT_MS, 'Counting workers').catch(() => null),
      ])
      return [name, { ...counts, workers }]
    }),
  ).catch((err) => ({ error: err.message }))
  if (!Array.isArray(entries)) return { mode: 'redis', reachable: false, error: entries.error }
  return { mode: 'redis', reachable: true, queues: Object.fromEntries(entries) }
}

/**
 * Listens to every queue's events and counts stalled jobs (helpers/metrics.js). Returns a function that stops
 * listening. Does nothing without Redis.
 * Used in: app.js (startup / shutdown).
 */
export const watchQueueEvents = () => {
  if (!queuesEnabled()) return async () => {}
  const watchers = QUEUE_NAMES.map((name) => {
    // Queue events are read with a blocking command, so each listener has its own connection that retries forever.
    const connection = createRedis(`events-${name}`, { maxRetriesPerRequest: null })
    const events = new QueueEvents(name, { connection, prefix: PREFIX })
    events.on('stalled', ({ jobId }) => {
      count(EVENTS.jobStalled)
      console.warn(`[queue] ${name} job ${jobId} stalled (its worker stopped answering); it will be run again.`)
    })
    events.on('error', () => {}) // connection problems are already logged by config/redis.js
    return { events, connection }
  })
  return async () => {
    await Promise.all(watchers.map(({ events }) => events.close()))
    await Promise.all(watchers.map(({ connection }) => connection.quit().catch(() => connection.disconnect())))
  }
}
