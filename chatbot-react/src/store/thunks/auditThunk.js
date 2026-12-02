// Audit trail API thunk (admin only, read-only). The page keeps the entries in component state.
// Imported by: pages/admin/activityLog/ActivityLog.jsx.
import { pathObj } from 'services/apiPath'
import { apiGet } from 'services/httpServices'
import { createApiThunk } from './createApiThunk'

/**
 * Loads one page of the audit trail, newest first. Takes the filters ({ action, targetType, actor, target, from, to, tzOffset })
 * and `before` (the `nextCursor` of the previous page); an empty filter is left out of the request. Resolves with
 * { entries, hasMore, nextCursor, actions? } (`actions`: every recorded action name, first page only).
 * API: GET audit/list (pathObj.AUDIT_LIST).
 * Used in: pages/admin/activityLog/ActivityLog.jsx.
 */
export const fetchAuditLog = createApiThunk('audit/fetch', (filters = {}, { signal }) =>
  apiGet(pathObj.AUDIT_LIST, Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== '' && value != null)), { signal }),
)
