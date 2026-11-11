// Background jobs. With Redis (REDIS_URL) jobs go to BullMQ queues and are run by workers — in this API process by
// default, or in worker.js as a separate, separately scalable process (QUEUE_WORKERS_IN_API=false). Without Redis,
// or while Redis cannot take a job, the job runs right here in the process that asked for it, as it always did.
// Every job must be safe to run twice: BullMQ retries a failed job and re-runs one whose worker died, so the job
// itself checks what was already done (see jobs/processors.js).
//
// Queues and what they carry:
//   campaigns  "send-ad-set"  { adSetId }   emails one ad set's audience (services/campaignService.js deliverAdSet)
//   emails     "send"         mail fields   one email: reset codes, invite codes (services/mailService.js)
// Meta webhooks are not queued yet: a worker can push the saved message to agents (socket/index.js initSocketEmitter),
// but auto-assignment needs the online agents, which only an API process sees (docs/request-protection.md, "Still
// open"); they are already idempotent (unique message externalId) and Meta retries them on failure.
//
// Imported by services/campaignService.js, services/mailService.js, app.js and worker.js.
import { Queue, Worker } from 'bullmq'
import { env } from '../config/env.js'
import { createRedis } from '../config/redis.js'

// Retry and clean-up rules per queue. Emails keep no finished jobs (their data holds one-time codes); campaign jobs
// are kept a week so the job id (one per ad set) keeps blocking a second send of the same ad set.
// Used in: this file (queueFor).
const JOB_OPTIONS = {
  campaigns: {
    attempts: 5,
    backoff: { type: 'exponential', delay: 30 * 1000 },
    removeOnComplete: { age: 7 * 24 * 3600 },
    removeOnFail: { age: 30 * 24 * 3600 },
  },
  emails: {
    attempts: 5,
    backoff: { type: 'exponential', delay: 10 * 1000 },
    removeOnComplete: true,
    removeOnFail: { age: 24 * 3600 },
  },
}

// Worker settings per queue: concurrency from env, and a rate cap for SMTP. Used in: this file (startWorkers).
const WORKER_OPTIONS = {
  campaigns: () => ({ concurrency: env.queue.concurrency.campaigns }),
  emails: () => ({ concurrency: env.queue.concurrency.emails, limiter: { max: 10, duration: 1000 } }),
}

// Key prefix of every BullMQ key, under the app's Redis prefix. Used in: this file and queues/monitor.js.
export const PREFIX = `${env.redis.prefix}bull`
// Every queue name. Used in: queues/monitor.js.
export const QUEUE_NAMES = Object.freeze(Object.keys(JOB_OPTIONS))

/**
 * True when jobs go to Redis queues. Used in: this file, app.js, worker.js and the queue monitoring.
 */
export const queuesEnabled = () => Boolean(env.redis.url)

/**
 * A job id built from `parts` joined with "-". BullMQ uses ":" to separate the parts of its Redis keys, so a ":" inside
 * an id is replaced. The same parts always give the same id, and BullMQ ignores a second job with an id it already
 * holds — that is what stops one ad set from being queued twice.
 * Used in: services/campaignService.js, services/authService.js, services/teamService.js.
 */
export const jobId = (...parts) => parts.map(String).join('-').replace(/:/g, '-')

/**
 * Rejects with an Error after `ms` milliseconds unless `promise` settles first. BullMQ has no job time limit of its own.
 * Used in: jobs/processors.js.
 */
export const withTimeout = (promise, ms, what) => {
  let timer
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took longer than ${Math.round(ms / 1000)} s`)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

// Producer connection (fails fast while Redis is down, so the caller falls back to running the job itself), whether it
// has ever connected, and the open queues. Used in: this file (producerReady, queueFor, closeQueues).
let producer = null
let producerEverReady = false
// The first-connection wait happens once; while Redis stays down after it, jobs fall back at once.
let firstWaitDone = false
const queues = new Map()
// How long the first job after startup waits for the first Redis connection, and the longest an add may take.
// Used in: this file (producerReady, runJob).
const FIRST_CONNECT_MS = 2000
const ADD_TIMEOUT_MS = 5000

/**
 * True when the producer connection can take a job now. The first job after startup waits up to FIRST_CONNECT_MS for
 * the first connection; after that a connection that is down answers false at once. A job is only handed to BullMQ on a
 * ready connection, because BullMQ would otherwise hold the add until Redis comes back — and by then the job would
 * already have run here as well. Used in: this file (runJob) and queues/monitor.js.
 */
export const producerReady = async () => {
  if (!producer) {
    producer = createRedis('queue', { enableOfflineQueue: false, maxRetriesPerRequest: 1 })
    producer.on('ready', () => {
      producerEverReady = true
    })
  }
  if (producer.status === 'ready') return true
  if (producerEverReady || firstWaitDone) return false
  firstWaitDone = true
  return new Promise((resolve) => {
    const done = (ready) => {
      clearTimeout(timer)
      producer.off('ready', onReady)
      resolve(ready)
    }
    const onReady = () => done(true)
    const timer = setTimeout(() => done(false), FIRST_CONNECT_MS)
    producer.once('ready', onReady)
  })
}

/**
 * The BullMQ queue called `name`, opened on first use (call producerReady first). Used in: this file (runJob) and
 * queues/monitor.js.
 */
export const queueFor = (name) => {
  if (!queues.has(name)) {
    queues.set(name, new Queue(name, { connection: producer, prefix: PREFIX, defaultJobOptions: JOB_OPTIONS[name] }))
  }
  return queues.get(name)
}

/**
 * Runs job `jobName` of queue `queueName` with `data`. With Redis: adds it to the queue under `options.jobId` and
 * returns at once. Otherwise (or when Redis refuses the job) runs it in this process: awaited when `options.wait` is
 * true — so the caller sees the job's error, as for an email that must have gone out — else in the background.
 * Returns { queued, jobId }.
 * Used in: services/campaignService.js, services/mailService.js.
 */
export const runJob = async (queueName, jobName, data, { jobId: id, wait = false } = {}) => {
  if (queuesEnabled()) {
    try {
      if (!(await producerReady())) throw new Error('Redis is not connected')
      const job = await withTimeout(queueFor(queueName).add(jobName, data, { jobId: id }), ADD_TIMEOUT_MS, 'Adding the job')
      return { queued: true, jobId: job.id }
    } catch (err) {
      console.error(`[queue] ${queueName} is unavailable (${err.message}); running ${jobName} in this process.`)
    }
  }
  // Loaded on first use: the processors import the services that import this file.
  const { processors } = await import('../jobs/processors.js')
  const run = processors[queueName][jobName].run(data)
  if (wait) await run
  else run.catch((err) => console.error(`[queue] ${queueName} ${jobName} failed: ${err.message}`))
  return { queued: false, jobId: id ?? null }
}

/**
 * Starts one BullMQ worker per queue (needs Redis). A job that fails for the last time calls its processor's
 * `onFinalFailure`, so nothing is left half-done (a campaign stuck in "running"). Returns the workers.
 * Used in: app.js (QUEUE_WORKERS_IN_API) and worker.js.
 */
export const startWorkers = async () => {
  const { processors } = await import('../jobs/processors.js')
  return Object.entries(processors).map(([queueName, jobs]) => {
    // Workers block on Redis while waiting for jobs, so each gets its own connection that retries forever.
    const connection = createRedis(`worker-${queueName}`, { maxRetriesPerRequest: null })
    const worker = new Worker(queueName, (job) => jobs[job.name].run(job.data, job), {
      connection,
      prefix: PREFIX,
      ...WORKER_OPTIONS[queueName](),
    })
    worker.on('failed', (job, err) => {
      if (!job) return
      const final = job.attemptsMade >= (job.opts.attempts ?? 1)
      console.error(`[queue] ${queueName} ${job.name} ${job.id} failed (try ${job.attemptsMade}${final ? ', giving up' : ''}): ${err.message}`)
      if (final) jobs[job.name].onFinalFailure?.(job.data, err).catch((e) => console.error(`[queue] clean-up failed: ${e.message}`))
    })
    // Logged once per distinct message: while Redis is down the worker reports every reconnect try.
    let lastError = null
    worker.on('error', (err) => {
      if (err.message === lastError) return
      lastError = err.message
      console.error(`[queue] worker ${queueName}: ${err.message}`)
    })
    // BullMQ leaves a connection it was given open on close; closeQueues closes it.
    worker.ownConnection = connection
    return worker
  })
}

/**
 * Closes the queues and the given workers (letting running jobs finish). Used in: app.js and worker.js (shutdown).
 */
export const closeQueues = async (workers = []) => {
  await Promise.all(workers.map((worker) => worker.close()))
  await Promise.all(workers.map((worker) => worker.ownConnection?.quit().catch(() => worker.ownConnection.disconnect())))
  await Promise.all([...queues.values()].map((queue) => queue.close()))
  if (producer) await producer.quit().catch(() => producer.disconnect())
}
