// Customer (approved demo account) dashboard endpoints, mounted under /v1. Read-only sample data: every route needs the `demoView`
// permission, which only the demo role has, so admins and agents cannot use them (and demo accounts cannot use any admin / agent
// route). There is no write route here.
// Imported by routes/index.js.
import express from 'express'
import { customerController } from '../../controllers/customerController.js'
import constant from '../../helpers/constant.js'
import { authorize } from '../../middleware/requireRole.js'

const { permission } = constant

const customerRouter = express.Router()

customerRouter
  .get('/customer/overview', authorize(permission.demoView), customerController.overview)
  .get('/customer/inbox', authorize(permission.demoView), customerController.inbox)
  .get('/customer/inbox/:id', authorize(permission.demoView), customerController.thread)
  .get('/customer/insights', authorize(permission.demoView), customerController.insights)

export default customerRouter
