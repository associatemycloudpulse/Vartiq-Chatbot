// Every feature router in one place, so app.js and the test harness mount exactly the same API.
// To add a feature: create routes/<feature>/<feature>Router.js (paths relative to /v1) and list it here.
// Imported by app.js (app.use('/v1', ...)) and tests/helpers/testServer.js.
import csrfGuard from '../middleware/csrfGuard.js'
import rejectOperatorKeys from '../middleware/rejectOperatorKeys.js'
import authRouter from './auth/authRouter.js'
import campaignRouter from './campaign/campaignRouter.js'
import channelRouter from './channel/channelRouter.js'
import contactRouter from './contact/contactRouter.js'
import customerRouter from './customer/customerRouter.js'
import conversationRouter from './conversation/conversationRouter.js'
import helpCenterRouter from './helpCenter/helpCenterRouter.js'
import invitationRouter from './invitation/invitationRouter.js'
import marketingRouter from './marketing/marketingRouter.js'
import notificationRouter from './notification/notificationRouter.js'
import profileRouter from './profile/profileRouter.js'
import quickReplyRouter from './quickReply/quickReplyRouter.js'
import roleRouter from './role/roleRouter.js'
import reportRouter from './report/reportRouter.js'
import systemRouter from './system/systemRouter.js'
import teamRouter from './team/teamRouter.js'
import webhookRouter from './webhook/webhookRouter.js'
import widgetRouter from './widget/widgetRouter.js'
import workspaceRouter from './workspace/workspaceRouter.js'

/**
 * All /v1 routers in mount order.
 * Used in: app.js and tests/helpers/testServer.js.
 */
const apiRouters = [
  rejectOperatorKeys,
  csrfGuard,
  authRouter,
  invitationRouter,
  profileRouter,
  marketingRouter,
  widgetRouter,
  webhookRouter,
  campaignRouter,
  channelRouter,
  conversationRouter,
  notificationRouter,
  teamRouter,
  contactRouter,
  customerRouter,
  helpCenterRouter,
  quickReplyRouter,
  roleRouter,
  reportRouter,
  systemRouter,
  workspaceRouter,
]

export default apiRouters
