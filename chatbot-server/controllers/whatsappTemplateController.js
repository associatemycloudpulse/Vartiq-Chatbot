// HTTP handlers for the WhatsApp message templates in Settings → Inboxes; they call services/whatsappTemplateService.js.
// Imported by routes/channel/channelRouter.js.
import { StatusCodes } from 'http-status-codes'
import sendResponse from '../utils/sendResponse.js'
import { whatsappTemplateService } from '../services/whatsappTemplateService.js'

/**
 * Template route handlers. Used in: routes/channel/channelRouter.js.
 */
export const whatsappTemplateController = {
  /**
   * Lists the saved templates, newest first.
   * Used in: routes/channel/channelRouter.js (GET /v1/channels/whatsapp/templates).
   */
  list: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await whatsappTemplateService.list(), req.__('common.fetched'))
  },

  /**
   * Sends a new template ({ name, language, category, body, footer?, examples? }) to Meta for approval.
   * Used in: routes/channel/channelRouter.js (POST /v1/channels/whatsapp/templates).
   */
  create: async (req, res) => {
    const template = await whatsappTemplateService.create(req.user, req.body)
    sendResponse(res, StatusCodes.CREATED, template, req.__('channel.template_created'))
  },

  /**
   * Reloads every template and its review state from Meta and returns the list.
   * Used in: routes/channel/channelRouter.js (POST /v1/channels/whatsapp/templates/sync).
   */
  sync: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await whatsappTemplateService.sync(), req.__('channel.template_synced'))
  },

  /**
   * Deletes a template at Meta and here.
   * Used in: routes/channel/channelRouter.js (POST /v1/channels/whatsapp/templates/:id/delete).
   */
  remove: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await whatsappTemplateService.remove(req.validated.id), req.__('channel.template_deleted'))
  },
}
