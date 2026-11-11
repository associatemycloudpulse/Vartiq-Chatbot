// Snooze choices for the inbox and how a snooze time reads. Times are computed in the agent's own time zone.
// Imported by: pages/admin/inbox/ConversationThread.jsx (menu) and ConversationList.jsx (row label).
import i18n, { currentLocale } from 'locales/i18n'

/**
 * The first 9:00 AM that is `daysAhead` days from today or later (never in the past).
 * Used in: this file (SNOOZE_OPTIONS).
 */
function nextNine(now, daysAhead = 0) {
  const date = new Date(now)
  date.setDate(date.getDate() + daysAhead)
  date.setHours(9, 0, 0, 0)
  if (date.getTime() <= now) date.setDate(date.getDate() + 1)
  return date.getTime()
}

/**
 * Snooze menu entries: `label` is a translation key (locales/en.json "snooze"), `until(now)` returns the wake-up time
 * in milliseconds.
 * Used in: pages/admin/inbox/ConversationThread.jsx (Snooze menu).
 */
export const SNOOZE_OPTIONS = [
  { id: '1h', label: 'snooze.oneHour', until: (now) => now + 60 * 60 * 1000 },
  { id: '3h', label: 'snooze.threeHours', until: (now) => now + 3 * 60 * 60 * 1000 },
  { id: 'tomorrow', label: 'snooze.tomorrow', until: (now) => nextNine(now, 1) },
  {
    id: 'monday',
    label: 'snooze.monday',
    until: (now) => nextNine(now, (8 - new Date(now).getDay()) % 7 || 7),
  },
  { id: 'week', label: 'snooze.week', until: (now) => now + 7 * 24 * 60 * 60 * 1000 },
]

/**
 * "until 3:45 PM" (today) or "until Tue, 27 Oct, 9:00 AM" for a snooze time.
 * Used in: pages/admin/inbox/ConversationList.jsx (row badge), ConversationThread.jsx (header).
 */
export function snoozeLabel(until) {
  const date = new Date(until)
  const time = date.toLocaleTimeString(currentLocale(), { hour: 'numeric', minute: '2-digit' })
  if (date.toDateString() === new Date().toDateString()) return i18n.t('snooze.until', { time })
  const day = date.toLocaleDateString(currentLocale(), { weekday: 'short', day: 'numeric', month: 'short' })
  return i18n.t('snooze.until', { time: `${day}, ${time}` })
}
