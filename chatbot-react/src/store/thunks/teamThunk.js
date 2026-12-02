// Team API thunks. Callers keep the list in component state.
// Imported by: pages/admin/settings/Settings.jsx, pages/admin/inbox/ConversationThread.jsx and pages/admin/team/*.
import { pathObj } from 'services/apiPath'
import { apiGet, apiPatch, apiPost, apiPostIdempotent } from 'services/httpServices'
import { createApiThunk } from './createApiThunk'

// An answer of fetchTeam is reused for this long (Dashboard, Inbox and Settings all ask for it); any write forgets it
// (services/httpServices.js). Used in: this file (fetchTeam).
const TEAM_MAX_AGE_MS = 60 * 1000

/**
 * Loads active admins and agents (reusing an answer from the last minute).
 * API: GET team (pathObj.TEAM).
 * Used in: pages/admin/settings/Settings.jsx (Team tab) and pages/admin/inbox/ConversationThread.jsx (Assign menu).
 */
export const fetchTeam = createApiThunk('team/fetch', (arg, { signal }) => apiGet(pathObj.TEAM, {}, { signal, maxAge: TEAM_MAX_AGE_MS }))

/**
 * Invites an inbox agent ({ name, email, phone }).
 * API: POST team/invite (pathObj.TEAM_INVITE).
 * Used in: pages/admin/settings/Settings.jsx (Invite form).
 */
export const inviteAgent = createApiThunk('team/invite', (payload) => apiPostIdempotent(pathObj.TEAM_INVITE, payload))

/**
 * Deactivates an agent ({ userId }).
 * API: POST team/remove (pathObj.TEAM_REMOVE).
 * Used in: pages/admin/settings/Settings.jsx (Remove button).
 */
export const removeAgent = createApiThunk('team/remove', (userId) => apiPost(pathObj.TEAM_REMOVE, { userId }))

/**
 * Path of one human agent, e.g. team/agents/<id>.
 * Used in: this file (fetchAgent, updateAgent, deactivateAgent, deleteAgent).
 */
const agentPath = (id) => `${pathObj.TEAM_AGENTS}/${encodeURIComponent(id)}`

/**
 * Loads every human agent, active and inactive ([{ id, name, email, phone, role, status, lastLoginAt, createdAt, updatedAt }]).
 * API: GET team/agents (pathObj.TEAM_AGENTS). Admin only.
 * Used in: pages/admin/team/Team.jsx (table, Refresh button).
 */
export const fetchAgents = createApiThunk('team/fetchAgents', (arg, { signal }) => apiGet(pathObj.TEAM_AGENTS, {}, { signal, maxAge: TEAM_MAX_AGE_MS }))

/**
 * Loads one human agent by id (fresh copy for the details view).
 * API: GET team/agents/:id. Admin only.
 * Used in: pages/admin/team/AgentDetailsModal.jsx.
 */
export const fetchAgent = createApiThunk('team/fetchAgent', (id, { signal }) => apiGet(agentPath(id), {}, { signal, maxAge: 30 * 1000 }))

/**
 * Creates an agent ({ name, email, phone?, password? }); without a password the server emails a setup code.
 * API: POST team/agents (pathObj.TEAM_AGENTS). Admin only.
 * Used in: pages/admin/team/AgentFormModal.jsx (create mode).
 */
export const createAgent = createApiThunk('team/createAgent', (payload) => apiPostIdempotent(pathObj.TEAM_AGENTS, payload))

/**
 * Emails an existing agent a fresh 6-digit setup code; resolves with { id, email }.
 * API: POST team/agents/:id/send-code. Admin only.
 * Used in: pages/admin/team/AgentFormModal.jsx (edit mode, "Email a setup code" button).
 */
export const sendAgentSetupCode = createApiThunk('team/sendAgentSetupCode', (id) => apiPost(`${agentPath(id)}/send-code`, {}))

/**
 * Updates an agent ({ id, name?, email?, phone?, password? }); returns the updated agent.
 * API: PATCH team/agents/:id. Admin only.
 * Used in: pages/admin/team/AgentFormModal.jsx (edit mode).
 */
export const updateAgent = createApiThunk('team/updateAgent', ({ id, ...body }) => apiPatch(agentPath(id), body))

/**
 * Deactivates an agent (they are signed out and can no longer sign in); returns the updated agent.
 * API: POST team/agents/:id/deactivate. Admin only.
 * Used in: pages/admin/team/Team.jsx (Deactivate confirmation).
 */
export const deactivateAgent = createApiThunk('team/deactivateAgent', (id) => apiPost(`${agentPath(id)}/deactivate`, {}))

/**
 * Switches a deactivated agent back on; returns the updated agent (status 'active', or 'pending_verification' when they never set a password).
 * API: POST team/agents/:id/reactivate. Admin only.
 * Used in: pages/admin/team/Team.jsx (Reactivate button, agent details).
 */
export const reactivateAgent = createApiThunk('team/reactivateAgent', (id) => apiPost(`${agentPath(id)}/reactivate`, {}))

/**
 * The live sign-ins of an agent ([{ id, ip, userAgent, lastSeenAt, createdAt, expiresAt }], newest first). Never cached: the list must be current.
 * API: GET team/agents/:id/sessions. Admin only.
 * Used in: pages/admin/team/AgentSessions.jsx.
 */
export const fetchAgentSessions = createApiThunk('team/fetchAgentSessions', (id, { signal }) => apiGet(`${agentPath(id)}/sessions`, {}, { signal }))

/**
 * Signs the agent out everywhere: ends every live session and closes their inbox connection; resolves with { revoked }.
 * API: POST team/agents/:id/sessions/revoke. Admin only.
 * Used in: pages/admin/team/AgentSessions.jsx ("Sign out everywhere").
 */
export const revokeAgentSessions = createApiThunk('team/revokeAgentSessions', (id) => apiPost(`${agentPath(id)}/sessions/revoke`, {}))

/**
 * Permanently deletes an agent; their open conversations return to the unassigned queue. Returns { id }.
 * API: POST team/agents/:id/delete. Admin only.
 * Used in: pages/admin/team/Team.jsx (Delete confirmation).
 */
export const deleteAgent = createApiThunk('team/deleteAgent', (id) => apiPost(`${agentPath(id)}/delete`, {}))
