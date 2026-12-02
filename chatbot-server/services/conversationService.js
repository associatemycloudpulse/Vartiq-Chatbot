// Support-inbox business logic (Conversation + Message models): list, thread, reply, status, tags, urgency, assign, mark read.
// The list carries no messages: each conversation has a short summary (first / last message, message count) and the
// thread is read a page at a time from the messages collection (services/messageService.js).
// Replies are always written by a signed-in team member; the bot never posts into inbox conversations.
// Every query is limited by helpers/conversationAccess.js: admins reach every workspace conversation, agents only
// their assigned ones plus the unassigned queue. A conversation outside the user's access answers 404 (same as a
// missing one), so ids cannot be probed.
// Every change is pushed live to the agents allowed to see it, and public replies / status changes to the website visitor.
// Imported by controllers/conversationController.js, services/widgetService.js and services/messengerService.js
// (serializers + broadcastToAgents).
import { StatusCodes } from 'http-status-codes'
import i18n from 'i18n'
import constant from '../helpers/constant.js'
import { conversationAccessFilter } from '../helpers/conversationAccess.js'
import helper from '../helpers/helper.js'
import { hasPermission } from '../middleware/requireRole.js'
import { getSlaPolicy, slaBreachedClause } from '../helpers/sla.js'
import Contact from '../models/contact.model.js'
import Conversation from '../models/conversation.model.js'
import Message from '../models/message.model.js'
import User from '../models/user.model.js'
import { emitConversationToAgents, emitToVisitor, onlineAgentIds } from '../socket/index.js'
import { notificationService } from './notificationService.js'
import { fitsWithinLimit, limitOf, openCounts, putBack, refusalFor, workspaceLimit } from './agentCapacity.js'
import { auditService } from './auditService.js'
import { DELIVERED_INBOXES, sendFailedKey, sendReply } from './channelService.js'
import { decodeCursor, encodeCursor } from '../helpers/cursor.js'
import { listMessages, saveMessage } from './messageService.js'
import { scheduleSnoozeWake } from './snoozeService.js'

// Inboxes whose replies are delivered outside the dashboard, in the background, with a 'pending' -> 'sent' / 'failed'
// state (Messenger, Instagram and WhatsApp through Meta, Email through the support mailbox's SMTP) are listed in
// DELIVERED_INBOXES (services/channelService.js). Used in: this file (sendMessage, retryMessage).

/**
 * True when the given user id belongs to the signed-in user.
 * Used in: this file (serializeConversation, to show "me" / "You").
 */
const isMine = (id, user) => Boolean(id) && String(id) === String(user._id)

/**
 * A message summary (first / last message of a conversation) with its time as milliseconds, or null.
 * Used in: this file (serializeConversation).
 */
const serializeSummary = (summary) =>
  summary?.text === undefined ? null : { ...summary, createdAt: new Date(summary.createdAt).getTime() }

/**
 * Converts a conversation document to client JSON: adds contactId, shows the assignee as 'me', turns the message
 * summaries into milliseconds and drops the internal assigneeName. It carries no thread: read that with `messages`.
 * Used in: this file (list, updateStatus, assign, markRead, broadcastToAgents).
 */
export const serializeConversation = (conversation, user) => {
  const { assigneeName, firstMessage, lastMessage, lastPublicMessage, ...json } = conversation.toJSON()
  return {
    ...json,
    contactId: String(conversation.contact?._id ?? conversation.contact),
    assignee: isMine(conversation.assignee, user) ? 'me' : assigneeName,
    firstMessage: serializeSummary(firstMessage),
    lastMessage: serializeSummary(lastMessage),
    lastPublicMessage: serializeSummary(lastPublicMessage),
  }
}

/**
 * Converts a message document to client JSON: shows the signed-in user's own messages as author 'You' and replaces
 * the internal authorId / conversation ids with `conversationId`.
 * Used in: this file (sendMessage, messages, broadcastToAgents).
 */
export const serializeMessage = (message, user) => {
  const { authorId, conversation, ...json } = message.toJSON()
  return { ...json, conversationId: String(conversation), author: isMine(authorId, user) ? 'You' : json.author }
}

/**
 * Shapes one message for the website visitor (no internal ids or private fields).
 * Used in: this file (sendMessage, serializeForVisitor) and services/widgetService.js (sendMessage).
 */
export const toVisitorMessage = (message) => {
  const { id, sender, text, author, createdAt } = message.toJSON()
  return { id, sender, text, author: sender === constant.messageSender.contact ? undefined : author, createdAt }
}

/**
 * The status the website visitor sees: a snoozed conversation still looks open to them.
 * Used in: this file (serializeForVisitor, updateStatus).
 */
const visitorStatus = (status) => (status === constant.conversationStatus.snoozed ? constant.conversationStatus.open : status)

/**
 * Conversation as the website visitor sees it: status, their name, the given messages (public ones only: private notes
 * are never sent), whether they may rate it now (`canRate`) and their own latest rating.
 * Used in: services/widgetService.js (startChat, getChat, rate).
 */
export const serializeForVisitor = (conversation, messages) => ({
  id: conversation.id,
  status: visitorStatus(conversation.status),
  contactName: conversation.contact?.name,
  messages: messages.filter((message) => !message.isPrivate).map(toVisitorMessage),
  canRate: conversation.canBeRated(),
  rating: conversation.rating ? { score: conversation.rating.score, comment: conversation.rating.comment } : null,
})

/**
 * The assignment fields that decide who may see a conversation, copied before a reassignment.
 * Used in: this file (assign).
 */
const accessSnapshot = (conversation) => ({ assignee: conversation.assignee, assigneeName: conversation.assigneeName })

/**
 * Pushes the updated conversation (`conversation:upsert`) to every signed-in agent allowed to see it, with the new
 * `message` when there is one. `notify` = true when the customer wrote, so the dashboard can show a toast.
 * `previous` is the access snapshot before a reassignment: agents who lose access get `conversation:remove` instead.
 * The conversation must have its contact populated.
 * Used in: this file (sendMessage, updateStatus, assign, markRead), services/widgetService.js and services/messengerService.js.
 */
export const broadcastToAgents = async (conversation, notify = false, previous = conversation, message = null) => {
  const build = (userId) => ({
    conversation: serializeConversation(conversation, { _id: userId }),
    message: message ? serializeMessage(message, { _id: userId }) : undefined,
    notify,
  })
  // The payload differs only for the assignee ("me") and the message's author ("You"); everyone else shares one.
  const own = [conversation.assignee, message?.authorId].filter(Boolean).map(String)
  // Saved BEFORE the conversation is pushed: a client that reads the conversation the moment it arrives then clears this notification,
  // instead of the notification appearing after the read. It never throws (see notificationService.safely).
  if (notify && message) await notificationService.notifyNewMessage(conversation, message)
  return emitConversationToAgents(conversation, previous, {
    all: build(null),
    byUser: Object.fromEntries(own.map((id) => [id, build(id)])),
  })
}

/**
 * Loads a conversation the user may access, with its contact populated, or throws 404 'conversation.not_found'
 * (also when it exists but is outside the user's access).
 * Used in: this file (sendMessage, updateStatus, assign, markRead).
 */
const findConversation = async (user, conversationId) => {
  const conversation = await Conversation.findOne({
    $and: [{ _id: conversationId }, conversationAccessFilter(user)],
  }).populate('contact')
  if (!conversation) throw helper.httpError(StatusCodes.NOT_FOUND, 'conversation.not_found')
  return conversation
}

/**
 * Sends a saved Messenger, Instagram, WhatsApp or Email reply to the customer in the background and records the outcome on the message: 'sent'
 * (with the channel's message id) or 'failed' (with a readable reason), then pushes the message to the agents so every open
 * inbox shows the new state. The first public reply also sets firstReplyAt (Insights) once it was really delivered.
 * Never throws: a failure is the 'failed' state, anything unexpected is logged.
 * Used in: this file (sendMessage, retryMessage).
 */
const deliverReply = async (messageId) => {
  try {
    const message = await Message.findById(messageId)
    const conversation = message && (await Conversation.findById(message.conversation).populate('contact'))
    if (!conversation) return
    try {
      message.externalId = await sendReply(conversation, message.text, message)
      message.delivery = constant.messageDelivery.sent
      message.deliveryError = undefined
      await Conversation.updateOne({ _id: conversation._id, firstReplyAt: null }, { firstReplyAt: new Date() })
      conversation.firstReplyAt ??= new Date()
    } catch (err) {
      message.delivery = constant.messageDelivery.failed
      message.deliveryError = i18n.__(err.status && err.status < 500 ? err.message : sendFailedKey(conversation.inbox))
    }
    await message.save()
    await broadcastToAgents(conversation, false, conversation, message)
  } catch (err) {
    console.error(`[delivery] Could not record the delivery of message ${messageId}: ${err.message}`)
  }
}

/**
 * Case-insensitive pattern that matches `text` literally.
 * Used in: this file (searchClause, for contact names / emails and tags).
 */
const literalPattern = (text) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')

/**
 * Query clause for the inbox search box: a conversation matches when its contact's name or email or one of its tags
 * contains the text, or the text of one of its messages (notes included) contains it as whole words. Message text is
 * found through the full-text index (models/message.model.js), not by testing every message with a pattern; the words are
 * searched as one phrase, so "ticket #4521" needs both in that order. At most constant.inboxPaging.searchLimit
 * contacts / conversations are matched, so a very common word cannot build an unbounded query.
 * Used in: this file (list).
 */
const searchClause = async (text) => {
  const pattern = literalPattern(text)
  const { searchLimit } = constant.inboxPaging
  const [contacts, messageHits] = await Promise.all([
    Contact.find({ $or: [{ name: pattern }, { email: pattern }] }).select('_id').limit(searchLimit).lean(),
    Message.aggregate([{ $match: { $text: { $search: `"${text.replace(/"/g, ' ')}"` } } }, { $group: { _id: '$conversation' } }, { $limit: searchLimit }]),
  ])
  return {
    $or: [{ contact: { $in: contacts.map((contact) => contact._id) } }, { labels: pattern }, { _id: { $in: messageHits.map((hit) => hit._id) } }],
  }
}

/**
 * Query clause for an assignee tab: 'mine' (assigned to the user), 'unassigned' (nobody) or anything else (all).
 * Used in: this file (list).
 */
const tabClause = (user, tab) => {
  if (tab === 'mine') return [{ assignee: user._id }]
  if (tab === 'unassigned') return [{ assignee: null, assigneeName: null }]
  return []
}

/**
 * Position of a priority in constant.conversationPriority (a higher number is more urgent).
 * Used in: this file (urgentIds, nextCursorOf).
 */
const rankOf = (priority) => constant.conversationPriority.indexOf(priority)

/**
 * Ids of `limit` conversations ordered by urgency (most urgent first, newest first within a level), continuing after the
 * row the cursor `[rank, lastMessageAt ms, id]` names (from the start when there is none).
 * Used in: this file (list, sort 'urgency').
 */
const urgentIds = async (filter, cursor, limit) => {
  const pipeline = [{ $match: filter }, { $addFields: { rank: { $indexOfArray: [constant.conversationPriority, '$priority'] } } }]
  if (cursor) {
    const [rank, ms, id] = cursor
    const at = new Date(ms)
    pipeline.push({ $match: { $or: [{ rank: { $lt: rank } }, { rank, lastMessageAt: { $lt: at } }, { rank, lastMessageAt: at, _id: { $lt: id } }] } })
  }
  pipeline.push({ $sort: { rank: -1, lastMessageAt: -1, _id: -1 } }, { $limit: limit }, { $project: { _id: 1 } })
  return (await Conversation.aggregate(pipeline)).map((row) => row._id)
}

/**
 * The cursor that continues after `conversation` in the given sort ('recent' or 'urgency').
 * Used in: this file (list).
 */
const nextCursorOf = (conversation, sort) => {
  const at = conversation.lastMessageAt.getTime()
  return encodeCursor(sort === 'urgency' ? [rankOf(conversation.priority), at, conversation.id] : [at, conversation.id])
}

/**
 * How many conversations match each assignee tab (for the tab badges) under the filters shared by all tabs, in ONE query.
 * Used in: this file (list, first page only).
 */
const tabCounts = async (user, shared) => {
  const nobody = { $and: [{ $eq: [{ $ifNull: ['$assignee', null] }, null] }, { $eq: [{ $ifNull: ['$assigneeName', null] }, null] }] }
  const [row] = await Conversation.aggregate([
    { $match: { $and: shared } },
    {
      $group: {
        _id: null,
        all: { $sum: 1 },
        mine: { $sum: { $cond: [{ $eq: ['$assignee', user._id] }, 1, 0] } },
        unassigned: { $sum: { $cond: [nobody, 1, 0] } },
      },
    },
  ])
  return { mine: row?.mine ?? 0, unassigned: row?.unassigned ?? 0, all: row?.all ?? 0 }
}

/**
 * Conversation service methods. Used in: controllers/conversationController.js.
 */
export const conversationService = {
  /**
   * One page of the conversations the user may access, filtered and ordered on the server (status, assignee tab, tag,
   * ad, SLA, urgency, search text; newest first or most urgent first), with contacts populated and no messages. Pages follow
   * a cursor: `before` is the `nextCursor` of the previous page (none = the first page), so a page never re-reads or shifts
   * with the ones before it. The answer says whether more pages follow (`hasMore`, `nextCursor`); the first page also carries how
   * many conversations match each assignee tab (`counts`, for the tab badges, from one query).
   * Used in: controllers/conversationController.js (list, GET /v1/conversations/list).
   */
  list: async (user, query = {}) => {
    const { status = 'all', tab = 'all', tag, ad, sla, priority, q, sort = 'recent', before, limit = constant.inboxPaging.pageSize } = query
    const shared = [conversationAccessFilter(user)]
    if (status !== 'all') shared.push({ status })
    if (tag) shared.push({ labels: tag })
    if (ad) shared.push({ 'adReferral.adId': ad })
    // `sla=breached` shows nothing while the SLA is off (there is no target to miss).
    if (sla === 'breached') shared.push(slaBreachedClause() ?? { _id: null })
    if (priority && priority !== 'all') shared.push({ priority })
    if (q) shared.push(await searchClause(q))
    const filter = { $and: [...shared, ...tabClause(user, tab)] }
    const cursor = before ? decodeCursor(before, sort === 'urgency' ? ['int', 'int', 'id'] : ['int', 'id']) : null

    // The tab counts are only needed with the first page; "load more" keeps the ones the client has.
    const countsPromise = cursor ? null : tabCounts(user, shared)
    let found
    if (sort === 'urgency') {
      const ids = await urgentIds(filter, cursor, limit + 1)
      const byId = new Map((await Conversation.find({ _id: { $in: ids } }).populate('contact')).map((conversation) => [String(conversation._id), conversation]))
      found = ids.map((id) => byId.get(String(id))).filter(Boolean)
    } else {
      let page = filter
      if (cursor) {
        const [ms, id] = cursor
        const at = new Date(ms)
        page = { $and: [filter, { $or: [{ lastMessageAt: { $lt: at } }, { lastMessageAt: at, _id: { $lt: id } }] }] }
      }
      found = await Conversation.find(page).sort({ lastMessageAt: -1, _id: -1 }).limit(limit + 1).populate('contact')
    }
    const shown = found.slice(0, limit)
    const hasMore = found.length > limit
    return {
      conversations: shown.map((conversation) => serializeConversation(conversation, user)),
      hasMore,
      nextCursor: hasMore ? nextCursorOf(shown.at(-1), sort) : null,
      ...(countsPromise && { counts: await countsPromise }),
    }
  },

  /**
   * One page of a conversation's thread (oldest first), older than the message `before` when given, and whether
   * older messages remain. 404 'conversation.not_found' when the user may not access the conversation.
   * Used in: controllers/conversationController.js (messages, GET /v1/conversations/messages).
   */
  messages: async (user, { conversationId, before, limit }) => {
    const accessible = await Conversation.exists({ $and: [{ _id: conversationId }, conversationAccessFilter(user)] })
    if (!accessible) throw helper.httpError(StatusCodes.NOT_FOUND, 'conversation.not_found')
    const page = await listMessages(conversationId, { before, limit })
    return { conversationId, messages: page.messages.map((message) => serializeMessage(message, user)), hasMore: page.hasMore }
  },

  /**
   * Numbers for the dashboard and the sidebar badge, over every conversation the user may access (not just a loaded
   * page): open / pending / resolved (all, and resolved today) / unassigned / unattended counts, how many have messages nobody read yet (`withUnread`), the open conversations whose customer has waited longest,
   * every tag in use, every Meta ad that brought conversations in (`ads`), the SLA targets with how many conversations are late now (`sla`), and open / unattended per assigned teammate. "Unattended" = open and the customer wrote last (notes ignored).
   * `performance` adds, per teammate, the conversations they resolved today, their average first reply and their average rating.
   * `trend` compares what started and what was resolved today with the same stretch of yesterday (midnight to this time of day), so a
   * morning is not judged against a whole day: { created: { today, yesterday }, resolved: { today, yesterday } }. Only flows have a
   * yesterday; the open / pending / unassigned counts are snapshots and are not compared.
   * Used in: controllers/conversationController.js (overview, GET /v1/conversations/overview).
   */
  overview: async (user) => {
    const access = conversationAccessFilter(user)
    const { open: openStatus, pending: pendingStatus } = constant.conversationStatus
    const isOpen = { $eq: ['$status', openStatus] }
    const customerLast = { $eq: ['$lastPublicMessage.sender', constant.messageSender.contact] }
    const nobody = { $and: [{ $eq: [{ $ifNull: ['$assignee', null] }, null] }, { $eq: [{ $ifNull: ['$assigneeName', null] }, null] }] }
    const count = (condition) => ({ $sum: { $cond: [condition, 1, 0] } })

    // Per-teammate results: resolved since midnight (server time), and the average first reply and rating of the last 7 days.
    // First reply is counted from when the conversation was created, as in Insights (services/reportService.js).
    const startOfToday = new Date()
    startOfToday.setHours(0, 0, 0, 0)
    const weekAgo = new Date(Date.now() - constant.teamPerformanceDays * 24 * 60 * 60 * 1000)
    // Yesterday from midnight up to this same time of day (a fair match for the part of today that has passed).
    const startOfYesterday = new Date(startOfToday)
    startOfYesterday.setDate(startOfYesterday.getDate() - 1)
    const sameTimeYesterday = new Date(startOfYesterday.getTime() + (Date.now() - startOfToday.getTime()))
    const inYesterday = (field) => ({ $and: [{ $gte: [field, startOfYesterday] }, { $lt: [field, sameTimeYesterday] }] })

    const breached = slaBreachedClause()
    const [totals, resolvedTotals, createdTrend, workload, performance, waiting, tags, ads, slaBreached] = await Promise.all([
      Conversation.aggregate([
        { $match: { $and: [access, { status: { $in: [openStatus, pendingStatus] } }] } },
        {
          $group: {
            _id: null,
            open: count(isOpen),
            pending: count({ $eq: ['$status', pendingStatus] }),
            unassigned: count({ $and: [isOpen, nobody] }),
            unattended: count({ $and: [isOpen, customerLast] }),
            unassignedUnattended: count({ $and: [isOpen, nobody, customerLast] }),
            withUnread: count({ $gt: ['$unread', 0] }),
          },
        },
      ]),
      // Resolved conversations: all of them, and the ones resolved since midnight (server time, as "closed today" below).
      Conversation.aggregate([
        { $match: { $and: [access, { status: constant.conversationStatus.resolved }] } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            today: count({ $gte: ['$resolvedAt', startOfToday] }),
            yesterday: count(inYesterday('$resolvedAt')),
          },
        },
      ]),
      // Conversations started today and in the same stretch of yesterday, whatever their status now.
      Conversation.aggregate([
        { $match: { $and: [access, { createdAt: { $gte: startOfYesterday } }] } },
        { $group: { _id: null, today: count({ $gte: ['$createdAt', startOfToday] }), yesterday: count(inYesterday('$createdAt')) } },
      ]),
      Conversation.aggregate([
        { $match: { $and: [access, { status: openStatus, assignee: { $ne: null } }] } },
        { $group: { _id: '$assignee', open: { $sum: 1 }, unattended: count(customerLast) } },
      ]),
      Conversation.aggregate([
        {
          $match: {
            $and: [
              access,
              { assignee: { $ne: null } },
              { $or: [{ resolvedAt: { $gte: startOfToday } }, { firstReplyAt: { $gte: weekAgo } }, { 'rating.ratedAt': { $gte: weekAgo } }] },
            ],
          },
        },
        {
          $group: {
            _id: '$assignee',
            closedToday: count({ $and: [{ $eq: ['$status', constant.conversationStatus.resolved] }, { $gte: ['$resolvedAt', startOfToday] }] }),
            // $avg skips the nulls, so a conversation outside the window or without a reply does not count.
            avgReplySeconds: {
              $avg: { $cond: [{ $gte: ['$firstReplyAt', weekAgo] }, { $divide: [{ $max: [0, { $subtract: ['$firstReplyAt', '$createdAt'] }] }, 1000] }, null] },
            },
            csat: { $avg: { $cond: [{ $gte: ['$rating.ratedAt', weekAgo] }, '$rating.score', null] } },
          },
        },
      ]),
      Conversation.find({ $and: [access, { status: openStatus, 'lastPublicMessage.sender': constant.messageSender.contact }] })
        .sort({ 'lastPublicMessage.createdAt': 1 })
        .limit(constant.inboxPaging.attentionLimit)
        .populate('contact'),
      Conversation.distinct('labels', access),
      Conversation.aggregate([
        { $match: { $and: [access, { 'adReferral.adId': { $exists: true, $nin: [null, ''] } }] } },
        { $sort: { createdAt: -1 } },
        { $group: { _id: '$adReferral.adId', title: { $first: '$adReferral.adTitle' }, conversations: { $sum: 1 } } },
        { $sort: { conversations: -1 } },
      ]),
      breached ? Conversation.countDocuments({ $and: [access, breached] }) : 0,
    ])
    const { open = 0, pending = 0, unassigned = 0, unattended = 0, unassignedUnattended = 0, withUnread = 0 } = totals[0] ?? {}
    const { total: resolved = 0, today: resolvedToday = 0, yesterday: resolvedYesterday = 0 } = resolvedTotals[0] ?? {}
    const { today: createdToday = 0, yesterday: createdYesterday = 0 } = createdTrend[0] ?? {}
    return {
      open,
      pending,
      resolved,
      resolvedToday,
      trend: { created: { today: createdToday, yesterday: createdYesterday }, resolved: { today: resolvedToday, yesterday: resolvedYesterday } },
      unassigned,
      unattended,
      unassignedUnattended,
      withUnread,
      attention: waiting.map((conversation) => serializeConversation(conversation, user)),
      tags: tags.sort(),
      sla: { ...getSlaPolicy(), breached: slaBreached },
      ads: ads.map((row) => ({ adId: row._id, adTitle: row.title ?? null, conversations: row.conversations })),
      workload: workload.map((row) => ({ assigneeId: String(row._id), open: row.open, unattended: row.unattended })),
      performance: performance.map((row) => ({
        assigneeId: String(row._id),
        closedToday: row.closedToday,
        // Whole seconds, or null when there was no reply / rating in the last constant.teamPerformanceDays days.
        avgReplySeconds: row.avgReplySeconds == null ? null : Math.round(row.avgReplySeconds),
        csat: row.csat == null ? null : Math.round(row.csat * 100) / 100,
      })),
    }
  },

  /**
   * Saves an agent message (or private note), clears unread, bumps lastMessageAt for public replies,
   * delivers public replies to the customer (Messenger, Instagram, WhatsApp and Email replies are saved as 'pending' and sent in the background;
   * website chats via the visitor's socket) and returns the new message.
   * Used in: controllers/conversationController.js (sendMessage, POST /v1/conversations/send-message)
   * and socket/index.js (socket action 'conversation:send-message').
   */
  sendMessage: async (user, { conversationId, text, isPrivate, email }) => {
    // Private notes are open to every inbox user; a message the customer sees is for agents only (not admins).
    if (!isPrivate && !hasPermission(user, constant.permission.conversationPublicReply)) {
      throw helper.httpError(StatusCodes.FORBIDDEN, 'conversation.admin_cannot_reply')
    }
    const conversation = await findConversation(user, conversationId)
    // The agent's signature goes under public replies only; the customer and the inbox then see the same text.
    if (!isPrivate && user.signatureEnabled && user.messageSignature) {
      text = `${text}\n\n${user.messageSignature}`
      if (text.length > constant.messageMaxLength) throw helper.httpError(StatusCodes.BAD_REQUEST, 'conversation.message_too_long')
    }
    const viaChannel = !isPrivate && DELIVERED_INBOXES.includes(conversation.inbox)
    // Reply All / Forward / CC / BCC of an Email reply: the recipients are kept on the message so a retry sends the same mail.
    let mail
    let forwardOf
    if (email && viaChannel && conversation.inbox === 'Email') {
      if (email.mode === 'forward') {
        const source = email.forwardOf && email.to.length
          ? await Message.findOne({ _id: email.forwardOf, conversation: conversation._id, sender: constant.messageSender.contact }).select('_id')
          : null
        if (!source) throw helper.httpError(StatusCodes.BAD_REQUEST, 'conversation.forward_invalid')
        forwardOf = source._id
      }
      const people = (list) => list.map((address) => ({ address }))
      mail = { to: people(email.to), cc: people(email.cc), bcc: people(email.bcc) }
    }
    const message = await saveMessage(
      conversation,
      {
        sender: constant.messageSender.agent,
        text,
        isPrivate,
        author: user.name,
        authorId: user._id,
        ...(mail && { mail }),
        ...(forwardOf && { forwardOf }),
        delivery: viaChannel ? constant.messageDelivery.pending : constant.messageDelivery.sent,
      },
      (saved) => {
        conversation.unread = 0
        if (!isPrivate) {
          conversation.lastMessageAt = saved.createdAt
          // A reply sent through a channel only counts as the first reply once the channel took it (deliverReply).
          if (!viaChannel) conversation.firstReplyAt ??= conversation.lastMessageAt
        }
      },
    )

    if (!isPrivate) emitToVisitor(conversation.id, 'widget:message', toVisitorMessage(message))
    await broadcastToAgents(conversation, false, conversation, message)
    notificationService.notifyMentions(conversation, message, user)
    // The reply is already saved and shown as 'pending'; the channel's answer updates it in the background.
    if (viaChannel) deliverReply(message.id)

    return { conversationId: conversation.id, message: serializeMessage(message, user) }
  },

  /**
   * Sends a Messenger, Instagram, WhatsApp or Email reply again when it is 'failed' (or has been 'pending' for too long because the server stopped
   * mid-send). The message is claimed in one atomic update, so two clicks send it once; anything else answers 409
   * 'conversation.retry_not_allowed'. Returns the message, now 'pending'; the outcome is pushed when Meta answers.
   * Used in: controllers/conversationController.js (retryMessage, POST /v1/conversations/retry-message).
   */
  retryMessage: async (user, { messageId }) => {
    const found = await Message.findById(messageId).select('conversation')
    if (!found) throw helper.httpError(StatusCodes.NOT_FOUND, 'conversation.not_found')
    const conversation = await findConversation(user, found.conversation)

    const { pending, failed, stuckSeconds } = constant.messageDelivery
    const stuckBefore = new Date(Date.now() - stuckSeconds * 1000)
    const message = await Message.findOneAndUpdate(
      {
        _id: messageId,
        sender: constant.messageSender.agent,
        isPrivate: { $ne: true },
        $or: [{ delivery: failed }, { delivery: pending, createdAt: { $lt: stuckBefore } }],
      },
      { $set: { delivery: pending }, $unset: { deliveryError: '' } },
      { new: true },
    )
    if (!message || !DELIVERED_INBOXES.includes(conversation.inbox)) throw helper.httpError(StatusCodes.CONFLICT, 'conversation.retry_not_allowed')

    await broadcastToAgents(conversation, false, conversation, message)
    deliverReply(message.id)
    return { conversationId: conversation.id, message: serializeMessage(message, user) }
  },

  /**
   * Saves the new conversation status (resolvedAt follows it), tells the visitor (with `canRate`, so the widget can
   * ask for a rating after a resolve) and other agents, and returns the updated conversation.
   * Used in: controllers/conversationController.js (updateStatus, POST /v1/conversations/status).
   */
  updateStatus: async (user, { conversationId, status }) => {
    const conversation = await findConversation(user, conversationId)
    conversation.setStatus(status)
    await conversation.save()
    emitToVisitor(conversation.id, 'widget:status', { status: visitorStatus(status), canRate: conversation.canBeRated() })
    await broadcastToAgents(conversation)
    return serializeConversation(conversation, user)
  },

  /**
   * Snoozes a conversation the user may access until `until` (milliseconds, validated to be in the future and within
   * constant.snooze.maxDays): it leaves the open list and comes back then (services/snoozeService.js) or when the customer
   * writes again. The visitor still sees it as open. Returns the updated conversation.
   * Used in: controllers/conversationController.js (snooze, POST /v1/conversations/snooze).
   */
  snooze: async (user, { conversationId, until }) => {
    const conversation = await findConversation(user, conversationId)
    conversation.setStatus(constant.conversationStatus.snoozed)
    conversation.snoozedUntil = new Date(until)
    await conversation.save()
    scheduleSnoozeWake(conversation.snoozedUntil)
    await broadcastToAgents(conversation)
    return serializeConversation(conversation, user)
  },

  /**
   * Replaces the conversation's tags (already trimmed and lower-cased by the validator; duplicates dropped here).
   * Used in: controllers/conversationController.js (setLabels, POST /v1/conversations/labels).
   */
  setLabels: async (user, { conversationId, labels }) => {
    const conversation = await findConversation(user, conversationId)
    conversation.labels = [...new Set(labels)]
    await conversation.save()
    await broadcastToAgents(conversation)
    return serializeConversation(conversation, user)
  },

  /**
   * Sets the conversation's urgency (none / low / medium / high / urgent).
   * Used in: controllers/conversationController.js (setPriority, POST /v1/conversations/priority).
   */
  setPriority: async (user, { conversationId, priority }) => {
    const conversation = await findConversation(user, conversationId)
    conversation.priority = priority
    await conversation.save()
    await broadcastToAgents(conversation)
    return serializeConversation(conversation, user)
  },

  /**
   * Assigns a conversation the user may access to an active agent (admins answer no customers, so they are never assignees). An agent can claim one from the
   * unassigned queue or hand their own over; after a hand-over it leaves their inbox (`conversation:remove`).
   * The conversation is checked first, so an inaccessible one answers 404 before the assignee is looked at.
   * The write only applies while the assignment is still the one that was checked, so when two agents claim the
   * same queued conversation at once the first wins and the second gets 409 'conversation.assignment_changed'.
   * The assignee must be connected to the inbox and not Offline (409 'assignment.agent_offline'), and must hold fewer open
   * conversations than their limit (409 'assignment.agent_full'; checked again after the write, so two requests racing for the
   * last free place cannot both succeed). A Busy agent may be given one by hand. These apply to everyone who assigns, admins too.
   * Recorded in the audit trail as 'conversation.assigned' (it was in the queue or named a teammate without an account) or
   * 'conversation.reassigned' (it had an assignee), with the previous and new assignee ids.
   * Used in: controllers/conversationController.js (assign, POST /v1/conversations/assign).
   */
  assign: async (user, { conversationId, assigneeId }, { ip } = {}) => {
    const conversation = await findConversation(user, conversationId)
    const assignee = await User.findOne({
      _id: assigneeId,
      role: constant.role.agent,
      status: constant.userStatus.active,
    })
    if (!assignee) throw helper.httpError(StatusCodes.BAD_REQUEST, 'team.assignee_invalid')

    const previous = accessSnapshot(conversation)
    const previousAssignedAt = conversation.assignedAt ?? null
    // Handing a conversation to someone it is already assigned to changes nothing, so no rule below applies to it.
    const sameAssignee = String(previous.assignee ?? '') === String(assignee._id)
    let limit = 0
    if (!sameAssignee) {
      // The person doing it is plainly at the dashboard, so assigning to oneself needs no separate "connected" proof; anyone
      // else must be connected to the inbox. Either way an agent who chose Offline is refused, and one who is at their limit
      // of open conversations. Busy agents may be given one by hand (only the automatic rule skips them).
      const connected = String(user._id) === String(assignee._id) || (await onlineAgentIds()).has(String(assignee._id))
      const [workspaceMax, counts] = await Promise.all([workspaceLimit(), openCounts([assignee._id])])
      limit = limitOf(assignee, workspaceMax)
      // Only an open conversation counts against the limit; resolved, pending and snoozed ones do not.
      const open = conversation.status === constant.conversationStatus.open ? (counts.get(String(assignee._id)) ?? 0) : 0
      const refusal = refusalFor({ agent: assignee, connected, open, limit, manual: true })
      if (refusal === 'offline') throw helper.httpError(StatusCodes.CONFLICT, 'assignment.agent_offline')
      if (refusal === 'full') throw helper.httpError(StatusCodes.CONFLICT, 'assignment.agent_full')
    }

    const assignedAt = new Date()
    const { matchedCount } = await Conversation.updateOne(
      { _id: conversation._id, assignee: previous.assignee ?? null, assigneeName: previous.assigneeName ?? null },
      { $set: { assignee: assignee._id, assigneeName: assignee.name, assignedAt } },
    )
    if (!matchedCount) throw helper.httpError(StatusCodes.CONFLICT, 'conversation.assignment_changed')
    // Mirror the saved values on the loaded document for the response and the live push (it is not saved again).
    conversation.assignee = assignee._id
    conversation.assigneeName = assignee.name
    conversation.assignedAt = assignedAt
    // The check above and the write are two steps, so another request may have taken the last free place in between. Count
    // again now that this one is saved: if it no longer fits, it is taken back (nothing is recorded or pushed).
    if (!sameAssignee && !(await fitsWithinLimit(conversation, assignee._id, limit))) {
      await putBack(conversation, { ...previous, assignedAt: previousAssignedAt })
      throw helper.httpError(StatusCodes.CONFLICT, 'assignment.agent_full')
    }
    // Recorded once the write went through (a lost race answered 409 above and leaves nothing). Only ids and the inbox
    // name: never the customer's name, email or any message text.
    await auditService.record({
      action: previous.assignee ? 'conversation.reassigned' : 'conversation.assigned',
      actor: user,
      target: { type: 'conversation', id: conversation._id, label: conversation.inbox },
      meta: { from: previous.assignee ? String(previous.assignee) : null, to: String(assignee._id) },
      ip,
    })
    await broadcastToAgents(conversation, false, previous)
    notificationService.notifyAssigned(conversation, assignee, user, previous.assignee)
    return serializeConversation(conversation, user)
  },

  /**
   * One conversation (with its contact, no messages) when the user may open it, else 404 - same rule as every other inbox call.
   * Used in: controllers/conversationController.js (get, GET /v1/conversations/get).
   */
  get: async (user, { conversationId }) => serializeConversation(await findConversation(user, conversationId), user),

  /**
   * Resets the unread counter to 0 (only saves and broadcasts when it was not already 0).
   * Used in: controllers/conversationController.js (markRead, POST /v1/conversations/read)
   * and socket/index.js (socket action 'conversation:read').
   */
  markRead: async (user, { conversationId }) => {
    const conversation = await findConversation(user, conversationId)
    if (conversation.unread) {
      conversation.unread = 0
      await conversation.save()
      await broadcastToAgents(conversation)
    }
    // Opening a conversation reads its notifications too (in every tab of this user).
    notificationService.clearForConversation(user._id, conversation._id)
    return serializeConversation(conversation, user)
  },
}
