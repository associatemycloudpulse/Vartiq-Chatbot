// Downloads of the files that came with an incoming mail (models/emailAttachment.model.js). The caller must be allowed to see
// the file's conversation (helpers/conversationAccess.js), otherwise it is a 404 like any other conversation they cannot reach.
// Imported by controllers/conversationController.js.
import { StatusCodes } from 'http-status-codes'
import { conversationAccessFilter } from '../helpers/conversationAccess.js'
import helper from '../helpers/helper.js'
import Conversation from '../models/conversation.model.js'
import EmailAttachment from '../models/emailAttachment.model.js'

// Types a browser may show inside the page (pictures and PDF). Everything else, and above all HTML, SVG and scripts, is only
// ever downloaded and sent as an opaque binary. Used in: this file (attachmentService.read).
const SAFE_INLINE = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp', 'application/pdf'])

export const attachmentService = {
  /**
   * Returns { filename, contentType, data, inline } for attachment `id`, or throws 404 'conversation.not_found' when it does not
   * exist or its conversation is outside the user's access. `inline` is true only when it was asked for AND the type is safe to
   * show in the page; contentType is the real type for those and application/octet-stream for everything else.
   * Used in: controllers/conversationController.js (attachment, GET /v1/conversations/attachment).
   */
  read: async (user, { id, inline }) => {
    const file = await EmailAttachment.findById(id).select('+data')
    const allowed = file && (await Conversation.exists({ $and: [{ _id: file.conversation }, conversationAccessFilter(user)] }))
    if (!allowed) throw helper.httpError(StatusCodes.NOT_FOUND, 'conversation.not_found')
    const safe = SAFE_INLINE.has(file.contentType)
    return { filename: file.filename, data: file.data, inline: Boolean(inline && safe), contentType: safe ? file.contentType : 'application/octet-stream' }
  },
}
