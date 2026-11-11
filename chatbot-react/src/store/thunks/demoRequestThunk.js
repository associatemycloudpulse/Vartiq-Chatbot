// Demo request API thunks (admin only): the Contact us form submissions. Callers keep the list in component state.
// Imported by: pages/admin/demoRequests/DemoRequests.jsx.
import { pathObj } from 'services/apiPath'
import { apiGet, apiPost } from 'services/httpServices'
import { createApiThunk } from './createApiThunk'

/**
 * Loads one page of demo requests, newest first ({ status?, q?, before? }: 'all' / 'new' / 'contacted', search text and
 * the `nextCursor` of the previous page). Resolves with { requests, hasMore, nextCursor, counts? } (counts on the first
 * page only).
 * API: GET demo-requests/list (pathObj.DEMO_REQUEST_LIST).
 * Used in: pages/admin/demoRequests/DemoRequests.jsx.
 */
export const fetchDemoRequests = createApiThunk('demoRequest/fetch', (params = {}, { signal }) =>
  apiGet(pathObj.DEMO_REQUEST_LIST, params, { signal }),
)

/**
 * Approves an open request: the server creates a time-limited demo account and emails its setup code. Resolves with the
 * updated request (status 'approved', with its `account`).
 * API: POST demo-requests/approve (pathObj.DEMO_REQUEST_APPROVE).
 * Used in: pages/admin/demoRequests/DemoRequests.jsx.
 */
export const approveDemoRequest = createApiThunk('demoRequest/approve', (id) => apiPost(pathObj.DEMO_REQUEST_APPROVE, { id }))

/**
 * Rejects an open request ({ id, reason? }); resolves with the updated request.
 * API: POST demo-requests/reject (pathObj.DEMO_REQUEST_REJECT).
 * Used in: pages/admin/demoRequests/DemoRequests.jsx.
 */
export const rejectDemoRequest = createApiThunk('demoRequest/reject', (body) => apiPost(pathObj.DEMO_REQUEST_REJECT, body))

/**
 * Withdraws an approved demo (the account stops working at once); resolves with the updated request.
 * API: POST demo-requests/revoke (pathObj.DEMO_REQUEST_REVOKE).
 * Used in: pages/admin/demoRequests/DemoRequests.jsx.
 */
export const revokeDemoRequest = createApiThunk('demoRequest/revoke', (id) => apiPost(pathObj.DEMO_REQUEST_REVOKE, { id }))

/**
 * Loads the audit trail of one request, newest first: { entries: [{ id, action, actorLabel, createdAt, meta }] }.
 * API: POST demo-requests/history (pathObj.DEMO_REQUEST_HISTORY; a read, so it can be cancelled).
 * Used in: pages/admin/demoRequests/DemoRequests.jsx (expanded request).
 */
export const fetchDemoHistory = createApiThunk('demoRequest/history', (id, { signal }) =>
  apiPost(pathObj.DEMO_REQUEST_HISTORY, { id }, {}, { signal }),
)

/**
 * Marks a demo request 'new' or 'contacted' ({ id, status }); resolves with the updated request.
 * API: POST demo-requests/status (pathObj.DEMO_REQUEST_STATUS).
 * Used in: pages/admin/demoRequests/DemoRequests.jsx.
 */
export const setDemoRequestStatus = createApiThunk('demoRequest/setStatus', (body) =>
  apiPost(pathObj.DEMO_REQUEST_STATUS, body),
)

/**
 * Deletes a demo request.
 * API: POST demo-requests/delete (pathObj.DEMO_REQUEST_DELETE).
 * Used in: pages/admin/demoRequests/DemoRequests.jsx.
 */
export const deleteDemoRequest = createApiThunk('demoRequest/delete', (id) =>
  apiPost(pathObj.DEMO_REQUEST_DELETE, { id }),
)
