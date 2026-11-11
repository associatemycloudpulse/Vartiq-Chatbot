// QuickReply model ("quickreplies" collection): saved answers the team inserts in the inbox composer by typing
// `/shortcut`. The text may hold {{contact_name}}, {{contact_first_name}} and {{agent_name}}, filled in by the dashboard.
// Imported by services/quickReplyService.js.
import mongoose from 'mongoose'
import constant from '../helpers/constant.js'
import toClient from './plugins/toClient.js'

/**
 * Schema for one quick reply.
 * Used in: this file (QuickReply model below).
 */
const QuickReplySchema = new mongoose.Schema(
  {
    // What the agent types after "/" (lower-case letters, digits, "-" and "_"); unique in the workspace.
    shortcut: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      match: constant.quickReply.shortcutPattern,
      unique: true,
    },
    text: { type: String, required: true, trim: true, maxlength: constant.quickReply.textMaxLength },
    // Admin who last saved it.
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
)

QuickReplySchema.plugin(toClient, { hidden: ['updatedBy'] })

// Used in: services/quickReplyService.js.
const QuickReply = mongoose.model('QuickReply', QuickReplySchema)

export default QuickReply
