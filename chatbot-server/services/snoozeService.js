// Snooze wake-up: a conversation snoozed until a time goes back to open when that time comes (the agents see it
// again, with a notification). A customer message wakes it earlier (services/widgetService.js, messengerService.js).
// Runs on a wake timer (helpers/wakeTimer.js) that sleeps until the earliest snooze ends: no polling, so an idle server
// makes no database calls here. Started by app.js and re-armed whenever a conversation is snoozed.
// Imported by app.js (startSnoozeWatcher), services/conversationService.js (scheduleSnoozeWake) and tests (wakeSnoozed).
import constant from '../helpers/constant.js'
import { createWakeTimer } from '../helpers/wakeTimer.js'
import Conversation from '../models/conversation.model.js'
import { broadcastToAgents } from './conversationService.js'

const { conversationStatus, snooze } = constant

/**
 * One wake-up pass: every snoozed conversation whose time has come becomes open again (only while it is still
 * snoozed until that time, so a snooze that was just extended is left alone) and is pushed to the agents who can see it.
 * Returns how many woke up. Used in: this file (startSnoozeWatcher) and tests/snooze.test.js.
 */
export const wakeSnoozed = async (now = new Date()) => {
  const due = await Conversation.find({ status: conversationStatus.snoozed, snoozedUntil: { $lte: now } })
    .sort({ snoozedUntil: 1 })
    .limit(snooze.batchSize)
    .select('snoozedUntil')
    .lean()
  let woke = 0
  for (const row of due) {
    const { modifiedCount } = await Conversation.updateOne(
      { _id: row._id, status: conversationStatus.snoozed, snoozedUntil: row.snoozedUntil },
      { $set: { status: conversationStatus.open, snoozedUntil: null, lastMessageAt: now } },
    )
    if (!modifiedCount) continue
    woke += 1
    const conversation = await Conversation.findById(row._id).populate('contact')
    if (conversation) await broadcastToAgents(conversation, true)
  }
  return woke
}

/**
 * When the next snooze ends (a Date), or null when no conversation is snoozed.
 * Used in: this file (the wake timer, startSnoozeWatcher).
 */
const nextWake = async () =>
  (await Conversation.findOne({ status: conversationStatus.snoozed }).sort({ snoozedUntil: 1 }).select('snoozedUntil').lean())?.snoozedUntil ?? null

// Wakes what is due, then sleeps until the next snooze ends. Used in: this file (scheduleSnoozeWake, startSnoozeWatcher).
const waker = createWakeTimer(async () => {
  const woke = await wakeSnoozed()
  if (woke) console.log(`[snooze] ${woke} snoozed conversation(s) are back in the inbox.`)
  return nextWake()
}, 'snooze')

/**
 * Makes sure the timer wakes by `until` (a Date or milliseconds): called when a conversation is snoozed.
 * Used in: services/conversationService.js (snooze).
 */
export const scheduleSnoozeWake = (until) => waker.arm(until)

/**
 * Arms the wake timer for the earliest snooze that is already saved (snoozes survive a restart).
 * Used in: app.js (startup, after the database connects).
 */
export const startSnoozeWatcher = async () => {
  const next = await nextWake()
  if (next) waker.arm(next)
}
