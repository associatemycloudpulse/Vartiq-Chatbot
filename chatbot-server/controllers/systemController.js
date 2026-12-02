// HTTP handlers for server monitoring and the audit trail; they read helpers/metrics.js, helpers/alerts.js, queues/monitor.js
// and services/auditService.js.
// Imported by routes/system/systemRouter.js.
import { StatusCodes } from 'http-status-codes'
import { env } from '../config/env.js'
import { sharedRedis } from '../config/redis.js'
import { activeAlerts } from '../helpers/alerts.js'
import { processHealth, summary } from '../helpers/metrics.js'
import { queueStats } from '../queues/monitor.js'
import { auditService } from '../services/auditService.js'
import sendResponse from '../utils/sendResponse.js'

/**
 * System route handlers. Used in: routes/system/systemRouter.js.
 */
export const systemController = {
  /**
   * Monitoring snapshot of this API process: process health (memory, CPU, event-loop delay), request numbers for the
   * last 5 and 15 minutes (status classes, error rate, latency percentiles, rate-limit hits per limiter, duplicate
   * requests, idempotent replays, timeouts, slowest routes), background-queue counts and the alerts firing now.
   * Used in: routes/system/systemRouter.js (GET /v1/system/metrics).
   */
  metrics: async (req, res) => {
    const data = {
      process: processHealth(),
      requests: { last5Minutes: summary(5), last15Minutes: summary(15) },
      redis: env.redis.url ? (sharedRedis()?.status ?? 'off') : 'off',
      queues: await queueStats(),
      alerts: activeAlerts(),
    }
    sendResponse(res, StatusCodes.OK, data, req.__('common.fetched'))
  },

  /**
   * One page of the audit trail, newest first, filtered by action, actor, target and day. Read-only.
   * Used in: routes/system/systemRouter.js (GET /v1/audit/list).
   */
  auditList: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await auditService.list(req.validated), req.__('common.fetched'))
  },
}
