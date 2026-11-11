// Server monitoring and audit-trail endpoints (admin only), mounted under /v1. The public liveness / readiness checks are /health and
// /health/ready in app.js.
// Imported by routes/index.js (mounted under /v1 by app.js).
import express from 'express'
import { systemController } from '../../controllers/systemController.js'
import constant from '../../helpers/constant.js'
import { authorize } from '../../middleware/requireRole.js'
import validation from '../../validations/schemas.js'
import yupValidator from '../../validations/yupValidator.js'

const { permission } = constant

const systemRouter = express.Router()

systemRouter
  // GET /v1/system/metrics: request, queue and process numbers plus active alerts (controllers/systemController.js).
  .get('/system/metrics', authorize(permission.systemView), systemController.metrics)
  // GET /v1/audit/list?action=&actor=&target=&targetType=&from=&to=&tzOffset=&before=&limit=: one page of the audit trail, newest
  // first. Read-only on purpose: no route adds, changes or deletes an entry (entries are only written by the services).
  .get('/audit/list', authorize(permission.auditView), yupValidator(validation.auditList, 'query'), systemController.auditList)

export default systemRouter
