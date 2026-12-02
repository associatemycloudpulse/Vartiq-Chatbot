// What each background job does, per queue and job name (queues/queue.js runs them: in a BullMQ worker with Redis, else
// in the process that started the job). `run(data)` does the work and must be safe to run twice for the same data;
// `onFinalFailure(data, err)` cleans up once BullMQ has given up retrying.
// Imported (lazily) by queues/queue.js.
import helper from '../helpers/helper.js'
import { withTimeout } from '../queues/queue.js'
import { deliverAdSet, failAdSet } from '../services/campaignService.js'

// Longest wait for the mail server to take one email. Used in: this file (emails.send).
const EMAIL_TIMEOUT_MS = 30 * 1000

/**
 * Processors by queue name, then job name. Used in: queues/queue.js (runJob, startWorkers).
 */
export const processors = {
  campaigns: {
    // Emails an ad set's audience. Repeat-safe: each contact's CampaignDelivery row is claimed before its email goes out.
    'send-ad-set': {
      run: ({ adSetId }) => deliverAdSet(adSetId),
      onFinalFailure: ({ adSetId }) => failAdSet(adSetId),
    },
  },
  emails: {
    // Sends one email (reset / invite codes). Repeat-safe enough: the job id is fixed per code, so the same code is not
    // queued twice; a retry after a mail-server error resends the same code, which is what the user is waiting for.
    send: {
      run: (mail) => withTimeout(helper.sendEmail(mail), EMAIL_TIMEOUT_MS, 'Sending the email'),
    },
  },
}
