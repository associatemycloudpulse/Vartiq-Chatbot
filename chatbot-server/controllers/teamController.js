// HTTP handlers for the dashboard team; they call services/teamService.js.
// Imported by routes/team/teamRouter.js.
import { StatusCodes } from 'http-status-codes'
import { teamService } from '../services/teamService.js'
import sendResponse from '../utils/sendResponse.js'

/**
 * Team route handlers. Used in: routes/team/teamRouter.js.
 */
export const teamController = {
  /**
   * Returns active admins and agents.
   * Used in: routes/team/teamRouter.js (GET /v1/team).
   */
  list: async (req, res) => {
    const team = await teamService.list()
    sendResponse(res, StatusCodes.OK, team, req.__('common.fetched'))
  },

  /**
   * Invites an inbox agent by email and returns the new teammate (201).
   * Used in: routes/team/teamRouter.js (POST /v1/team/invite).
   */
  invite: async (req, res) => {
    const member = await teamService.invite(req.user, req.body, { ip: req.ip })
    sendResponse(res, StatusCodes.CREATED, member, req.__('team.invited'))
  },

  /**
   * Deactivates an agent.
   * Used in: routes/team/teamRouter.js (POST /v1/team/remove).
   */
  remove: async (req, res) => {
    const result = await teamService.remove(req.user, req.body, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, result, req.__('team.removed'))
  },

  /**
   * Lists human support agents (admin only).
   * Used in: routes/team/teamRouter.js (GET /v1/team/agents).
   */
  listAgents: async (req, res) => {
    const agents = await teamService.listAgents(req.validated)
    sendResponse(res, StatusCodes.OK, agents, req.__('common.fetched'))
  },

  /**
   * Lists the live sessions of one agent (admin only).
   * Used in: routes/team/teamRouter.js (GET /v1/team/agents/:id/sessions).
   */
  listSessions: async (req, res) => {
    const sessions = await teamService.listSessions(req.validated.id)
    sendResponse(res, StatusCodes.OK, sessions, req.__('common.fetched'))
  },

  /**
   * Ends every live session of one agent (admin only).
   * Used in: routes/team/teamRouter.js (POST /v1/team/agents/:id/sessions/revoke).
   */
  revokeSessions: async (req, res) => {
    const result = await teamService.revokeSessions(req.user, req.validated.id, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, result, req.__('team.sessions_revoked'))
  },

  /**
   * Returns one human agent, or 404.
   * Used in: routes/team/teamRouter.js (GET /v1/team/agents/:id).
   */
  getAgent: async (req, res) => {
    const agent = await teamService.getAgent(req.validated.id)
    sendResponse(res, StatusCodes.OK, agent, req.__('common.fetched'))
  },

  /**
   * Creates a human agent and returns it (201).
   * Used in: routes/team/teamRouter.js (POST /v1/team/agents).
   */
  createAgent: async (req, res) => {
    const agent = await teamService.createAgent(req.user, req.body, { ip: req.ip })
    sendResponse(res, StatusCodes.CREATED, agent, req.__('team.invited'))
  },

  /**
   * Updates a human agent's details (never the password).
   * Used in: routes/team/teamRouter.js (PATCH /v1/team/agents/:id).
   */
  updateAgent: async (req, res) => {
    const agent = await teamService.updateAgent(req.user, req.validated.id, req.body, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, agent, req.__('team.agent_updated'))
  },

  /**
   * Emails an existing agent a new setup code.
   * Used in: routes/team/teamRouter.js (POST /v1/team/agents/:id/send-code).
   */
  sendSetupCode: async (req, res) => {
    const result = await teamService.sendSetupCode(req.user, req.validated.id, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, result, req.__('team.code_sent'))
  },

  /**
   * Deactivates a human agent so they can no longer sign in.
   * Used in: routes/team/teamRouter.js (POST /v1/team/agents/:id/deactivate).
   */
  deactivateAgent: async (req, res) => {
    const agent = await teamService.deactivateAgent(req.user, req.validated.id, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, agent, req.__('team.agent_deactivated'))
  },

  /**
   * Switches a deactivated agent back on (active again, or pending when they never finished the invitation).
   * Used in: routes/team/teamRouter.js (POST /v1/team/agents/:id/reactivate).
   */
  reactivateAgent: async (req, res) => {
    const agent = await teamService.reactivateAgent(req.user, req.validated.id, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, agent, req.__(agent.status === 'active' ? 'team.agent_reactivated' : 'team.agent_reactivated_pending'))
  },

  /**
   * Permanently deletes a human agent (their open conversations return to the unassigned queue).
   * Used in: routes/team/teamRouter.js (POST /v1/team/agents/:id/delete).
   */
  deleteAgent: async (req, res) => {
    const removed = await teamService.deleteAgent(req.user, req.validated.id, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, removed, req.__('team.agent_deleted'))
  },
}
