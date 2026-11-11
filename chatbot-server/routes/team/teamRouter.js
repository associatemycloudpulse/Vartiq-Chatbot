// Team endpoints (list, invite, remove), mounted under /v1.
// Imported by routes/index.js (mounted under /v1 by app.js).
import express from 'express'
import { teamController } from '../../controllers/teamController.js'
import constant from '../../helpers/constant.js'
import validation from '../../validations/schemas.js'
import { preventDuplicateSubmit } from '../../middleware/duplicateGuard.js'
import { idempotent } from '../../middleware/idempotency.js'
import { heavyLimiter } from '../../middleware/rateLimiter.js'
import { authorize } from '../../middleware/requireRole.js'
import yupValidator from '../../validations/yupValidator.js'

const { permission } = constant

const teamRouter = express.Router()

teamRouter
  // Agents need the list to assign a conversation. Inviting and removing stay admin-only.
  .get('/team', authorize(permission.teamView), teamController.list)
  .post('/team/invite', authorize(permission.teamManage), yupValidator(validation.inviteAgent), idempotent('team-invite'), preventDuplicateSubmit, teamController.invite)
  .post('/team/remove', authorize(permission.teamManage), yupValidator(validation.removeAgent), preventDuplicateSubmit, teamController.remove)

  // Human support agent management, admin only.
  // GET /v1/team/agents?status=active|inactive: list agents.
  .get('/team/agents', authorize(permission.teamManage), yupValidator(validation.listAgents, 'query'), teamController.listAgents)
  // POST /v1/team/agents: invite an agent { name, email, countryCallingCode + mobileNumber (or phone), maxActiveConversations? } (always an emailed invitation, no password).
  .post('/team/agents', authorize(permission.teamManage), yupValidator(validation.createAgent), idempotent('agent-create'), preventDuplicateSubmit, teamController.createAgent)
  // GET /v1/team/agents/:id: one agent.
  .get('/team/agents/:id', authorize(permission.teamManage), yupValidator(validation.agentId, 'params'), teamController.getAgent)
  // GET /v1/team/agents/:id/sessions: the agent's live sign-ins. POST .../sessions/revoke: end them all.
  .get('/team/agents/:id/sessions', authorize(permission.teamManage), yupValidator(validation.agentId, 'params'), teamController.listSessions)
  .post('/team/agents/:id/sessions/revoke', authorize(permission.teamManage), yupValidator(validation.agentId, 'params'), preventDuplicateSubmit, teamController.revokeSessions)
  // PATCH /v1/team/agents/:id: update { name?, email?, phone?, maxActiveConversations? } (never the password).
  .patch(
    '/team/agents/:id',
    authorize(permission.teamManage),
    yupValidator(validation.agentId, 'params'),
    yupValidator(validation.updateAgent),
    teamController.updateAgent,
  )
  // POST /v1/team/agents/:id/send-code: email the agent a fresh setup code (a mail send, so it counts toward heavyLimiter).
  .post('/team/agents/:id/send-code', authorize(permission.teamManage), heavyLimiter, yupValidator(validation.agentId, 'params'), preventDuplicateSubmit, teamController.sendSetupCode)
  // POST /v1/team/agents/:id/deactivate: soft-delete; the agent can no longer sign in.
  .post('/team/agents/:id/deactivate', authorize(permission.teamManage), yupValidator(validation.agentId, 'params'), preventDuplicateSubmit, teamController.deactivateAgent)
  // POST /v1/team/agents/:id/reactivate: switch a deactivated agent back on (same password; or pending again if they never set one).
  .post('/team/agents/:id/reactivate', authorize(permission.teamManage), yupValidator(validation.agentId, 'params'), preventDuplicateSubmit, teamController.reactivateAgent)
  // POST /v1/team/agents/:id/delete: permanent; the account is removed and their open conversations return to the queue.
  .post('/team/agents/:id/delete', authorize(permission.teamManage), yupValidator(validation.agentId, 'params'), preventDuplicateSubmit, teamController.deleteAgent)

export default teamRouter
