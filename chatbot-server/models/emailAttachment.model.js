// EmailAttachment model ("emailattachments" collection): the bytes of one file that came with an incoming mail. The message
// keeps only the file's name, type and size (message.attachments); the bytes live here so reading a thread never loads them and
// so a message document stays far below MongoDB's 16 MB limit (a file is at most MAX_ATTACHMENT_BYTES).
// Imported by services/emailService.js and services/attachmentService.js.
import mongoose from 'mongoose'

const EmailAttachmentSchema = new mongoose.Schema({
  conversation: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', required: true, index: true },
  filename: { type: String, required: true },
  contentType: { type: String, required: true },
  size: { type: Number, required: true },
  data: { type: Buffer, required: true, select: false },
  createdAt: { type: Date, default: Date.now },
})

// Used in: services/emailService.js, services/attachmentService.js.
const EmailAttachment = mongoose.model('EmailAttachment', EmailAttachmentSchema)

export default EmailAttachment
