// Small date/time and name formatting helpers for lists, tables and avatars, in the current language
// (units from locales/en.json "time", dates through Intl with locales/i18n.js currentLocale).
// Imported by: dashboard pages, help center article page, components/productPreview/ProductPreview.jsx, components/shared/Avatar/Avatar.jsx.
import i18n, { currentLocale } from 'locales/i18n'

/**
 * A number with a short unit in the current language: unit('m', 5) -> "5m" / "5 मि".
 * Used in: this file and helpers/sla.js.
 */
export const unit = (name, value) => i18n.t(`time.${name}`, { value })

/**
 * Short age of a timestamp: "now", "5m", "3h" or "2d".
 * Used in: pages/admin/inbox/ConversationList.jsx (last message time),
 * components/productPreview/ProductPreview.jsx (inbox preview), and this file (relativeTime).
 */
export function timeAgo(timestamp) {
  const minutes = Math.max(0, Math.round((Date.now() - timestamp) / 60000))
  if (minutes < 1) return i18n.t('time.now')
  if (minutes < 60) return unit('m', minutes)
  const hours = Math.round(minutes / 60)
  if (hours < 24) return unit('h', hours)
  const days = Math.round(hours / 24)
  return unit('d', days)
}

/**
 * Readable age of a timestamp: "just now" or "5m ago".
 * Used in: pages/admin/contacts/Contacts.jsx (last activity), pages/admin/inbox/ContactPanel.jsx (first seen),
 * pages/admin/helpCenterAdmin/HelpCenterAdmin.jsx (updated),
 * components/productPreview/ProductPreview.jsx (contacts tab).
 */
export function relativeTime(timestamp) {
  if (Date.now() - timestamp < 30000) return i18n.t('time.justNow')
  return i18n.t('time.ago', { time: timeAgo(timestamp) })
}

/**
 * Clock time of a timestamp, e.g. "3:45 PM".
 * Used in: pages/admin/inbox/ConversationThread.jsx (message time).
 */
export function formatClock(timestamp) {
  return new Date(timestamp).toLocaleTimeString(currentLocale(), { hour: 'numeric', minute: '2-digit' })
}

/**
 * Calendar date of a timestamp, e.g. "Oct 15, 2026".
 * Used in: pages/helpCenter/article/Article.jsx ("Updated" date), pages/admin/team/Team.jsx (Created column).
 */
export function formatDate(timestamp) {
  return new Date(timestamp).toLocaleDateString(currentLocale(), { month: 'short', day: 'numeric', year: 'numeric' })
}

/**
 * Date and clock time of a timestamp or ISO date string, e.g. "Oct 15, 2026, 3:45 PM"; "—" when missing.
 * Used in: pages/admin/team/AgentDetailsModal.jsx (created / updated).
 */
export function formatDateTime(timestamp) {
  if (!timestamp) return '—'
  return new Date(timestamp).toLocaleString(currentLocale(), { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}

/**
 * Up to two uppercase initials from a name, e.g. "Ananya Rao" -> "AR".
 * Used in: components/shared/Avatar/Avatar.jsx (avatar text).
 */
export function initials(name = '') {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('')
}

/**
 * Compact length of a duration in seconds: "45s", "12m", "3h 20m", "2d 4h"; "—" when there is no value.
 * Used in: pages/admin/reports/Reports.jsx (first reply / resolution times).
 */
export function formatDuration(seconds) {
  if (seconds == null) return '—'
  const total = Math.round(seconds)
  if (total < 60) return unit('s', total)
  const minutes = Math.round(total / 60)
  if (minutes < 60) return unit('m', minutes)
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return minutes % 60 ? `${unit('h', hours)} ${unit('m', minutes % 60)}` : unit('h', hours)
  const days = Math.floor(hours / 24)
  return hours % 24 ? `${unit('d', days)} ${unit('h', hours % 24)}` : unit('d', days)
}

/**
 * Local calendar day as YYYY-MM-DD, `offsetDays` from today (negative = in the past).
 * Used in: pages/admin/reports/Reports.jsx (date range presets).
 */
export function localDayKey(offsetDays = 0) {
  const date = new Date()
  date.setDate(date.getDate() + offsetDays)
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/**
 * Short label for a YYYY-MM-DD day, e.g. "Mar 4".
 * Used in: pages/admin/reports/TrendChart.jsx (axis and tooltip).
 */
export function formatDayKey(day) {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year, month - 1, date).toLocaleDateString(currentLocale(), { month: 'short', day: 'numeric' })
}
