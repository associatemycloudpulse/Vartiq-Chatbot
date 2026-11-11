// Pure helpers for the Insights page: how much a number changed against the period before, the heatmap levels and busiest
// slots, one colour per channel, the "updated 12s ago" label and the tiny sparkline path. No React, no network, so they are
// easy to test. Texts are in the current language (locales/en.json "reports", "weekdays").
// Used in: pages/admin/reports/Reports.jsx and the charts next to it.
import { formatDayKey, unit } from 'helpers/formatTime'
import i18n from 'locales/i18n'

/**
 * Short weekday name in the server's order (0 = Sunday, like Date#getUTCDay): "Mon" / "सोम".
 * Used in: this file (weekRows, busiestSlots).
 */
const dayLabel = (day) => i18n.t(`weekdays.${day}`)
// Monday first, as a work week reads. Used in: this file (weekRows).
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]

// One fixed colour slot (is-slot-N in reports.css) per channel, so a channel keeps its colour whichever channels are shown;
// a channel that is not listed folds into "Other". Used in: this file (channelParts).
const CHANNEL_SLOTS = { Website: 1, Messenger: 2, WhatsApp: 3, Email: 4, Instagram: 5 }

/**
 * How a number changed against the same number in the previous period, ready to show: an arrow direction, a tone and the
 * text ("+12%", or "+0.3" in points for ratings). Null when there is nothing to compare with (no earlier value, or it was 0).
 * `lowerIsBetter` (reply and resolution times) swaps what counts as good; `neutral` (volume) never judges.
 * Used in: pages/admin/reports/Reports.jsx (KPI tiles).
 */
export function deltaView({ current, previous, lowerIsBetter = false, neutral = false, unit = 'percent' }) {
  if (current == null || previous == null || previous === 0) return null
  const change = unit === 'points' ? Math.round((current - previous) * 10) / 10 : Math.round(((current - previous) / previous) * 100)
  const direction = change > 0 ? 'up' : change < 0 ? 'down' : 'flat'
  let tone = 'neutral'
  if (!neutral && direction !== 'flat') tone = (direction === 'up') !== lowerIsBetter ? 'good' : 'bad'
  const suffix = unit === 'points' ? '' : '%'
  return { direction, tone, text: `${change > 0 ? '+' : ''}${change}${suffix}` }
}

/**
 * Heat level of a count for the busiest-hours grid: 0 = nobody wrote, 1-4 = quarters of the busiest slot.
 * Used in: pages/admin/reports/HoursHeatmap.jsx.
 */
export function heatLevel(count, max) {
  if (!count || !max) return 0
  const share = count / max
  return share > 0.75 ? 4 : share > 0.5 ? 3 : share > 0.25 ? 2 : 1
}

/**
 * The 7 x 24 counts of the server (Sunday first) as rows Monday to Sunday: [{ day, label, counts }].
 * Used in: pages/admin/reports/HoursHeatmap.jsx.
 */
export const weekRows = (hours) => WEEK_ORDER.map((day) => ({ day, label: dayLabel(day), counts: hours[day] }))

/**
 * "9 AM", "12 PM", "11 PM": an hour of the day (0-23) as people say it.
 * Used in: pages/admin/reports/HoursHeatmap.jsx.
 */
export const hourLabel = (hour) => i18n.t(hour < 12 ? 'reports.am' : 'reports.pm', { hour: hour % 12 === 0 ? 12 : hour % 12 })

/**
 * Every weekday-and-hour slot that saw a conversation start, busiest first (ties in week order): [{ day, label, hour, count }].
 * Used in: pages/admin/reports/HoursHeatmap.jsx (summary and table view).
 */
export function busiestSlots(hours) {
  const slots = []
  for (const day of WEEK_ORDER) {
    hours[day].forEach((count, hour) => {
      if (count > 0) slots.push({ day, label: dayLabel(day), hour, count })
    })
  }
  return slots.sort((a, b) => b.count - a.count)
}

/**
 * The channels as parts of a whole, biggest first: [{ key, label, value, percent, slot }]. `slot` is the channel's fixed
 * colour slot (null for "Other", which collects every channel without one). Percentages add up to 100 within rounding.
 * Used in: pages/admin/reports/ChannelMix.jsx.
 */
export function channelParts(channels) {
  const total = channels.reduce((sum, row) => sum + row.conversations, 0)
  if (!total) return []
  const known = channels.filter((row) => CHANNEL_SLOTS[row.key])
  const otherValue = channels.filter((row) => !CHANNEL_SLOTS[row.key]).reduce((sum, row) => sum + row.conversations, 0)
  const parts = known.map((row) => ({ key: row.key, label: channelName(row), value: row.conversations, slot: CHANNEL_SLOTS[row.key] }))
  if (otherValue) parts.push({ key: 'other', label: i18n.t('reports.other'), value: otherValue, slot: null })
  return parts
    .map((part) => ({ ...part, percent: Math.round((part.value / total) * 1000) / 10 }))
    .sort((a, b) => b.value - a.value)
}

/**
 * How fresh the numbers are: "just now", "12s ago", "3 min ago" (`generatedAt` and `now` in ms).
 * Used in: pages/admin/reports/Reports.jsx (live status line).
 */
export function updatedLabel(generatedAt, now) {
  const seconds = Math.max(0, Math.round((now - generatedAt) / 1000))
  if (seconds < 5) return i18n.t('time.justNow')
  if (seconds < 60) return i18n.t('time.ago', { time: unit('s', seconds) })
  const minutes = Math.floor(seconds / 60)
  return minutes < 60 ? i18n.t('reports.minAgo', { count: minutes }) : i18n.t('reports.overHour')
}

/**
 * "30 days" or "1 day": the length of the range, for "vs previous 30 days".
 * Used in: pages/admin/reports/Reports.jsx (KPI tiles).
 */
export const dayCount = (days) => i18n.t('reports.days', { count: days })

/**
 * A channel row's name in the current language ("Website" -> "वेबसाइट"); an unknown channel keeps the server's label.
 * Used in: this file (channelParts) and pages/admin/reports/Reports.jsx ("By channel" table).
 */
export const channelName = (row) => i18n.t(`channels.${String(row.key).toLowerCase()}`, { defaultValue: row.label })

/**
 * Seconds as minutes with one decimal (null stays null), the unit of the first-reply chart.
 * Used in: pages/admin/reports/Reports.jsx (first-reply series).
 */
export const toMinutes = (seconds) => (seconds == null ? null : Math.round((seconds / 60) * 10) / 10)

/**
 * "x,y x,y ..." points of a tiny line for the values (nulls are skipped), scaled into width x height with `pad` around.
 * Empty when fewer than two values exist (a single point has no line).
 * Used in: pages/admin/reports/Sparkline.jsx.
 */
export function sparkPoints(values, width, height, pad = 2) {
  const points = values.map((value, index) => ({ value, index })).filter((point) => point.value != null)
  if (points.length < 2) return ''
  const low = Math.min(...points.map((point) => point.value))
  const high = Math.max(...points.map((point) => point.value))
  const last = values.length - 1
  return points
    .map(({ value, index }) => {
      const x = pad + (index / last) * (width - pad * 2)
      const y = high === low ? height / 2 : height - pad - ((value - low) / (high - low)) * (height - pad * 2)
      return `${Math.round(x * 10) / 10},${Math.round(y * 10) / 10}`
    })
    .join(' ')
}

/**
 * "Mar 2 – Mar 8" for a { from, to } of day keys (one day when both are the same).
 * Used in: pages/admin/reports/Reports.jsx (previous-period note).
 */
export const rangeLabel = ({ from, to }) => (from === to ? formatDayKey(from) : `${formatDayKey(from)} – ${formatDayKey(to)}`)

/**
 * A "nice" top for a bar chart axis and its step (four steps, whole numbers): niceMax(7) = { max: 8, step: 2 }.
 * Used in: pages/admin/reports/VolumeBars.jsx.
 */
export function niceMax(value) {
  const raw = Math.max(value, 1) / 4
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const step = Math.max(1, [1, 2, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate >= raw))
  return { max: step * 4, step }
}

// The four six-hour parts of a day, in order (id is the translation key under reports.periods). Used in: this file (periodTotals).
const PERIODS = [
  { id: 'night', from: 0, to: 6 },
  { id: 'morning', from: 6, to: 12 },
  { id: 'afternoon', from: 12, to: 18 },
  { id: 'evening', from: 18, to: 24 },
]

/**
 * New conversations per part of the day (all weekdays together) from the server's 7 x 24 grid:
 * [{ id, from, to, count, percent, busiest }]. `busiest` marks the part with the most (none when nothing started).
 * Used in: pages/admin/reports/PeriodCards.jsx.
 */
export function periodTotals(hours) {
  const perHour = Array.from({ length: 24 }, (_, hour) => hours.reduce((sum, row) => sum + row[hour], 0))
  const parts = PERIODS.map((period) => ({ ...period, count: perHour.slice(period.from, period.to).reduce((sum, count) => sum + count, 0) }))
  const total = parts.reduce((sum, part) => sum + part.count, 0)
  const top = Math.max(...parts.map((part) => part.count))
  return parts.map((part) => ({
    ...part,
    percent: total ? Math.round((part.count / total) * 100) : 0,
    busiest: top > 0 && part.count === top,
  }))
}
