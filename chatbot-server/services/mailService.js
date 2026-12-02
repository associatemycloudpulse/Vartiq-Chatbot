// One-off emails (password-reset and invite codes). With Redis they go to the "emails" queue and a worker sends them,
// with retries, so a slow or briefly failing mail server never holds up the request; without Redis they are sent
// right away and a failure reaches the caller, as before (queues/queue.js).
// Imported by services/authService.js and services/teamService.js.
import { runJob } from '../queues/queue.js'

/**
 * Sends `mail` (helper.sendEmail fields: to, subject, heading, content, ...) now or through the queue. `jobId` names
 * the email so the same one is never queued twice. Returns { queued }; throws when it was sent here and failed.
 * Note: the queued job holds the mail, codes included, in Redis until it is sent (finished email jobs are not kept).
 * Used in: services/authService.js (forgotPassword), services/teamService.js (invite emails).
 */
export const deliverEmail = async (mail, { jobId }) => {
  const { queued } = await runJob('emails', 'send', mail, { jobId, wait: true })
  return { queued }
}
