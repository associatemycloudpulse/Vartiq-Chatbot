// HTTP handlers for Settings → Inboxes; they call services/channelService.js.
// Imported by routes/channel/channelRouter.js.
import { StatusCodes } from 'http-status-codes'
import { channelService } from '../services/channelService.js'
import sendResponse from '../utils/sendResponse.js'

/**
 * Channel route handlers. Used in: routes/channel/channelRouter.js.
 */
export const channelController = {
  /**
   * Returns the connection status of every inbox channel.
   * Used in: routes/channel/channelRouter.js (GET /v1/channels).
   */
  status: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await channelService.getStatus(), req.__('common.fetched'))
  },

  /**
   * Connects a Facebook Page ({ pageAccessToken, appSecret }) and returns the updated status.
   * Used in: routes/channel/channelRouter.js (POST /v1/channels/messenger/connect).
   */
  connectMessenger: async (req, res) => {
    const status = await channelService.connectMessenger(req.user, req.body, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, status, req.__('channel.messenger_connected'))
  },

  /**
   * Connects the support mailbox (IMAP + SMTP settings) and returns the updated status.
   * Used in: routes/channel/channelRouter.js (POST /v1/channels/email/connect).
   */
  connectEmail: async (req, res) => {
    const status = await channelService.connectEmail(req.user, req.body, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, status, req.__('channel.email_connected'))
  },

  /**
   * Disconnects the support mailbox and returns the updated status.
   * Used in: routes/channel/channelRouter.js (POST /v1/channels/email/disconnect).
   */
  disconnectEmail: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await channelService.disconnectEmail(req.user, { ip: req.ip }), req.__('channel.email_disconnected'))
  },

  /**
   * Disconnects the Facebook Page and returns the updated status.
   * Used in: routes/channel/channelRouter.js (POST /v1/channels/messenger/disconnect).
   */
  disconnectMessenger: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await channelService.disconnectMessenger(req.user, { ip: req.ip }), req.__('channel.messenger_disconnected'))
  },

  /**
   * Connects an Instagram account through its Facebook Page ({ pageAccessToken, appSecret }) and returns the updated status.
   * Used in: routes/channel/channelRouter.js (POST /v1/channels/instagram/connect).
   */
  connectInstagram: async (req, res) => {
    const status = await channelService.connectInstagram(req.user, req.body, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, status, req.__('channel.instagram_connected'))
  },

  /**
   * Disconnects the Instagram account and returns the updated status.
   * Used in: routes/channel/channelRouter.js (POST /v1/channels/instagram/disconnect).
   */
  disconnectInstagram: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await channelService.disconnectInstagram(req.user, { ip: req.ip }), req.__('channel.instagram_disconnected'))
  },

  /**
   * Connects a WhatsApp number ({ accessToken, appSecret, phoneNumberId, wabaId }) and returns the updated status.
   * Used in: routes/channel/channelRouter.js (POST /v1/channels/whatsapp/connect).
   */
  connectWhatsapp: async (req, res) => {
    const status = await channelService.connectWhatsapp(req.user, req.body, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, status, req.__('channel.whatsapp_connected'))
  },

  /**
   * Disconnects the WhatsApp number and returns the updated status.
   * Used in: routes/channel/channelRouter.js (POST /v1/channels/whatsapp/disconnect).
   */
  disconnectWhatsapp: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await channelService.disconnectWhatsapp(req.user, { ip: req.ip }), req.__('channel.whatsapp_disconnected'))
  },
}
