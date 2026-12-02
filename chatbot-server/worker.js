// Background-job worker (`npm run worker`): runs the BullMQ jobs (campaign sends, emails) in a process of its own, so
// they can be scaled apart from the API and never slow it down. Needs REDIS_URL. Run the API with
// QUEUE_WORKERS_IN_API=false when this process does the work; several copies of this process may run at once (each
// job is safe to run twice, see jobs/processors.js). A job's live updates (emitToVisitor, broadcastToAgents) reach the
// browsers of every API process through the Socket.IO Redis emitter. Not imported by any other file.
import { env } from './config/env.js'
import { connectDB, disconnectDB } from './config/db.js'
import helper from './helpers/helper.js'
import { closeQueues, queuesEnabled, startWorkers } from './queues/queue.js'
import { closeSocket, initSocketEmitter } from './socket/index.js'

if (!queuesEnabled()) {
  console.error('worker.js needs REDIS_URL. Without Redis the API process runs every background job itself.')
  process.exit(1)
}

let workers = []
let shuttingDown = false

/**
 * Lets running jobs finish (BullMQ waits for them), closes Redis and MongoDB and exits; a second signal, or 30 seconds
 * without finishing, exits at once — an unfinished job is picked up again by another worker (it is repeat-safe).
 * Used in: this file (SIGTERM, SIGINT, uncaught errors).
 */
const shutdown = async (signal, exitCode = 0) => {
  if (shuttingDown) process.exit(1)
  shuttingDown = true
  console.log(`${signal}: worker shutting down…`)
  setTimeout(() => process.exit(1), 30 * 1000).unref()
  try {
    await closeQueues(workers)
    await disconnectDB()
    await closeSocket()
  } catch (err) {
    console.error('Worker shutdown failed:', err.message)
    exitCode = 1
  }
  process.exit(exitCode)
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
process.on('unhandledRejection', (reason) => console.error('Unhandled promise rejection:', reason))
process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err)
  shutdown('uncaughtException', 1)
})

try {
  await connectDB()
  initSocketEmitter()
  workers = await startWorkers()
  console.log(
    `Vartiq worker running (campaigns × ${env.queue.concurrency.campaigns}, emails × ${env.queue.concurrency.emails}).`,
  )
  await helper.verifyEmailTransport()
} catch (err) {
  console.error('Failed to start worker:', err.message)
  process.exit(1)
}
