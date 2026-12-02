// In-app notifications (the bell): a new customer message, a conversation assigned to a teammate, or a mention of a teammate in a
// conversation. Every notification is SAVED first and only then pushed live ('notification:new' to the recipient's sockets, any tab,
// any API process), so a teammate who is offline finds it after signing in and a refresh loses nothing.
// Rules: nobody is notified about their own action; only people who may open the conversation (helpers/conversationAccess.js) are
// notified or see the notification; an unread notification of the same kind for the same conversation is UPDATED (its `count`
// grows) instead of adding another, so a busy chat is one row; reading is idempotent. Notification problems never break the
// message / assignment that caused them (they are logged and skipped).
// Imported by services/conversationService.js, services/assignmentService.js, controllers/notificationController.js.
import { StatusCodes } from 'http-status-codes'
import i18n from 'i18n'
import constant from '../helpers/constant.js'
import { canAccessConversation, conversationAccessFilter } from '../helpers/conversationAccess.js'
import { decodeCursor, encodeCursor } from '../helpers/cursor.js'
import helper from '../helpers/helper.js'
import Conversation from '../models/conversation.model.js'
import Notification from '../models/notification.model.js'
import User from '../models/user.model.js'
import { emitToUser } from '../socket/index.js'

const { notification: rules, messageSender, userStatus } = constant

// Roles that have an inbox (so can be notified). Used in: this file (inboxUsers).
const INBOX_ROLES = [constant.role.superAdmin, constant.role.admin, constant.role.agent]

/** One line of text for a notification: whitespace collapsed, cut to the stored length. */
const preview = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, rules.messageMax)

/** Active teammates who have an inbox. Used in: this file (recipientsOf, notifyMentions). */
const inboxUsers = () => User.find({ role: { $in: INBOX_ROLES }, status: userStatus.active }).select('name email role')

/**
 * How many unread notifications the user has for conversations they may still open (one that was handed to someone else
 * no longer counts). Used in: this file (record, list, markRead, markAllRead, pushCount).
 */
const unreadCountOf = async (user) => {
  const ids = await Notification.distinct('conversationId', { recipientId: user._id, isRead: false })
  if (!ids.length) return 0
  const open = await Conversation.find({ $and: [{ _id: { $in: ids } }, conversationAccessFilter(user)] }).distinct('_id')
  return Notification.countDocuments({ recipientId: user._id, isRead: false, conversationId: { $in: open } })
}

/** Sends the new unread number to every open tab of the user (after reading from another tab, for instance). */
const pushCount = async (user) => emitToUser(user._id, 'notification:count', { unreadCount: await unreadCountOf(user) })

/**
 * Saves one notification for `recipient` and pushes it. Returns null when nothing is created (own action).
 * An unread one of the same kind for the same conversation is updated instead (fresh text and time, `count` + 1).
 * Used in: this file (notifyNewMessage, notifyAssigned, notifyMentions).
 */
const record = async ({ recipient, type, title, message, conversation, sender = null, senderName = '' }) => {
  if (sender && String(sender._id) === String(recipient._id)) return null
  const filter = { recipientId: recipient._id, conversationId: conversation._id, type, isRead: false }
  const update = {
    $set: { title, message: preview(message), senderId: sender?._id ?? null, senderName, inbox: conversation.inbox, createdAt: new Date() },
    $inc: { count: 1 },
  }
  let saved
  try {
    saved = await Notification.findOneAndUpdate(filter, update, { upsert: true, new: true })
  } catch (err) {
    // Two messages arrived together and both tried to insert: the unique index let one win, so this one updates it.
    if (err?.code !== 11000) throw err
    saved = await Notification.findOneAndUpdate(filter, update, { new: true })
  }
  emitToUser(recipient._id, 'notification:new', { notification: saved.toJSON(), unreadCount: await unreadCountOf(recipient) })
  return saved
}

/** Runs a notification job without ever failing the caller: a problem is logged and skipped. */
const safely = async (label, job) => {
  try {
    return await job()
  } catch (err) {
    console.error(`[notification] ${label} failed: ${err.message}`)
    return null
  }
}

/**
 * Who hears about a customer's message: the teammate it is assigned to, or - when nobody has it yet - everyone who may take it from
 * the queue (admins and agents with the queue permission).
 * Used in: this file (notifyNewMessage).
 */
const recipientsOf = async (conversation) => {
  const users = await inboxUsers()
  if (conversation.assignee) return users.filter((user) => String(user._id) === String(conversation.assignee._id ?? conversation.assignee))
  return users.filter((user) => canAccessConversation(user, conversation))
}

export const notificationService = {
  /**
   * A customer wrote: notifies the teammate who has the conversation, or the whole queue while it is unassigned.
   * Used in: services/conversationService.js (broadcastToAgents, when the customer wrote).
   */
  notifyNewMessage: (conversation, message) =>
    safely('new message', async () => {
      if (message.sender !== messageSender.contact || message.isPrivate) return
      const recipients = await recipientsOf(conversation)
      const name = conversation.contact?.name ?? ''
      await Promise.all(
        recipients.map((recipient) =>
          record({
            recipient,
            type: 'new_message',
            title: i18n.__('notification.new_message'),
            message: name ? `${name}: ${preview(message.text)}` : preview(message.text),
            conversation,
            senderName: name,
          }),
        ),
      )
    }),

  /**
   * A conversation was handed to `assignee` (by `actor`, or by the automatic assignment when `actor` is null).
   * `previousId` (the former assignee) stops being notified: their unread notifications for it are cleared.
   * Used in: services/conversationService.js (assign) and services/assignmentService.js.
   */
  notifyAssigned: (conversation, assignee, actor = null, previousId = null) =>
    safely('assigned', async () => {
      if (previousId && String(previousId) !== String(assignee._id)) await notificationService.clearForConversation(previousId, conversation._id)
      const name = conversation.contact?.name ?? ''
      await record({
        recipient: assignee,
        type: 'conversation_assigned',
        title: i18n.__('notification.assigned'),
        message: actor ? i18n.__('notification.assigned_by', { name: actor.name, contact: name }) : i18n.__('notification.assigned_auto', { contact: name }),
        conversation,
        sender: actor,
        senderName: actor?.name ?? name,
      })
    }),

  /**
   * An agent wrote `@name` (first name, full name without spaces, or the part of the email before the @) in a reply or private
   * note: each mentioned teammate who may open the conversation is notified (not the author; a name that matches nobody is just text).
   * Used in: services/conversationService.js (sendMessage).
   */
  notifyMentions: (conversation, message, author) =>
    safely('mention', async () => {
      const tokens = new Set([...String(message.text ?? '').matchAll(/@([\p{L}\p{N}._-]{2,40})/gu)].map((match) => match[1].toLowerCase()))
      if (!tokens.size) return
      const names = (user) => [user.name.split(/\s+/)[0], user.name.replace(/\s+/g, ''), user.email.split('@')[0]].map((value) => value.toLowerCase())
      const mentioned = (await inboxUsers()).filter((user) => names(user).some((value) => tokens.has(value)) && canAccessConversation(user, conversation))
      await Promise.all(
        mentioned.map((recipient) =>
          record({
            recipient,
            type: 'mention',
            title: i18n.__('notification.mention'),
            message: i18n.__('notification.mentioned_by', { name: author.name, text: preview(message.text) }),
            conversation,
            sender: author,
            senderName: author.name,
          }),
        ),
      )
    }),

  /**
   * One page of the user's notifications, newest first (`before` = the cursor of the previous page, `unreadOnly` hides read ones).
   * Notifications of a conversation the user may no longer open are left out. Returns { items, hasMore, nextCursor, unreadCount }.
   * Used in: controllers/notificationController.js (GET /v1/notifications/list).
   */
  list: async (user, { before, limit = rules.pageSize, unreadOnly = false }) => {
    const query = { recipientId: user._id, ...(unreadOnly && { isRead: false }) }
    if (before) {
      const [at, id] = decodeCursor(before, ['int', 'id'])
      query.$or = [{ createdAt: { $lt: new Date(at) } }, { createdAt: new Date(at), _id: { $lt: id } }]
    }
    const found = await Notification.find(query).sort({ createdAt: -1, _id: -1 }).limit(limit + 1)
    const hasMore = found.length > limit
    const page = found.slice(0, limit)
    const open = new Set(
      (await Conversation.find({ $and: [{ _id: { $in: page.map((item) => item.conversationId) } }, conversationAccessFilter(user)] }).distinct('_id')).map(String),
    )
    const last = page.at(-1)
    return {
      items: page.filter((item) => open.has(String(item.conversationId))).map((item) => item.toJSON()),
      hasMore,
      nextCursor: hasMore && last ? encodeCursor([last.createdAt.getTime(), String(last._id)]) : null,
      unreadCount: await unreadCountOf(user),
    }
  },

  /** The user's unread number. Used in: controllers/notificationController.js (GET /v1/notifications/unread-count). */
  unreadCount: async (user) => ({ unreadCount: await unreadCountOf(user) }),

  /**
   * Marks one notification of the user as read (reading it again is fine). Someone else's, or a missing one, is 404.
   * Used in: controllers/notificationController.js (POST /v1/notifications/read).
   */
  markRead: async (user, { id }) => {
    const found = await Notification.findOneAndUpdate({ _id: id, recipientId: user._id, isRead: false }, { isRead: true, readAt: new Date() }, { new: true })
    const notification = found ?? (await Notification.findOne({ _id: id, recipientId: user._id }))
    if (!notification) throw helper.httpError(StatusCodes.NOT_FOUND, 'notification.not_found')
    await pushCount(user)
    return { notification: notification.toJSON(), unreadCount: await unreadCountOf(user) }
  },

  /** Marks every notification of the user as read. Used in: controllers/notificationController.js (POST /v1/notifications/read-all). */
  markAllRead: async (user) => {
    const { modifiedCount } = await Notification.updateMany({ recipientId: user._id, isRead: false }, { isRead: true, readAt: new Date() })
    await pushCount(user)
    return { updated: modifiedCount, unreadCount: 0 }
  },

  /**
   * Reads the user's unread notifications of one conversation (they opened it, or it was handed to someone else).
   * Used in: this file (notifyAssigned) and services/conversationService.js (markRead).
   */
  clearForConversation: async (userId, conversationId) => {
    const { modifiedCount } = await Notification.updateMany({ recipientId: userId, conversationId, isRead: false }, { isRead: true, readAt: new Date() })
    if (modifiedCount) {
      const user = await User.findById(userId).select('role status')
      if (user) await pushCount(user)
    }
  },
}
