// Display helpers shared by the Team page and its dialogs.
// Imported by: pages/admin/team/Team.jsx and pages/admin/team/AgentDetailsModal.jsx.
import { relativeTime } from 'helpers/formatTime'
import i18n from 'locales/i18n'

/**
 * "Never signed in" or a readable age such as "3d ago". The API sends dates as ISO strings, so they are turned
 * into timestamps for relativeTime.
 * Used in: Team.jsx (agent cell subtitle), AgentDetailsModal.jsx (Last sign-in).
 */
export const lastSignIn = (lastLoginAt) => {
  const time = lastLoginAt ? new Date(lastLoginAt).getTime() : NaN
  return Number.isNaN(time) ? i18n.t('team.neverSignedIn') : i18n.t('team.signedIn', { time: relativeTime(time) })
}

/**
 * Lower-case text an agent can be found by (name, email, phone), for the search box.
 * Used in: Team.jsx (search filter).
 */
export const searchText = (agent) => `${agent.name} ${agent.email} ${agent.phone ?? ''}`.toLowerCase()

/**
 * A short, readable device name from a browser's user-agent text, such as "Chrome on Windows". Unknown text gives "Unknown device".
 * Used in: AgentSessions.jsx (one line per live sign-in).
 */
export const deviceLabel = (userAgent) => {
  const text = String(userAgent ?? '')
  const browser = /Edg\//.test(text) ? 'Edge' : /OPR\/|Opera/.test(text) ? 'Opera' : /Firefox\//.test(text) ? 'Firefox' : /Chrome\/|CriOS/.test(text) ? 'Chrome' : /Safari\//.test(text) ? 'Safari' : ''
  const system = /Windows/.test(text) ? 'Windows' : /Android/.test(text) ? 'Android' : /iPhone|iPad|iPod/.test(text) ? 'iOS' : /Mac OS X|Macintosh/.test(text) ? 'macOS' : /Linux/.test(text) ? 'Linux' : ''
  if (browser && system) return `${browser} on ${system}`
  return browser || system || 'Unknown device'
}

/**
 * Sorts agents by name (the server's order), so a created or renamed agent lands in the right row.
 * Used in: Team.jsx (replaceAgent).
 */
export const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
