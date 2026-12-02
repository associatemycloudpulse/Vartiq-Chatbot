// One in-app notification for one teammate (the bell in the dashboard): a new customer message, a conversation assigned to
// them, or a mention in a conversation. Saved before it is pushed live, so an offline teammate finds it after signing in.
// Several unread notifications of the same kind for the same conversation are one row whose `count` grows (see
// services/notificationService.js), so a busy chat never fills the bell. `senderId` is the teammate who caused it (empty for a
// customer; `senderName` then holds the customer's name).
// Used in: services/notificationService.js.
import mongoose from 'mongoose'
import constant from '../helpers/constant.js'
import toClient from './plugins/toClient.js'

const NotificationSchema = new mongoose.Schema(
  {
    recipientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: constant.notification.types, required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    message: { type: String, default: '', trim: true, maxlength: constant.notification.messageMax },
    conversationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', required: true },
    senderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    senderName: { type: String, default: '', trim: true, maxlength: 120 },
    inbox: { type: String, default: '' },
    count: { type: Number, default: 1, min: 1 },
    isRead: { type: Boolean, default: false },
    readAt: { type: Date, default: null },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
)

NotificationSchema.plugin(toClient)
// The bell's list (newest first) and its unread count.
NotificationSchema.index({ recipientId: 1, createdAt: -1, _id: -1 })
NotificationSchema.index({ recipientId: 1, isRead: 1, createdAt: -1 })
// At most one unread notification of a kind per teammate and conversation: a repeat updates it instead of adding another.
NotificationSchema.index({ recipientId: 1, conversationId: 1, type: 1 }, { unique: true, partialFilterExpression: { isRead: false } })

const Notification = mongoose.model('Notification', NotificationSchema)

export default Notification
