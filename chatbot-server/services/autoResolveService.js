// Auto-resolve (Settings → General): closes open / pending conversations that had no activity for the configured
// time, optionally posting a closing message to the customer first. Runs on a timer started by app.js; each run
// re-reads the rule, so a change in Settings applies from the next check.
// Imported by app.js (startAutoResolve) and tests/workspaceSettings.test.js (runAutoResolve).
import constant from '../helpers/constant.js'
import Conversation from '../models/conversation.model.js'
import { emitToVisitor } from '../socket/index.js'
import { DELIVERED_INBOXES, sendReply } from './channelService.js'
import { broadcastToAgents, toVisitorMessage } from './conversationService.js'
import { saveMessage } from './messageService.js'
import { workspaceService } from './workspaceService.js'

const { conversationStatus, messageSender } = constant
const ACTIVE = [conversationStatus.open, conversationStatus.pending]

// Marks the closing message so the inbox can label it. Used in: this file (closeConversation),
// pages/admin/inbox/ConversationThread.jsx (message author label).
export const AUTO_RESOLVE_SOURCE = 'auto-resolve'

/**
 * Oldest activity time that still counts as active for the rule ({ value, unit }).
 * Used in: this file (runAutoResolve, closeConversation).
 */
const cutoffFor = (rule, now) => new Date(now.getTime() - rule.value * constant.autoResolve.unitMinutes[rule.unit] * 60 * 1000)

/**
 * Ids of the inactive conversations to close, oldest first. With `ignoreWaiting`, conversations whose latest public
 * message is from the customer (still waiting for the team) are left out in the query itself, so they never use up
 * a batch. Used in: this file (runAutoResolve).
 */
const findInactiveIds = async (rule, cutoff) => {
  const pipeline = [
    { $match: { status: { $in: ACTIVE }, lastMessageAt: { $lt: cutoff } } },
    { $sort: { lastMessageAt: 1 } },
  ]
  if (rule.ignoreWaiting) {
    pipeline.push({ $match: { 'lastPublicMessage.sender': { $ne: messageSender.contact } } })
  }
  pipeline.push({ $limit: constant.autoResolve.batchSize }, { $project: { _id: 1 } })
  return (await Conversation.aggregate(pipeline)).map((row) => row._id)
}

/**
 * Delivers the closing message where the channel can carry it: website chats get it over the visitor socket after
 * saving, Messenger / Instagram / WhatsApp through Meta and Email through the mailbox first (a failed delivery is skipped, the
 * conversation still closes). Other inboxes have no outgoing integration yet, so nothing is posted there. Returns the
 * channel's message id or undefined, or false when the message should not be saved.
 * Used in: this file (closeConversation).
 */
const deliverClosingMessage = async (conversation, text) => {
  if (conversation.inbox === 'Website') return undefined
  if (!DELIVERED_INBOXES.includes(conversation.inbox)) return false
  try {
    return await sendReply(conversation, text)
  } catch (err) {
    console.warn(`[auto-resolve] Closing message not sent to ${conversation.inbox} conversation ${conversation.id}: ${err.message}`)
    return false
  }
}

/**
 * Closes one conversation if it is still inactive (it is loaded again, so a reply that just arrived keeps it open):
 * posts the closing message, resolves it and tells the visitor (with `canRate`) and the agents allowed to see it.
 * Returns true when it was closed. Used in: this file (runAutoResolve).
 */
const closeConversation = async (id, rule, cutoff) => {
  const conversation = await Conversation.findOne({ _id: id, status: { $in: ACTIVE }, lastMessageAt: { $lt: cutoff } }).populate('contact')
  if (!conversation) return false

  const text = rule.message?.trim()
  let posted = null
  if (text) {
    const externalId = await deliverClosingMessage(conversation, text)
    if (externalId !== false) {
      posted = await saveMessage(
        conversation,
        { sender: messageSender.bot, text, author: 'Auto-resolve', source: AUTO_RESOLVE_SOURCE, externalId },
        (saved) => {
          conversation.lastMessageAt = saved.createdAt
          conversation.setStatus(conversationStatus.resolved)
        },
      )
    }
  }
  if (!posted) {
    conversation.setStatus(conversationStatus.resolved)
    await conversation.save()
  }

  if (posted) emitToVisitor(conversation.id, 'widget:message', toVisitorMessage(posted))
  emitToVisitor(conversation.id, 'widget:status', { status: conversation.status, canRate: conversation.canBeRated() })
  await broadcastToAgents(conversation, false, conversation, posted)
  return true
}

/**
 * One auto-resolve pass: does nothing while the rule is off, otherwise closes up to `batchSize` inactive
 * conversations. Returns how many were closed.
 * Used in: this file (startAutoResolve) and tests/workspaceSettings.test.js.
 */
export const runAutoResolve = async (now = new Date()) => {
  const { autoResolve: rule } = await workspaceService.load()
  if (!rule?.enabled) return 0
  const cutoff = cutoffFor(rule, now)
  let closed = 0
  for (const id of await findInactiveIds(rule, cutoff)) {
    if (await closeConversation(id, rule, cutoff)) closed += 1
  }
  return closed
}

// The running timer, so startAutoResolve only starts one. Used in: this file (startAutoResolve).
let timer = null

/**
 * Checks for inactive conversations every `checkEverySeconds`. A pass that is still running is not started twice,
 * and an error is logged without stopping the timer. The timer does not keep the process alive on shutdown.
 * Used in: app.js (startup, after the database connects).
 */
export const startAutoResolve = () => {
  if (timer) return
  let running = false
  timer = setInterval(async () => {
    // While the rule is off nothing is read from the database.
    if (running || !workspaceService.autoResolveEnabled()) return
    running = true
    try {
      const closed = await runAutoResolve()
      if (closed) console.log(`[auto-resolve] Resolved ${closed} inactive conversation(s).`)
    } catch (err) {
      console.error(`[auto-resolve] ${err.message}`)
    } finally {
      running = false
    }
  }, constant.autoResolve.checkEverySeconds * 1000)
  timer.unref()
}
