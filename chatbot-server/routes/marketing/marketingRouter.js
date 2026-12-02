// Public marketing-site endpoints (demo request form), mounted under /v1.
// Imported by routes/index.js (mounted under /v1 by app.js).
import express from 'express'
import { marketingController } from '../../controllers/marketingController.js'
import validation from '../../validations/schemas.js'
import constant from '../../helpers/constant.js'
import { preventDuplicateSubmit } from '../../middleware/duplicateGuard.js'
import { idempotent } from '../../middleware/idempotency.js'
import { heavyLimiter, publicFormLimiter } from '../../middleware/rateLimiter.js'
import { authorize } from '../../middleware/requireRole.js'
import yupValidator from '../../validations/yupValidator.js'

const manage = authorize(constant.permission.demoRequestManage)

const marketingRouter = express.Router()

marketingRouter
  // POST /v1/marketing/demo-request (public, rate-limited): save a "book a demo" form submission.
  .post('/marketing/demo-request', publicFormLimiter, yupValidator(validation.demoRequest), idempotent('demo-request-create'), preventDuplicateSubmit, marketingController.createDemoRequest)
  // Admin only: read and handle the submissions.
  // GET /v1/demo-requests/list?status=all|new|contacted&q=&before=&limit=: one page, newest first.
  .get('/demo-requests/list', manage, yupValidator(validation.demoRequestList, 'query'), marketingController.listDemoRequests)
  .post('/demo-requests/status', manage, yupValidator(validation.demoRequestStatus), marketingController.setDemoRequestStatus)
  // Approve (creates a demo account and emails its setup code; counts toward the heavy limit) or reject an open request.
  // Only these routes decide a request or create an account: nothing the visitor's form sends can.
  .post('/demo-requests/approve', manage, heavyLimiter, yupValidator(validation.demoRequestId), idempotent('demo-request-approve'), preventDuplicateSubmit, marketingController.approveDemoRequest)
  .post('/demo-requests/reject', manage, yupValidator(validation.demoRequestReject), preventDuplicateSubmit, marketingController.rejectDemoRequest)
  // Withdraw an approved demo (the account is deactivated at once).
  .post('/demo-requests/revoke', manage, yupValidator(validation.demoRequestId), preventDuplicateSubmit, marketingController.revokeDemoRequest)
  // The audit trail of one request.
  .post('/demo-requests/history', manage, yupValidator(validation.demoRequestId), marketingController.history)
  .post('/demo-requests/delete', manage, yupValidator(validation.demoRequestId), preventDuplicateSubmit, marketingController.removeDemoRequest)

export default marketingRouter
