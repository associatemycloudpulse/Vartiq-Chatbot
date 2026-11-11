// Labels (current language, locales/en.json "campaigns") and badge colors for campaign objectives and ad-set statuses,
// plus datetime-local conversions.
// Imported by: pages/admin/campaigns/*.
import i18n from 'locales/i18n'

/** Campaign objectives (must match the server constant.campaign.objective). Used in: CampaignFormModal.jsx, Campaigns.jsx. */
export const OBJECTIVES = ['awareness', 'promotion', 'announcement', 'follow-up']

/** Objective value -> label. Used in: Campaigns.jsx, CampaignDetail.jsx, CampaignFormModal.jsx. */
export const objectiveLabel = (value) => (OBJECTIVES.includes(value) ? i18n.t(`campaigns.objectives.${value}`) : value)

/** Ad-set status -> badge class; the label is `campaigns.adSetStatus.<status>`. Used in: this file (adSetStatus). */
export const AD_SET_STATUS = {
  draft: 'badge-blue',
  scheduled: 'badge-amber',
  running: 'badge-violet',
  completed: 'badge-green',
  cancelled: 'badge-red',
}

/**
 * The status badge of an ad set. A finished ad set is judged by its delivery: "Failed" when nothing was sent but
 * emails failed, "Completed with errors" when some failed, plain "Completed" otherwise (the server marks every finished
 * ad set completed, whatever the outcome).
 * Used in: CampaignDetail.jsx (Status column).
 */
export const adSetStatus = ({ status, stats }) => {
  if (status === 'completed' && stats.failed > 0) {
    return stats.sent === 0
      ? { label: i18n.t('campaigns.adSetStatus.failed'), badge: 'badge-red' }
      : { label: i18n.t('campaigns.adSetStatus.withErrors'), badge: 'badge-amber' }
  }
  return AD_SET_STATUS[status] && { label: i18n.t(`campaigns.adSetStatus.${status}`), badge: AD_SET_STATUS[status] }
}

/**
 * Millisecond timestamp -> value for <input type="datetime-local"> in the viewer's time zone ('' for none).
 * Used in: AdSetFormModal.jsx.
 */
export const toDateTimeInput = (timestamp) => {
  if (!timestamp) return ''
  const date = new Date(timestamp - new Date(timestamp).getTimezoneOffset() * 60 * 1000)
  return date.toISOString().slice(0, 16)
}

/**
 * <input type="datetime-local"> value -> millisecond timestamp (null for none).
 * Used in: AdSetFormModal.jsx.
 */
export const fromDateTimeInput = (value) => (value ? new Date(value).getTime() : null)
