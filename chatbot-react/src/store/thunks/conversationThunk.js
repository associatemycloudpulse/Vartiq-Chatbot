// Inbox/conversation API thunks (list page, thread page, overview, reply, status, assign, tags, urgency, read). Results handled in store/slices/conversationSlice.js.
// Imported by: store/slices/conversationSlice.js, layouts/AdminLayout.jsx, pages/admin/inbox/*.
import { pathObj } from 'services/apiPath'
import { apiGet, apiPost, apiPostIdempotent } from 'services/httpServices'
import { emitAgentAction } from 'services/socket'
import { createApiThunk } from './createApiThunk'

/**
 * Runs an inbox action over the live agent socket (authorized by the server for every action), or through the REST
 * `fallback` while the socket is offline. A timeout or server refusal is not retried over REST, so a message that
 * may already be saved is never sent twice. Returns an axios-like `{ data: { data } }` so createApiThunk unwraps
 * both paths the same way.
 * Used in: this file (sendMessage, markConversationRead).
 */
const socketOrRest = async (event, body, fallback) => {
  try {
    return { data: { data: await emitAgentAction(event, body) } }
  } catch (err) {
    if (err.code === 'offline') return fallback()
    throw err
  }
}

// Conversations asked for in one page, and the most a refresh re-reads (what the agent has scrolled through so far).
// Used in: this file (fetchConversations).
const PAGE_SIZE = 30
const MAX_REFRESH = 100

/**
 * Loads one page of conversations (with their contact, no messages) into `conversation.conversations`. The server
 * applies the status / tab / tag / ad / SLA / urgency / search filters and the sort that are set in the store; `{ append: true }`
 * asks for the next page after the ones already loaded (sending the `nextCursor` the last answer carried as `before`),
 * otherwise the list is read again from the start (as many as are loaded, so a background refresh does not shorten it).
 * The answer also carries `hasMore`, `nextCursor` and, for a list read from the start, the tab counts.
 * API: GET conversations/list (pathObj.CONVERSATION_LIST).
 * Used in: layouts/AdminLayout.jsx (first load, reconnect, live refresh), pages/admin/inbox/ConversationList.jsx
 * (filter changes, "Load more").
 */
export const fetchConversations = createApiThunk('conversation/fetchConversations', (arg, { getState, signal }) => {
  const { conversations, nextCursor, statusFilter, assigneeTab, tagFilter, adFilter, slaFilter, priorityFilter, sortBy, search } = getState().conversation
  const append = Boolean(arg?.append)
  return apiGet(pathObj.CONVERSATION_LIST, {
    status: statusFilter,
    tab: assigneeTab,
    tag: tagFilter || undefined,
    ad: adFilter || undefined,
    sla: slaFilter || undefined,
    priority: priorityFilter,
    q: search.trim() || undefined,
    sort: sortBy,
    before: append ? nextCursor || undefined : undefined,
    limit: append ? PAGE_SIZE : Math.min(Math.max(conversations.length, PAGE_SIZE), MAX_REFRESH),
  }, { signal })
})

/**
 * Loads a page of one thread ({ conversationId, before }): the newest messages, or the ones older than the message id
 * `before`. The slice merges them into `conversation.threads`.
 * API: GET conversations/messages (pathObj.CONVERSATION_MESSAGES).
 * Used in: pages/admin/inbox/Conversations.jsx (opening a conversation), ConversationThread.jsx ("Earlier messages"),
 * layouts/AdminLayout.jsx (after reconnecting).
 */
export const fetchMessages = createApiThunk('conversation/fetchMessages', ({ conversationId, before }, { signal }) =>
  apiGet(pathObj.CONVERSATION_MESSAGES, { conversationId, before }, { signal }),
)

/**
 * Loads the dashboard / sidebar numbers (open, pending, unassigned, unattended, longest waits, workload, tags) over
 * every conversation, not just the loaded page.
 * API: GET conversations/overview (pathObj.CONVERSATION_OVERVIEW).
 * Used in: layouts/AdminLayout.jsx.
 */
export const fetchOverview = createApiThunk('conversation/fetchOverview', (arg, { signal }) =>
  apiGet(pathObj.CONVERSATION_OVERVIEW, {}, { signal }),
)

/**
 * Sends an agent reply or private note ({ conversationId, text, isPrivate, idempotencyKey? }); the slice appends it and
 * clears the draft. The same key goes over the socket and the REST fallback, so a send whose answer was lost and is
 * retried either way is saved once (chatbot-server middleware/idempotency.js).
 * Socket: 'conversation:send-message'; offline fallback: POST conversations/send-message (pathObj.SEND_MESSAGE).
 * Used in: pages/admin/inbox/ConversationThread.jsx (Send button / reply box).
 */
export const sendMessage = createApiThunk('conversation/sendMessage', ({ idempotencyKey, ...body }) =>
  socketOrRest('conversation:send-message', { ...body, idempotencyKey }, () =>
    apiPostIdempotent(pathObj.SEND_MESSAGE, { ...body, idempotencyKey }),
  ),
)

/**
 * Sends a Messenger reply again that Meta did not take ({ messageId }). The server answers with the message, now
 * 'pending', and pushes 'sent' or 'failed' when Meta answers.
 * API: POST conversations/retry-message (pathObj.RETRY_MESSAGE).
 * Used in: pages/admin/inbox/ConversationThread.jsx ("Retry" button on a failed reply).
 */
export const retryMessage = createApiThunk('conversation/retryMessage', (messageId) =>
  apiPost(pathObj.RETRY_MESSAGE, { messageId }),
)

/**
 * Resolves or reopens a conversation ({ conversationId, status }).
 * API: POST conversations/status (pathObj.CONVERSATION_STATUS).
 * Used in: pages/admin/inbox/ConversationThread.jsx (Resolve / Reopen button).
 */
export const changeConversationStatus = createApiThunk('conversation/changeStatus', (body) =>
  apiPost(pathObj.CONVERSATION_STATUS, body),
)

/**
 * Assigns the conversation to a teammate ({ conversationId, assigneeId }).
 * API: POST conversations/assign (pathObj.ASSIGN_CONVERSATION).
 * Used in: pages/admin/inbox/ConversationThread.jsx (Assign menu).
 */
export const assignConversation = createApiThunk('conversation/assign', (body) =>
  apiPost(pathObj.ASSIGN_CONVERSATION, body),
)

/**
 * Replaces the conversation's tags ({ conversationId, labels }); the slice stores the returned conversation.
 * API: POST conversations/labels (pathObj.CONVERSATION_LABELS).
 * Used in: pages/admin/inbox/ContactPanel.jsx (tag editor).
 */
export const setConversationLabels = createApiThunk('conversation/setLabels', (body) =>
  apiPost(pathObj.CONVERSATION_LABELS, body),
)

/**
 * Snoozes the conversation until a time ({ conversationId, until } with `until` in milliseconds); the slice stores the
 * returned conversation. It comes back to open at that time or when the customer writes.
 * API: POST conversations/snooze (pathObj.CONVERSATION_SNOOZE).
 * Used in: pages/admin/inbox/ConversationThread.jsx (Snooze menu).
 */
export const snoozeConversation = createApiThunk('conversation/snooze', (body) => apiPost(pathObj.CONVERSATION_SNOOZE, body))

/**
 * Sets the conversation's urgency ({ conversationId, priority }).
 * API: POST conversations/priority (pathObj.CONVERSATION_PRIORITY).
 * Used in: pages/admin/inbox/ConversationThread.jsx (urgency menu).
 */
export const setConversationPriority = createApiThunk('conversation/setPriority', (body) =>
  apiPost(pathObj.CONVERSATION_PRIORITY, body),
)

/**
 * Marks a conversation as read on the server (unread count is reset locally by setActiveConversation).
 * Socket: 'conversation:read'; offline fallback: POST conversations/read (pathObj.READ_CONVERSATION).
 * Used in: pages/admin/inbox/Conversations.jsx (when opening a conversation with unread messages).
 */
export const markConversationRead = createApiThunk('conversation/markRead', (conversationId) =>
  socketOrRest('conversation:read', { conversationId }, () => apiPost(pathObj.READ_CONVERSATION, { conversationId })),
)
