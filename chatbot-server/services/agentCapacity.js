// The rules for who may be given a conversation, shared by automatic assignment (services/assignmentService.js) and manual
// assignment (services/conversationService.js), so both enforce the same thing on the server:
// - an agent with no live inbox connection, or who chose Offline, is never given a conversation;
// - automatic assignment also skips an agent who chose Busy (an admin or colleague may still hand them one by hand);
// - nobody is given a conversation once they hold their limit of open conversations (their own limit, else the workspace's).
// A conversation counts against the limit while it is open; resolved, pending and snoozed ones do not.
// Imported by services/assignmentService.js and services/conversationService.js.
import constant from '../helpers/constant.js'
import Conversation from '../models/conversation.model.js'
import WorkspaceSettings, { WORKSPACE_KEY } from '../models/workspaceSettings.model.js'

const { availability, conversationStatus } = constant

/**
 * The workspace's limit of open conversations per agent (Settings → General). Read from the database each time, so a change
 * applies at once on every API process.
 * Used in: this file (limitFor) and services/assignmentService.js, services/conversationService.js, socket/index.js.
 */
export const workspaceLimit = async () => {
  const settings = await WorkspaceSettings.findOne({ key: WORKSPACE_KEY }).select('assignment').lean()
  return settings?.assignment?.maxActiveConversations ?? constant.assignment.defaultMaxActive
}

/**
 * One agent's limit: their own when they have one, else the workspace's `workspaceMax`.
 * Used in: services/assignmentService.js, services/conversationService.js, socket/index.js.
 */
export const limitOf = (agent, workspaceMax) => agent.maxActiveConversations ?? workspaceMax

/**
 * Open conversations per agent, for the given agent ids: Map of id (string) -> number (missing = 0).
 * Used in: services/assignmentService.js, services/conversationService.js.
 */
export const openCounts = async (agentIds) => {
  if (!agentIds.length) return new Map()
  const rows = await Conversation.aggregate([
    { $match: { status: conversationStatus.open, assignee: { $in: agentIds } } },
    { $group: { _id: '$assignee', open: { $sum: 1 } } },
  ])
  return new Map(rows.map((row) => [String(row._id), row.open]))
}

/**
 * Why an agent may not be given a conversation right now, or null when they may:
 * - 'offline': no live inbox connection (`connected` false), or they chose Offline;
 * - 'busy': they chose Busy and the assignment is automatic (`manual` false);
 * - 'full': `open` conversations already reach their `limit`.
 * An account from before availability existed has none and counts as Online.
 * Used in: services/assignmentService.js, services/conversationService.js.
 */
export const refusalFor = ({ agent, connected, open, limit, manual }) => {
  const chosen = agent.availability || availability.online
  if (!connected || chosen === availability.offline) return 'offline'
  if (!manual && chosen === availability.busy) return 'busy'
  if (open >= limit) return 'full'
  return null
}

/**
 * True when the open `conversation`, which has just been given to `agentId`, fits within `limit`. It looks at every open
 * conversation of that agent given before this one (earlier `assignedAt`, or the same moment and a smaller id): this one stays
 * only if fewer than `limit` of them are ahead of it. Two requests that race for the last free place are ordered the same way
 * by every API process, so exactly one keeps it and the other is told it does not fit. A conversation that is not open does
 * not count against the limit.
 * Used in: services/assignmentService.js (autoAssign, moveTo) and services/conversationService.js (assign).
 */
export const fitsWithinLimit = async (conversation, agentId, limit) => {
  if (conversation.status !== conversationStatus.open) return true
  const mine = conversation.assignedAt
  const ahead = await Conversation.countDocuments({
    assignee: agentId,
    status: conversationStatus.open,
    _id: { $ne: conversation._id },
    $or: [{ assignedAt: null }, { assignedAt: { $lt: mine } }, { assignedAt: mine, _id: { $lt: conversation._id } }],
  })
  return ahead < limit
}

/**
 * Puts a conversation back the way it was before it was given away (`previous`: { assignee, assigneeName, assignedAt }). It only
 * applies while the conversation is still the one that was just assigned (same assignee and moment), so nothing a person did
 * in between is overwritten. Returns true when it was put back.
 * Used in: services/assignmentService.js, services/conversationService.js.
 */
export const putBack = async (conversation, previous) => {
  const { matchedCount } = await Conversation.updateOne(
    { _id: conversation._id, assignee: conversation.assignee, assignedAt: conversation.assignedAt },
    { $set: { assignee: previous.assignee ?? null, assigneeName: previous.assigneeName ?? null, assignedAt: previous.assignedAt ?? null } },
  )
  return matchedCount > 0
}

// Tail of the queue of assignment decisions in this process. Used in: this file (inOrder).
let queue = Promise.resolve()

/**
 * Runs `task` after every earlier task passed to it has finished, one at a time (a failed task does not stop the ones after
 * it). Automatic assignments go through it, so two conversations that arrive together in one process are given out in turn
 * instead of both seeing the same "least busy" agent. Other API processes are covered by fitsWithinLimit.
 * Used in: services/assignmentService.js (autoAssign, runReassign).
 */
export const inOrder = (task) => {
  const run = queue.then(task, task)
  queue = run.catch(() => {})
  return run
}
