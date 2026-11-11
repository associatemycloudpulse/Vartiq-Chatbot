// Insights endpoints (workspace numbers and CSV export), admin only, mounted under /v1.
// Imported by routes/index.js (mounted under /v1 by app.js).
import express from 'express'
import { reportController } from '../../controllers/reportController.js'
import constant from '../../helpers/constant.js'
import validation from '../../validations/schemas.js'
import { heavyLimiter } from '../../middleware/rateLimiter.js'
import { authorize } from '../../middleware/requireRole.js'
import yupValidator from '../../validations/yupValidator.js'

const { permission } = constant

const reportRouter = express.Router()

reportRouter
  // GET /v1/reports/overview?from=YYYY-MM-DD&to=YYYY-MM-DD&tzOffset=-330
  .get('/reports/overview', authorize(permission.reportView), yupValidator(validation.reportRange, 'query'), reportController.overview)
  // GET /v1/reports/export?from=...&to=...&tzOffset=... -> text/csv download (counts toward heavyLimiter)
  .get('/reports/export', authorize(permission.reportView), heavyLimiter, yupValidator(validation.reportRange, 'query'), reportController.exportCsv)

export default reportRouter
