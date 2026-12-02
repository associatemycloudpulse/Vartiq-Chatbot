// Conversation-level access control for the inbox (on top of the route permissions in middleware/requireRole.js).
// Admin (conversation:view_all): every conversation in the workspace.
// Agent: conversations assigned to them, plus the unassigned queue when their role has conversation:queue.
// The same rule exists as a MongoDB filter (REST queries) and as a check on a loaded document (socket pushes);
// tests/conversationAccess.test.js keeps the two in sync.
// Imported by services/conversationService.js and socket/index.js.
import constant from './constant.js'
import { hasPermission } from '../middleware/requireRole.js'

const { permission } = constant

// A conversation nobody has taken: no user account and no teammate name (older records use names only).
// Used in: this file (conversationAccessFilter).
const UNASSIGNED = Object.freeze({ assignee: null, assigneeName: null })

// Filter that matches no document. Used in: this file (conversationAccessFilter).
const NOTHING = Object.freeze({ _id: { $in: [] } })

/**
 * MongoDB filter for the conversations `user` may read and act on. Combine it with other conditions through
 * `$and` (never spread it into an object that has its own `_id` / `$or`).
 * Used in: services/conversationService.js (list, findConversation) and socket/index.js (conversation:join).
 */
export const conversationAccessFilter = (user) => {
  if (!user?._id || !hasPermission(user, permission.conversationView)) return NOTHING
  if (hasPermission(user, permission.conversationViewAll)) return {}
  const own = { assignee: user._id }
  return hasPermission(user, permission.conversationQueue) ? { $or: [own, UNASSIGNED] } : own
}

/**
 * True when `user` may read the conversation. `conversation` only needs `assignee` (id or populated user)
 * and `assigneeName`, so a snapshot taken before a reassignment can be checked too.
 * Used in: socket/index.js (emitConversationToAgents).
 */
export const canAccessConversation = (user, conversation) => {
  if (!user?._id || !conversation || !hasPermission(user, permission.conversationView)) return false
  if (hasPermission(user, permission.conversationViewAll)) return true
  const assigneeId = conversation.assignee?._id ?? conversation.assignee
  if (assigneeId != null) return String(assigneeId) === String(user._id)
  // `== null` matches null and missing, exactly like the `{ assigneeName: null }` query in UNASSIGNED.
  return conversation.assigneeName == null && hasPermission(user, permission.conversationQueue)
}
