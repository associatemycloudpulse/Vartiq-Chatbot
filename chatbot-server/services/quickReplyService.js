// Quick replies (QuickReply model): saved answers the inbox composer offers when an agent types "/".
// Everyone in the inbox can read them; only admins create, edit and delete them.
// Imported by controllers/quickReplyController.js.
import { StatusCodes } from 'http-status-codes'
import constant from '../helpers/constant.js'
import helper from '../helpers/helper.js'
import QuickReply from '../models/quickReply.model.js'

/**
 * Throws 409 'quickReply.shortcut_exist' when another quick reply (not `exceptId`) already uses the shortcut.
 * Used in: this file (save).
 */
const assertShortcutFree = async (shortcut, exceptId) => {
  const filter = exceptId ? { shortcut, _id: { $ne: exceptId } } : { shortcut }
  if (await QuickReply.exists(filter)) throw helper.httpError(StatusCodes.CONFLICT, 'quickReply.shortcut_exist')
}

/**
 * Quick reply service methods. Used in: controllers/quickReplyController.js.
 */
export const quickReplyService = {
  /**
   * All quick replies, sorted by shortcut.
   * Used in: controllers/quickReplyController.js (list, GET /v1/quick-replies).
   */
  list: async () => (await QuickReply.find().sort({ shortcut: 1 })).map((reply) => reply.toJSON()),

  /**
   * Creates a quick reply, or updates the one with `id`. Shortcuts are unique; the workspace keeps at most
   * constant.quickReply.max of them.
   * Used in: controllers/quickReplyController.js (save, POST /v1/quick-replies/save).
   */
  save: async (user, { id, shortcut, text }) => {
    await assertShortcutFree(shortcut, id)
    if (!id) {
      if ((await QuickReply.estimatedDocumentCount()) >= constant.quickReply.max) {
        throw helper.httpError(StatusCodes.BAD_REQUEST, 'quickReply.limit_reached')
      }
      return (await QuickReply.create({ shortcut, text, updatedBy: user._id })).toJSON()
    }

    const reply = await QuickReply.findById(id)
    if (!reply) throw helper.httpError(StatusCodes.NOT_FOUND, 'quickReply.not_found')
    Object.assign(reply, { shortcut, text, updatedBy: user._id })
    await reply.save()
    return reply.toJSON()
  },

  /**
   * Deletes a quick reply.
   * Used in: controllers/quickReplyController.js (remove, POST /v1/quick-replies/delete).
   */
  remove: async ({ id }) => {
    const reply = await QuickReply.findByIdAndDelete(id)
    if (!reply) throw helper.httpError(StatusCodes.NOT_FOUND, 'quickReply.not_found')
    return { id }
  },
}
