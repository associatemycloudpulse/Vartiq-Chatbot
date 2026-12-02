// Campaign API thunks (admin only). Callers keep the results in component state.
// Imported by: pages/admin/campaigns/*.
import { pathObj } from 'services/apiPath'
import { apiGet, apiPost, apiPostIdempotent } from 'services/httpServices'
import { createApiThunk } from './createApiThunk'

/**
 * Loads every campaign with its ad-set count and summed delivery numbers.
 * API: GET campaigns/list (pathObj.CAMPAIGN_LIST).
 * Used in: pages/admin/campaigns/Campaigns.jsx.
 */
export const fetchCampaigns = createApiThunk('campaign/fetchCampaigns', (arg, { signal }) => apiGet(pathObj.CAMPAIGN_LIST, {}, { signal }))

/**
 * Loads one campaign with its ad sets ({ campaign, adSets }).
 * API: POST campaigns/detail (pathObj.CAMPAIGN_DETAIL).
 * Used in: pages/admin/campaigns/CampaignDetail.jsx (on open and while an ad set is sending).
 */
export const fetchCampaign = createApiThunk('campaign/fetchCampaign', (id, { signal }) =>
  apiPost(pathObj.CAMPAIGN_DETAIL, { id }, {}, { signal }),
)

/**
 * Creates or updates a campaign ({ id?, name, objective, description }).
 * Accepts an `idempotencyKey` (helpers/idempotencyKey.js) so a retried submit is not saved twice.
 * API: POST campaigns/save (pathObj.CAMPAIGN_SAVE).
 * Used in: pages/admin/campaigns/CampaignFormModal.jsx.
 */
export const saveCampaign = createApiThunk('campaign/saveCampaign', (payload) => apiPostIdempotent(pathObj.CAMPAIGN_SAVE, payload))

/**
 * Deletes a campaign and its ad sets.
 * API: POST campaigns/delete (pathObj.CAMPAIGN_DELETE).
 * Used in: pages/admin/campaigns/Campaigns.jsx and CampaignDetail.jsx.
 */
export const deleteCampaign = createApiThunk('campaign/deleteCampaign', (id) => apiPost(pathObj.CAMPAIGN_DELETE, { id }))

/**
 * Checks one chunk of rows of a bulk campaign upload for the preview ({ fileSize, rows }) without saving; resolves with
 * { results: [{ row, reason, existing }] }.
 * API: POST campaigns/import/check (pathObj.CAMPAIGN_IMPORT_CHECK).
 * Used in: pages/admin/campaigns/CampaignImportModal.jsx (step 3, preview).
 */
export const checkCampaignImport = createApiThunk('campaign/checkCampaignImport', (payload) => apiPost(pathObj.CAMPAIGN_IMPORT_CHECK, payload))

/**
 * Imports one chunk of a bulk campaign upload ({ fileSize, campaigns: [{ campaignId?, rows }] }): a campaign per group of rows, each row a
 * draft ad set. Nothing is launched or sent. Accepts an `idempotencyKey` (helpers/idempotencyKey.js), so a retried chunk is not imported
 * twice. Resolves with { results: [{ campaignId, createdCampaign, created, skipped, errors: [{ row, reason }] }] }.
 * API: POST campaigns/import (pathObj.CAMPAIGN_IMPORT).
 * Used in: pages/admin/campaigns/CampaignImportModal.jsx.
 */
export const importCampaigns = createApiThunk('campaign/importCampaigns', (payload) => apiPostIdempotent(pathObj.CAMPAIGN_IMPORT, payload))

/**
 * Counts the contacts an audience ({ labels, company }) reaches.
 * API: POST ad-sets/audience (pathObj.ADSET_AUDIENCE).
 * Used in: pages/admin/campaigns/AdSetFormModal.jsx (live "reaches N contacts" line).
 */
export const countAudience = createApiThunk('campaign/countAudience', (audience, { signal }) =>
  apiPost(pathObj.ADSET_AUDIENCE, { audience }, {}, { signal }),
)

/**
 * Creates or updates a draft ad set ({ id? | campaignId, name, audience, subject, body, scheduledAt }).
 * Accepts an `idempotencyKey` (helpers/idempotencyKey.js) so a retried submit is not saved twice.
 * API: POST ad-sets/save (pathObj.ADSET_SAVE).
 * Used in: pages/admin/campaigns/AdSetFormModal.jsx.
 */
export const saveAdSet = createApiThunk('campaign/saveAdSet', (payload) => apiPostIdempotent(pathObj.ADSET_SAVE, payload))

/**
 * Deletes an ad set.
 * API: POST ad-sets/delete (pathObj.ADSET_DELETE).
 * Used in: pages/admin/campaigns/CampaignDetail.jsx.
 */
export const deleteAdSet = createApiThunk('campaign/deleteAdSet', (id) => apiPost(pathObj.ADSET_DELETE, { id }))

/**
 * Launches a draft ad set ({ id, idempotencyKey? }): sends now, or schedules it when it has a schedule time.
 * Resolves with { adSet, scheduled }. The key makes a retried launch replay the first answer instead of failing.
 * API: POST ad-sets/launch (pathObj.ADSET_LAUNCH).
 * Used in: pages/admin/campaigns/CampaignDetail.jsx.
 */
export const launchAdSet = createApiThunk('campaign/launchAdSet', (payload) => apiPostIdempotent(pathObj.ADSET_LAUNCH, payload))

/**
 * Cancels a scheduled ad set (back to a draft).
 * API: POST ad-sets/cancel (pathObj.ADSET_CANCEL).
 * Used in: pages/admin/campaigns/CampaignDetail.jsx.
 */
export const cancelAdSet = createApiThunk('campaign/cancelAdSet', (id) => apiPost(pathObj.ADSET_CANCEL, { id }))

/**
 * Loads the report of every campaign: { totals, campaigns } with counts (sent, failed, opened, clicked, unsubscribed) and rates.
 * API: GET campaigns/report (pathObj.CAMPAIGN_REPORT).
 * Used in: pages/admin/campaigns/CampaignReports.jsx.
 */
export const fetchCampaignReport = createApiThunk('campaign/fetchCampaignReport', (arg, { signal }) =>
  apiGet(pathObj.CAMPAIGN_REPORT, {}, { signal }),
)

/**
 * Loads the report of one campaign: { campaign, totals, adSets, failureReasons }.
 * API: POST campaigns/report/detail (pathObj.CAMPAIGN_REPORT_DETAIL).
 * Used in: pages/admin/campaigns/CampaignReports.jsx.
 */
export const fetchCampaignReportDetail = createApiThunk('campaign/fetchCampaignReportDetail', (id, { signal }) =>
  apiPost(pathObj.CAMPAIGN_REPORT_DETAIL, { id }, {}, { signal }),
)
