// Workspace settings API thunks (Settings → General). The settings are kept in the tab's own state, not in the store.
// Imported by: pages/admin/settings/GeneralTab.jsx.
import { pathObj } from 'services/apiPath'
import { apiGet, apiPut } from 'services/httpServices'
import { createApiThunk } from './createApiThunk'

/**
 * Loads the workspace settings and the languages the server can answer in: { settings, languages }.
 * API: GET workspace (pathObj.WORKSPACE).
 * Used in: pages/admin/settings/GeneralTab.jsx (on open).
 */
export const fetchWorkspace = createApiThunk('workspace/fetchWorkspace', (arg, { signal }) => apiGet(pathObj.WORKSPACE, {}, { signal, maxAge: 60 * 1000 }))

/**
 * Saves the workspace name, language and auto-resolve rule ({ name, language, autoResolve }); returns the saved copy.
 * API: PUT workspace/update (pathObj.WORKSPACE_UPDATE).
 * Used in: pages/admin/settings/GeneralTab.jsx (Save settings).
 */
export const saveWorkspace = createApiThunk('workspace/saveWorkspace', (body) => apiPut(pathObj.WORKSPACE_UPDATE, body))
