// Conversation model ("conversations" collection): a support chat thread with a contact. Its messages are in the
// separate "messages" collection (models/message.model.js); the summary fields below keep the inbox list fast.
// Imported by services/conversationService.js.
import mongoose from 'mongoose'
import constant from '../helpers/constant.js'
import toClient from './plugins/toClient.js'

/**
 * Short copy of a message kept on the conversation, so the inbox list can show a preview without reading the
 * messages collection. Text is cut to constant.inboxPaging.summaryLength.
 * Used in: this file (ConversationSchema firstMessage / lastMessage / lastPublicMessage).
 */
const summary = () => ({
  type: new mongoose.Schema(
    {
      sender: { type: String, enum: Object.values(constant.messageSender) },
      text: { type: String },
      isPrivate: { type: Boolean, default: false },
      createdAt: { type: Date },
    },
    { _id: false },
  ),
  default: null,
})

/**
 * Schema for a support conversation.
 * Used in: this file (Conversation model below).
 */
const ConversationSchema = new mongoose.Schema(
  {
    // Customer this conversation is with (populated in services/conversationService.js).
    contact: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', required: true },
    // Channel the conversation came from (Website, WhatsApp, ...).
    inbox: { type: String, enum: constant.inbox, required: true },
    status: {
      type: String,
      enum: Object.values(constant.conversationStatus),
      default: constant.conversationStatus.open,
    },
    // While status is 'snoozed': when the conversation comes back to open (services/snoozeService.js). Null otherwise.
    snoozedUntil: { type: Date, default: null },
    // Assigned agent; assigneeName also holds a name for teammates without a user account (older records).
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    assigneeName: { type: String, default: null },
    // Meta ad that brought the customer in (Click-to-Messenger). Set once, on the first ads referral.
    adReferral: {
      type: new mongoose.Schema(
        {
          adId: { type: String },
          adTitle: { type: String },
          source: { type: String },
          ref: { type: String },
        },
        { _id: false },
      ),
    },
    // When the conversation last got its current assignee (automatic or by hand). The "no reply, reassign" rule counts
    // the customer's wait from the later of this and their last message, so a handed-over chat gets a fresh period.
    assignedAt: { type: Date, default: null },
    // Tags set by the team (lower-case, de-duplicated by services/conversationService.js setLabels).
    labels: { type: [String], default: [] },
    // Urgency chosen by the team; 'none' until someone sets it.
    priority: { type: String, enum: constant.conversationPriority, default: constant.conversationPriority[0] },
    // Subject of an email conversation (the first mail's subject); '' for other inboxes. Replies are sent as "Re: <subject>".
    subject: { type: String, trim: true, maxlength: 300, default: '' },
    // Number of customer messages not yet read by an agent.
    unread: { type: Number, default: 0, min: 0 },
    // Summary of the messages, kept in step by services/messageService.js (saveMessage): how many there are, the first
    // one, the latest one (notes included) and the latest one the customer can see (notes excluded).
    messageCount: { type: Number, default: 0, min: 0 },
    firstMessage: summary(),
    lastMessage: summary(),
    lastPublicMessage: summary(),
    // Used to sort the inbox (newest activity first); private notes do not update it.
    lastMessageAt: { type: Date, default: Date.now },
    // First public reply from the team (private notes do not count). Used for Insights (services/reportService.js).
    firstReplyAt: { type: Date, default: null },
    // When the conversation was last resolved; cleared when it reopens. Set only through setStatus below.
    resolvedAt: { type: Date, default: null },
    // The visitor's rating of the chat after it was resolved (widget). One rating per resolution.
    rating: {
      type: new mongoose.Schema(
        {
          score: { type: Number, min: constant.rating.min, max: constant.rating.max, required: true },
          comment: { type: String, trim: true, maxlength: constant.rating.commentMaxLength, default: '' },
          ratedAt: { type: Date, default: Date.now },
        },
        { _id: false },
      ),
      default: null,
    },
  },
  { timestamps: true },
)

/**
 * Instance method: changes the status and keeps resolvedAt in step (set on resolve, cleared on reopen) and snoozedUntil (cleared unless snoozing).
 * Used in: services/conversationService.js (updateStatus), services/widgetService.js and services/messengerService.js
 * (a customer message reopens a resolved conversation).
 */
ConversationSchema.method('setStatus', function setStatus(status) {
  // Any status other than 'snoozed' ends a snooze.
  if (status !== constant.conversationStatus.snoozed) this.snoozedUntil = null
  if (status === this.status) return
  this.status = status
  this.resolvedAt = status === constant.conversationStatus.resolved ? new Date() : null
})

/**
 * Instance method: true while the visitor may rate the chat — it is resolved and not yet rated since it was resolved.
 * Used in: services/widgetService.js (rate, serializeForVisitor via canRate).
 */
ConversationSchema.method('canBeRated', function canBeRated() {
  if (this.status !== constant.conversationStatus.resolved) return false
  return !this.rating || (this.resolvedAt && this.rating.ratedAt < this.resolvedAt)
})

ConversationSchema.plugin(toClient)
// Speeds up the inbox list sorted by lastMessageAt. `_id` is the tie-break of the paged sort (services/conversationService.js
// list), so the index serves the whole sort instead of MongoDB sorting every match in memory.
ConversationSchema.index({ lastMessageAt: -1, _id: -1 })
// Speeds up Insights, which reads conversations by creation date.
ConversationSchema.index({ createdAt: -1 })
// Speed up the filtered inbox list (status tab, per agent) and a contact's history.
ConversationSchema.index({ status: 1, lastMessageAt: -1, _id: -1 })
ConversationSchema.index({ assignee: 1, status: 1, lastMessageAt: -1, _id: -1 })
ConversationSchema.index({ contact: 1, lastMessageAt: -1 })
// Lets the snooze timer find the conversations that are due.
ConversationSchema.index({ status: 1, snoozedUntil: 1 })
// Speeds up the inbox filtered by tag (`labels` is an array: one index entry per tag).
ConversationSchema.index({ labels: 1, lastMessageAt: -1 })
// Speeds up the inbox filtered by Meta ad.
ConversationSchema.index({ 'adReferral.adId': 1, lastMessageAt: -1 })

// Used in: services/conversationService.js.
const Conversation = mongoose.model('Conversation', ConversationSchema)

export default Conversation
