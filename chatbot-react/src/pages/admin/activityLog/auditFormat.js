// Small helpers that turn an audit entry into text for the Activity log page (kept apart so they can be tested).
// Imported by: pages/admin/activityLog/ActivityLog.jsx.

// A MongoDB id: 24 hex characters. Used in: this file (shortId).
const OBJECT_ID = /^[0-9a-f]{24}$/i

/**
 * Translation key of an action name: 'agent.deleted' -> 'audit.actions.agent_deleted' (locales/en.json).
 * Used in: pages/admin/activityLog/ActivityLog.jsx (rows and the action filter).
 */
export const actionKey = (action) => `audit.actions.${String(action).replace('.', '_')}`

/**
 * The part of an action before the dot ('agent.deleted' -> 'agent'), which groups the actions.
 * Used in: pages/admin/activityLog/ActivityLog.jsx (badge).
 */
export const categoryOf = (action) => String(action).split('.')[0]

/**
 * A long id as '…' plus its last 6 characters (an id means little to read in full); any other text is returned as it is.
 * Used in: this file (metaParts).
 */
export const shortId = (value) => (typeof value === 'string' && OBJECT_ID.test(value) ? `…${value.slice(-6)}` : value)

/**
 * The extra facts of an entry as [{ key, value }]: text, a number, a yes / no, or a list of text. Ids are shortened. Empty
 * or missing facts give an empty list.
 * Used in: pages/admin/activityLog/ActivityLog.jsx (details of a row).
 */
export const metaParts = (meta) =>
  Object.entries(meta ?? {})
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => ({ key, value: Array.isArray(value) ? value.map(shortId) : shortId(value) }))

/**
 * Entries (newest first) grouped by the calendar day they happened on, in the viewer's own time zone: [{ day: 'YYYY-MM-DD', entries }].
 * The order is kept, so the newest day comes first. Used in: pages/admin/activityLog/ActivityLog.jsx (day headings).
 */
export const groupByDay = (entries) => {
  const pad = (value) => String(value).padStart(2, '0')
  const days = []
  for (const entry of entries) {
    const date = new Date(entry.createdAt)
    const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    const last = days.at(-1)
    if (last?.day === day) last.entries.push(entry)
    else days.push({ day, entries: [entry] })
  }
  return days
}

/**
 * Lets a long email wrap after the "@" instead of in the middle of a word (adds an invisible break point there).
 * Used in: pages/admin/activityLog/ActivityLog.jsx (who and done-to columns).
 */
export const softBreaks = (text) => (typeof text === 'string' ? text.replace(/@/g, '@\u200b') : text)
