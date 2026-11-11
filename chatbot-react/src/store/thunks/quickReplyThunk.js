// Quick reply API thunks (saved answers inserted with "/" in the inbox composer). Results are kept in component state.
// Imported by: pages/admin/inbox/ConversationThread.jsx (picker) and pages/admin/settings/QuickRepliesTab.jsx (manage).
import { pathObj } from 'services/apiPath'
import { apiGet, apiPost, apiPostIdempotent } from 'services/httpServices'
import { createApiThunk } from './createApiThunk'

/**
 * Loads every quick reply ({ id, shortcut, text }), reusing an answer from the last minute (any save or delete forgets it).
 * API: GET quick-replies (pathObj.QUICK_REPLIES).
 * Used in: pages/admin/inbox/ConversationThread.jsx, pages/admin/settings/QuickRepliesTab.jsx.
 */
export const fetchQuickReplies = createApiThunk('quickReply/fetch', (arg, { signal }) => apiGet(pathObj.QUICK_REPLIES, {}, { signal, maxAge: 60 * 1000 }))

/**
 * Creates a quick reply, or updates it when `id` is sent ({ id?, shortcut, text }). Admin only.
 * API: POST quick-replies/save (pathObj.QUICK_REPLY_SAVE).
 * Used in: pages/admin/settings/QuickRepliesTab.jsx (form submit).
 */
export const saveQuickReply = createApiThunk('quickReply/save', (payload) => apiPostIdempotent(pathObj.QUICK_REPLY_SAVE, payload))

/**
 * Deletes a quick reply by id. Admin only.
 * API: POST quick-replies/delete (pathObj.QUICK_REPLY_DELETE).
 * Used in: pages/admin/settings/QuickRepliesTab.jsx (Delete button).
 */
export const deleteQuickReply = createApiThunk('quickReply/delete', (id) => apiPost(pathObj.QUICK_REPLY_DELETE, { id }))
