// Checks for the bulk campaign upload (Excel / CSV, one row per ad set). Pure functions: no database, so every rule here can be tested
// on its own. A row holds the seven template columns (campaign_key, campaign_name, objective, ad_set_name, email_subject, message,
// schedule) plus `scheduledAt`, the schedule as a millisecond timestamp the browser worked out in the admin's own time zone.
// There is no audience column: an imported ad set gets the ad-set default audience (see NO_AUDIENCE).
// Imported by services/campaignService.js and tests/campaignImportRows.test.js.
import constant from './constant.js'

const { campaign: limits, campaignImport } = constant

// The audience every imported ad set gets: the same empty audience the New Ad Set form sends when no tags and no company are typed
// (models/adSet.model.js defaults, validations/schemas.js audienceSchema). Used in: services/campaignService.js (importCampaign).
export const NO_AUDIENCE = Object.freeze({ labels: [], company: '' })

// The schedule text the template asks for: "2030-01-15 09:30" (a "T" instead of the space is accepted). Used in: this file.
const SCHEDULE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/

// How far the browser's timestamp may be from the schedule text read as UTC: every time zone is within UTC-12 .. UTC+14, plus an
// hour of daylight saving. Used in: this file (cleanImportRow).
const MAX_ZONE_SHIFT_MS = 15 * 60 * 60 * 1000

/**
 * A cell as trimmed text ('' for an empty cell).
 * Used in: this file.
 */
const text = (value) => (value === null || value === undefined ? '' : String(value).trim())

/**
 * The spreadsheet line of a row: its `_row`, else its place in the request + 2 (the header is line 1).
 * Used in: services/campaignService.js (checkImport, importCampaign).
 */
export const rowNumberOf = (row, index) => (Number.isInteger(row._row) && row._row > 0 ? row._row : index + 2)

/**
 * The objective a cell means, or null: "Follow up", "follow_up" and "FOLLOW-UP" all mean 'follow-up'.
 * Used in: this file (cleanImportRow).
 */
export const normalizeObjective = (value) => {
  const key = text(value).toLowerCase().replace(/[\s_]+/g, '-')
  const objective = key === 'followup' ? 'follow-up' : key
  return limits.objective.includes(objective) ? objective : null
}

/**
 * The schedule text read as a wall-clock time in UTC (milliseconds), or null when it is not a real date and time
 * ("2030-02-31 10:00" is not).
 * Used in: this file (cleanImportRow).
 */
const wallClock = (value) => {
  const match = SCHEDULE_PATTERN.exec(value)
  if (!match) return null
  const [year, month, day, hour, minute] = match.slice(1).map(Number)
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute))
  const real = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  return real && hour <= 23 && minute <= 59 ? date.getTime() : null
}

/**
 * Checks one row. Resolves to { fields } or { reason }, where the reason is a code the React app translates
 * (campaignImport.reason.<code>). Required: campaign_key, campaign_name, objective, ad_set_name, email_subject, message; the
 * schedule is optional, but when given it must be a real "YYYY-MM-DD HH:mm" time in the future. Text that is too long is refused,
 * never cut short. The key is returned lower-case, so "Spring" and "spring" are one campaign.
 * Used in: services/campaignService.js (checkImport, importCampaign) and tests/campaignImportRows.test.js.
 */
export const cleanImportRow = (row, now = Date.now()) => {
  const key = text(row.campaign_key)
  if (!key) return { reason: 'missing_campaign_key' }
  if (key.length > campaignImport.keyMax) return { reason: 'campaign_key_too_long' }

  const campaignName = text(row.campaign_name)
  if (!campaignName) return { reason: 'missing_campaign_name' }
  if (campaignName.length > limits.nameMaxLength) return { reason: 'campaign_name_too_long' }

  if (!text(row.objective)) return { reason: 'missing_objective' }
  const objective = normalizeObjective(row.objective)
  if (!objective) return { reason: 'invalid_objective' }

  const adSetName = text(row.ad_set_name)
  if (!adSetName) return { reason: 'missing_ad_set_name' }
  if (adSetName.length > limits.nameMaxLength) return { reason: 'ad_set_name_too_long' }

  const subject = text(row.email_subject)
  if (!subject) return { reason: 'missing_subject' }
  if (subject.length > limits.subjectMaxLength) return { reason: 'subject_too_long' }

  const body = text(row.message)
  if (!body) return { reason: 'missing_message' }
  if (body.length > limits.bodyMaxLength) return { reason: 'message_too_long' }

  let scheduledAt = null
  const schedule = text(row.schedule)
  if (schedule) {
    const wall = wallClock(schedule)
    const sent = typeof row.scheduledAt === 'number' ? row.scheduledAt : Number.NaN
    if (wall === null || !Number.isFinite(sent) || Math.abs(sent - wall) > MAX_ZONE_SHIFT_MS) return { reason: 'invalid_schedule' }
    // The same rule as the New Ad Set form and launching an ad set: a schedule must be in the future.
    if (sent <= now) return { reason: 'schedule_in_past' }
    scheduledAt = sent
  }

  return { fields: { key: key.toLowerCase(), campaignName, objective, adSetName, subject, body, scheduledAt } }
}
