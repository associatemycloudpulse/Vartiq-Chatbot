// Message model ("messages" collection): one chat message of a conversation. Messages live in their own collection
// (not inside the conversation document) so a long conversation never nears MongoDB's 16 MB document limit and the
// inbox can load them a page at a time.
// Imported by services/messageService.js, services/conversationService.js and services/contactService.js.
import mongoose from 'mongoose'
import constant from '../helpers/constant.js'
import toClient from './plugins/toClient.js'

// One mail address: "Name <address>". Used in: MailSchema.
const AddressSchema = new mongoose.Schema({ name: { type: String, default: '' }, address: { type: String, default: '' } }, { _id: false })

// Header details of an Email message (the expandable From / To / CC / BCC / Subject in the inbox). Used in: MessageSchema.
const MailSchema = new mongoose.Schema(
  { from: AddressSchema, to: [AddressSchema], cc: [AddressSchema], bcc: [AddressSchema], subject: { type: String, default: '' }, mailbox: { type: String, default: '' } },
  { _id: false },
)

// A file that came with a mail. Its bytes are in the EmailAttachment with the same _id (models/emailAttachment.model.js);
// `skipped` is true when the file was too big to keep (only its name and size are shown). Used in: MessageSchema.
const AttachmentSchema = new mongoose.Schema({
  filename: { type: String, default: 'attachment' },
  contentType: { type: String, default: 'application/octet-stream' },
  size: { type: Number, default: 0 },
  // True for a picture the cleaned mail body really shows (services/emailService.js receiveEmail), so the inbox does not
  // list it again as a download. Every other file, whatever the sender called it, is listed.
  inline: { type: Boolean, default: false },
  skipped: { type: Boolean, default: false },
})
AttachmentSchema.plugin(toClient)

/**
 * Schema for one message. The conversation keeps a small summary of its messages (see conversation.model.js).
 * Used in: this file (Message model below).
 */
const MessageSchema = new mongoose.Schema({
  conversation: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', required: true },
  // contact, agent or bot.
  sender: { type: String, enum: Object.values(constant.messageSender), required: true },
  text: { type: String, required: true },
  // Display name of the agent who wrote it; authorId links to the User.
  author: { type: String, trim: true },
  authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  // Internal note visible only to agents.
  isPrivate: { type: Boolean, default: false },
  // Where a bot answer came from (FAQ source), if any.
  source: { type: String, default: null },
  // Message id on the external channel (Messenger "mid"); used to ignore webhook retries.
  externalId: { type: String },
  // Whether an agent reply reached the customer (see constant.messageDelivery). Replies sent through Meta or the mailbox
  // are 'pending' until the channel answers, then 'sent' or 'failed' (`deliveryError` says why in plain words). WhatsApp
  // then reports 'delivered' (reached the phone) and 'read' through its webhook (services/whatsappService.js).
  delivery: {
    type: String,
    enum: [
      constant.messageDelivery.pending,
      constant.messageDelivery.sent,
      constant.messageDelivery.delivered,
      constant.messageDelivery.read,
      constant.messageDelivery.failed,
    ],
    default: constant.messageDelivery.sent,
  },
  deliveryError: { type: String },
  // Email only: the mail's HTML made safe (helpers/emailHtml.js) split into what the customer wrote (html) and the quoted
  // earlier mails below it (quotedHtml), the quoted part of the plain text, the header details and the attached files.
  html: { type: String },
  quotedHtml: { type: String },
  // How `html` was cleaned (helpers/emailHtml.js HTML_VERSION). 2: the sender's layout is kept; absent on older mails, whose
  // sizes were removed (the inbox guesses picture sizes for those).
  htmlVersion: { type: Number },
  quotedText: { type: String },
  mail: { type: MailSchema },
  // Email forward only: the customer's message this mail forwards (its text and files are sent along).
  forwardOf: { type: mongoose.Schema.Types.ObjectId, ref: 'Message' },
  attachments: { type: [AttachmentSchema], default: undefined },
  createdAt: { type: Date, default: Date.now },
})

MessageSchema.plugin(toClient)
// Reads one conversation's thread in order, and pages through it with a `before` cursor.
MessageSchema.index({ conversation: 1, createdAt: 1, _id: 1 })
// Full-text index behind the inbox search box (services/conversationService.js searchClause): whole words, any capitals,
// no stemming (language 'none'), so a search for "ticket" finds "Ticket #4521" without scanning every message.
MessageSchema.index({ text: 'text' }, { default_language: 'none' })
// A webhook retry of the same external message can never be saved twice, even when two retries race.
MessageSchema.index({ conversation: 1, externalId: 1 }, { unique: true, partialFilterExpression: { externalId: { $type: 'string' } } })
// Finds the reply a WhatsApp delivered / read receipt is about (the webhook only knows the message id, not the conversation).
MessageSchema.index({ externalId: 1 }, { partialFilterExpression: { externalId: { $type: 'string' } } })

// Used in: services/messageService.js, services/conversationService.js, services/contactService.js,
// services/reportService.js, services/messengerService.js.
const Message = mongoose.model('Message', MessageSchema)

export default Message
