// Insights: workspace numbers for the Reports page — volume, first-reply and resolution times, chat ratings,
// the same numbers for the period just before (to show change), when customers write (weekday x hour), and breakdowns per
// teammate, channel, tag and urgency, plus a CSV export of the same conversations.
// Days are read in the viewer's time zone (`tzOffset`, minutes behind UTC as given by Date#getTimezoneOffset).
// Imported by controllers/reportController.js.
import { StatusCodes } from 'http-status-codes'
import constant from '../helpers/constant.js'
import helper from '../helpers/helper.js'
import Conversation from '../models/conversation.model.js'

const DAY_MS = 24 * 60 * 60 * 1000
// Default range when the request names no dates. Used in: this file (resolveRange).
const DEFAULT_DAYS = 30
// Most tags listed in the breakdown. Used in: this file (overview).
const TOP_TAGS = 20
// Fields read for every conversation (messages are never loaded). Used in: this file (loadConversations).
const FIELDS = 'inbox status priority labels assignee assigneeName createdAt firstReplyAt resolvedAt rating'

/**
 * "YYYY-MM-DD" of a UTC instant as seen in the viewer's time zone.
 * Used in: this file (resolveRange, dayKey).
 */
const localDay = (ms, tzOffset) => new Date(ms - tzOffset * 60 * 1000).toISOString().slice(0, 10)

/**
 * UTC instant of local midnight at the start of `day` ("YYYY-MM-DD").
 * Used in: this file (resolveRange).
 */
const startOfLocalDay = (day, tzOffset) => Date.parse(`${day}T00:00:00Z`) + tzOffset * 60 * 1000

/**
 * Turns the validated query into { from, to, tzOffset, start, end, days }: `start`/`end` are the UTC instants that
 * bound the range (end exclusive) and `days` lists every local day in it. Missing dates mean the last 30 days.
 * Used in: this file (overview, exportCsv).
 */
const resolveRange = ({ from, to, tzOffset = 0 } = {}) => {
  const toDay = to ?? localDay(Date.now(), tzOffset)
  const fromDay = from ?? localDay(Date.parse(`${toDay}T00:00:00Z`) - (DEFAULT_DAYS - 1) * DAY_MS, 0)
  // The validator checks the order and length when both dates are sent; this also covers a single date.
  if (fromDay > toDay) throw helper.httpError(StatusCodes.BAD_REQUEST, 'report.range_invalid')
  if ((Date.parse(toDay) - Date.parse(fromDay)) / DAY_MS >= constant.reportMaxDays) {
    throw helper.httpError(StatusCodes.BAD_REQUEST, 'report.range_too_long')
  }
  const start = startOfLocalDay(fromDay, tzOffset)
  const end = startOfLocalDay(toDay, tzOffset) + DAY_MS
  const days = []
  for (let ms = Date.parse(`${fromDay}T00:00:00Z`); ms <= Date.parse(`${toDay}T00:00:00Z`); ms += DAY_MS) {
    days.push(new Date(ms).toISOString().slice(0, 10))
  }
  return { from: fromDay, to: toDay, tzOffset, start: new Date(start), end: new Date(end), days }
}

/**
 * Median of a list of numbers (null when empty).
 * Used in: this file (timing).
 */
const median = (values) => {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/**
 * Rounds to one decimal place (null stays null).
 * Used in: this file (timing, ratingSummary).
 */
const round1 = (value) => (value == null ? null : Math.round(value * 10) / 10)

/**
 * { median, average, count } in seconds for a list of durations.
 * Used in: this file (overview breakdowns).
 */
const timing = (values) => ({
  median: round1(median(values)),
  average: values.length ? round1(values.reduce((sum, value) => sum + value, 0) / values.length) : null,
  count: values.length,
})

/**
 * Derived numbers for one conversation: seconds to the first public team reply and to resolution (null when
 * not reached). `firstReplyAt` is saved with every public team reply (scripts/migrateMessages.js fills it for older chats).
 * Used in: this file (loadConversations).
 */
const measure = (conversation) => {
  const created = conversation.createdAt.getTime()
  const firstReply = conversation.firstReplyAt
  const resolved = conversation.status === constant.conversationStatus.resolved && conversation.resolvedAt
  return {
    ...conversation,
    firstReplySeconds: firstReply ? Math.max(0, (firstReply.getTime() - created) / 1000) : null,
    resolutionSeconds: resolved ? Math.max(0, (conversation.resolvedAt.getTime() - created) / 1000) : null,
    isResolved: conversation.status === constant.conversationStatus.resolved,
  }
}

/**
 * Conversations created inside the range, with their derived numbers. `withContact` also loads the contact's
 * name and email (CSV export).
 * Used in: this file (overview, exportCsv).
 */
const loadConversations = async ({ start, end }, { withContact = false } = {}) => {
  let query = Conversation.find({ createdAt: { $gte: start, $lt: end } })
    .select(withContact ? `${FIELDS} contact` : FIELDS)
    .sort({ createdAt: 1 })
    .lean()
  if (withContact) query = query.populate('contact', 'name email')
  return (await query).map(measure)
}

/**
 * The range of the same length that ends the day before `range` starts ("the previous period"), for comparisons.
 * Used in: this file (overview).
 */
const previousRange = (range) => {
  const toDay = new Date(Date.parse(`${range.from}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10)
  const fromDay = new Date(Date.parse(`${toDay}T00:00:00Z`) - (range.days.length - 1) * DAY_MS).toISOString().slice(0, 10)
  return resolveRange({ from: fromDay, to: toDay, tzOffset: range.tzOffset })
}

/**
 * The headline numbers of a period, in the shape the page compares: how many chats, how many were closed in it, the median
 * first reply and resolution time (seconds) and the average rating.
 * Used in: this file (overview, for the previous period).
 */
const headline = (conversations, resolvedInRange) => {
  const ratings = ratingSummary(conversations)
  return {
    conversations: conversations.length,
    resolvedInRange,
    firstReplyMedian: timing(conversations.map((item) => item.firstReplySeconds).filter((value) => value != null)).median,
    resolutionMedian: timing(conversations.map((item) => item.resolutionSeconds).filter((value) => value != null)).median,
    ratingAverage: ratings.average,
    ratingCount: ratings.count,
  }
}

/**
 * How many conversations started in each weekday x hour slot of the viewer's time zone: 7 rows (0 = Sunday ... 6 =
 * Saturday) of 24 counts (hour 0-23). Shows when customers write.
 * Used in: this file (overview).
 */
const hourlyCounts = (conversations, tzOffset) => {
  const cells = Array.from({ length: 7 }, () => Array(24).fill(0))
  for (const conversation of conversations) {
    const local = new Date(conversation.createdAt.getTime() - tzOffset * 60 * 1000)
    cells[local.getUTCDay()][local.getUTCHours()] += 1
  }
  return cells
}

/**
 * Per hour of the day (24 entries, viewer's time zone): how many conversations started in it and the median first reply
 * (seconds, null when none of them was answered). Shows at which hours customers wait longest.
 * Used in: this file (overview).
 */
const hourlyReplies = (conversations, tzOffset) => {
  const slots = Array.from({ length: 24 }, (_, hour) => ({ hour, created: 0, replies: [] }))
  for (const conversation of conversations) {
    const slot = slots[new Date(conversation.createdAt.getTime() - tzOffset * 60 * 1000).getUTCHours()]
    slot.created += 1
    if (conversation.firstReplySeconds != null) slot.replies.push(conversation.firstReplySeconds)
  }
  return slots.map(({ hour, created, replies }) => ({ hour, created, firstReplyMedian: round1(median(replies)) }))
}

/**
 * Rating summary: average score, how many ratings, the 1–5 distribution and the share of resolved chats rated.
 * Used in: this file (overview, groupBy).
 */
const ratingSummary = (conversations) => {
  const scores = conversations.map((conversation) => conversation.rating?.score).filter(Boolean)
  const distribution = Object.fromEntries(
    Array.from({ length: constant.rating.max - constant.rating.min + 1 }, (_, index) => [constant.rating.min + index, 0]),
  )
  for (const score of scores) distribution[score] += 1
  const resolved = conversations.filter((conversation) => conversation.isResolved).length
  return {
    average: scores.length ? round1(scores.reduce((sum, score) => sum + score, 0) / scores.length) : null,
    count: scores.length,
    distribution,
    responseRate: resolved ? round1((scores.length / resolved) * 100) : null,
  }
}

/**
 * Groups conversations by `keyOf` (rows with a null key are skipped) and returns, per group, its label plus
 * conversation / resolved counts, median first reply and average rating, busiest first.
 * Used in: this file (overview: teammates, channels, tags).
 */
const groupBy = (conversations, keyOf, labelOf) => {
  const groups = new Map()
  for (const conversation of conversations) {
    for (const key of [keyOf(conversation)].flat()) {
      if (key == null) continue
      if (!groups.has(key)) groups.set(key, { key, label: labelOf(conversation, key), items: [] })
      groups.get(key).items.push(conversation)
    }
  }
  return [...groups.values()]
    .map(({ key, label, items }) => ({
      key,
      label,
      conversations: items.length,
      resolved: items.filter((item) => item.isResolved).length,
      firstReplyMedian: timing(items.map((item) => item.firstReplySeconds).filter((value) => value != null)).median,
      ratingAverage: ratingSummary(items).average,
    }))
    .sort((a, b) => b.conversations - a.conversations || String(a.label).localeCompare(String(b.label)))
}

/**
 * One CSV cell: quoted, inner quotes doubled, and a leading = + - @ tab or CR neutralised with an apostrophe so
 * spreadsheet apps never run customer-written text as a formula.
 * Used in: this file (exportCsv).
 */
const csvCell = (value) => {
  let text = value == null ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

/**
 * Report service methods. Used in: controllers/reportController.js.
 */
export const reportService = {
  /**
   * Insights for the range: totals, timings, ratings, the same headline numbers for the previous period, a per-day series
   * (created by creation day, resolved by resolution day, median first reply), the weekday x hour counts and breakdowns per
   * teammate, channel, tag and urgency.
   * Used in: controllers/reportController.js (overview, GET /v1/reports/overview).
   */
  overview: async (query) => {
    const range = resolveRange(query)
    const conversations = await loadConversations(range)
    const resolvedInRange = await Conversation.find({ resolvedAt: { $gte: range.start, $lt: range.end } })
      .select('resolvedAt')
      .lean()

    const before = previousRange(range)
    const [previousConversations, previousResolved] = await Promise.all([
      loadConversations(before),
      Conversation.countDocuments({ resolvedAt: { $gte: before.start, $lt: before.end } }),
    ])

    const daily = new Map(range.days.map((day) => [day, { date: day, created: 0, resolved: 0, firstReplies: [] }]))
    for (const conversation of conversations) {
      const day = daily.get(localDay(conversation.createdAt.getTime(), range.tzOffset))
      day.created += 1
      if (conversation.firstReplySeconds != null) day.firstReplies.push(conversation.firstReplySeconds)
    }
    for (const { resolvedAt } of resolvedInRange) daily.get(localDay(resolvedAt.getTime(), range.tzOffset)).resolved += 1

    const count = (status) => conversations.filter((conversation) => conversation.status === status).length
    const { open, pending, resolved, snoozed } = constant.conversationStatus

    return {
      // When these numbers were worked out (ms), so the page can say how fresh they are.
      generatedAt: Date.now(),
      range: { from: range.from, to: range.to, tzOffset: range.tzOffset },
      previous: { from: before.from, to: before.to, ...headline(previousConversations, previousResolved) },
      totals: {
        conversations: conversations.length,
        open: count(open),
        pending: count(pending),
        snoozed: count(snoozed),
        resolved: count(resolved),
        unassigned: conversations.filter((conversation) => !conversation.assignee && !conversation.assigneeName).length,
        resolvedInRange: resolvedInRange.length,
      },
      firstReply: timing(conversations.map((item) => item.firstReplySeconds).filter((value) => value != null)),
      resolution: timing(conversations.map((item) => item.resolutionSeconds).filter((value) => value != null)),
      rating: ratingSummary(conversations),
      // Per day: chats started, chats closed and the median first reply (seconds, null when none was answered) of that day's chats.
      daily: [...daily.values()].map(({ firstReplies, ...day }) => ({ ...day, firstReplyMedian: round1(median(firstReplies)) })),
      hours: hourlyCounts(conversations, range.tzOffset),
      hourly: hourlyReplies(conversations, range.tzOffset),
      teammates: groupBy(
        conversations,
        (conversation) => (conversation.assignee ? String(conversation.assignee) : conversation.assigneeName && `name:${conversation.assigneeName}`) || null,
        (conversation) => conversation.assigneeName ?? 'Teammate',
      ),
      channels: groupBy(conversations, (conversation) => conversation.inbox, (conversation, key) => key),
      tags: groupBy(conversations, (conversation) => conversation.labels ?? [], (conversation, key) => key).slice(0, TOP_TAGS),
      priorities: constant.conversationPriority.map((priority) => ({
        priority,
        conversations: conversations.filter((conversation) => (conversation.priority ?? 'none') === priority).length,
      })),
    }
  },

  /**
   * CSV (UTF-8 with BOM, so Excel shows non-English names correctly) with one row per conversation in the range.
   * Returns { filename, csv }.
   * Used in: controllers/reportController.js (exportCsv, GET /v1/reports/export).
   */
  exportCsv: async (query) => {
    const range = resolveRange(query)
    const conversations = await loadConversations(range, { withContact: true })
    const header = [
      'conversation_id',
      'created_at',
      'channel',
      'contact_name',
      'contact_email',
      'status',
      'urgency',
      'assignee',
      'tags',
      'first_reply_seconds',
      'resolution_seconds',
      'rating',
      'rating_comment',
    ]
    const rows = conversations.map((conversation) => [
      String(conversation._id),
      conversation.createdAt.toISOString(),
      conversation.inbox,
      conversation.contact?.name,
      conversation.contact?.email,
      conversation.status,
      conversation.priority ?? 'none',
      conversation.assigneeName ?? '',
      (conversation.labels ?? []).join('; '),
      conversation.firstReplySeconds == null ? '' : Math.round(conversation.firstReplySeconds),
      conversation.resolutionSeconds == null ? '' : Math.round(conversation.resolutionSeconds),
      conversation.rating?.score ?? '',
      conversation.rating?.comment ?? '',
    ])
    const csv = `﻿${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`
    return { filename: `insights-${range.from}-to-${range.to}.csv`, csv }
  },
}
