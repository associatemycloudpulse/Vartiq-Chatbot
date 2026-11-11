// Inbox channel settings (Settings → Inboxes): connection status, connecting / disconnecting a Facebook Page, an Instagram
// account, a WhatsApp number and the support mailbox, and sending agent replies to Messenger, Instagram, WhatsApp and Email
// customers (sendReply).
// Imported by controllers/channelController.js, services/messengerService.js, services/instagramService.js,
// services/whatsappService.js, services/emailService.js, services/conversationService.js and services/autoResolveService.js.
import crypto from 'crypto'
import { StatusCodes } from 'http-status-codes'
import { env } from '../config/env.js'
import helper from '../helpers/helper.js'
import instagram from '../helpers/instagram.js'
import messenger from '../helpers/messenger.js'
import { isEncrypted } from '../helpers/secretBox.js'
import { mailbox } from '../helpers/mailbox.js'
import Channel from '../models/channel.model.js'
import whatsapp from '../helpers/whatsapp.js'
import Message from '../models/message.model.js'
import EmailAttachment from '../models/emailAttachment.model.js'
import { auditService } from './auditService.js'

// Channel types. Used in: this file, services/messengerService.js, services/instagramService.js, services/whatsappService.js
// and services/emailService.js.
export const MESSENGER = 'messenger'
export const INSTAGRAM = 'instagram'
export const WHATSAPP = 'whatsapp'
export const EMAIL = 'email'

/**
 * Returns the channel document of `type`, creating it (with a fresh verify token) the first time.
 * Pass `withSecrets` to also load the Page token, app secret and mailbox password.
 * Used in: this file (getMessengerChannel, getEmailChannel).
 */
const getChannel = async (type, withSecrets) => {
  const query = () => Channel.findOne({ type }).select(withSecrets ? '+pageAccessToken +appSecret +mailPass' : '')
  const existing = await query()
  if (existing) return existing
  try {
    await Channel.create({ type, verifyToken: crypto.randomBytes(24).toString('hex') })
  } catch (err) {
    if (err.code !== 11000) throw err
  }
  return query()
}

/**
 * The Messenger channel document. Pass `withSecrets` to also load the Page token and app secret.
 * Used in: this file (getStatus, connectMessenger, disconnectMessenger, sendMessengerReply) and services/messengerService.js.
 */
export const getMessengerChannel = ({ withSecrets = false } = {}) => getChannel(MESSENGER, withSecrets)

/**
 * The Instagram channel document. Pass `withSecrets` to also load the Page token and app secret.
 * Used in: this file (fullStatus, connectInstagram, disconnectInstagram, sendInstagramReply) and services/instagramService.js.
 */
export const getInstagramChannel = ({ withSecrets = false } = {}) => getChannel(INSTAGRAM, withSecrets)

/**
 * The WhatsApp channel document. Pass `withSecrets` to also load the access token and app secret.
 * Used in: this file (fullStatus, connectWhatsapp, disconnectWhatsapp, sendWhatsappReply) and services/whatsappService.js.
 */
export const getWhatsappChannel = ({ withSecrets = false } = {}) => getChannel(WHATSAPP, withSecrets)

/**
 * The Email channel document. Pass `withSecrets` to also load the mailbox password.
 * Used in: this file (getStatus, connectEmail, disconnectEmail, sendEmailReply) and services/emailService.js.
 */
export const getEmailChannel = ({ withSecrets = false } = {}) => getChannel(EMAIL, withSecrets)

/**
 * The settings a mailbox call needs (helpers/mailbox.js), or null while the Email inbox is not connected.
 * The channel must have been loaded with secrets.
 * Used in: this file (sendEmailReply) and services/emailService.js (pollEmail).
 */
export const emailConfigOf = (channel) =>
  channel.connectedAt && channel.emailAddress && channel.mailPass
    ? {
        address: channel.emailAddress,
        user: channel.mailUser || channel.emailAddress,
        password: channel.mailPass,
        imapHost: channel.imapHost,
        imapPort: channel.imapPort,
        imapSecure: channel.imapSecure,
        smtpHost: channel.smtpHost,
        smtpPort: channel.smtpPort,
        smtpSecure: channel.smtpSecure,
      }
    : null

/**
 * Encrypts the Page token and app secret that were saved as plain text before ENCRYPTION_KEY was set. Does nothing
 * while no key is set. Returns how many values were encrypted.
 * Used in: app.js (startup).
 */
export const encryptStoredSecrets = async () => {
  if (!env.encryptionKey) return 0
  let encrypted = 0
  for (const channel of await Channel.find().select('+pageAccessToken +appSecret +mailPass')) {
    for (const field of ['pageAccessToken', 'appSecret', 'mailPass']) {
      const stored = channel.get(field, null, { getters: false })
      if (stored && !isEncrypted(stored)) {
        channel.set(field, stored)
        encrypted += 1
      }
    }
    if (channel.isModified()) await channel.save()
  }
  return encrypted
}

/**
 * Builds the Inboxes status sent to Settings: Website is always live; Messenger shows its Page plus the webhook
 * URL and verify token to paste into the Meta app (webhookUrl is null until PUBLIC_SERVER_URL is set).
 * Used in: this file (getStatus, connectMessenger, disconnectMessenger).
 */
const toStatus = (channel) => ({
  website: { connected: true },
  messenger: {
    connected: Boolean(channel.pageId),
    pageId: channel.pageId,
    pageName: channel.pageName,
    connectedAt: channel.connectedAt?.getTime() ?? null,
    verifyToken: channel.verifyToken,
    webhookUrl: env.publicServerUrl ? `${env.publicServerUrl}/v1/webhooks/messenger` : null,
  },
})

/**
 * The Instagram inbox status sent to Settings: the linked account plus the webhook URL and verify token to paste into
 * the Meta app (webhookUrl is null until PUBLIC_SERVER_URL is set). Secrets are never included.
 * Used in: this file (fullStatus).
 */
const toInstagramStatus = (channel) => ({
  connected: Boolean(channel.instagramId),
  accountId: channel.instagramId,
  username: channel.instagramUsername,
  pageId: channel.pageId,
  pageName: channel.pageName,
  connectedAt: channel.connectedAt?.getTime() ?? null,
  verifyToken: channel.verifyToken,
  webhookUrl: env.publicServerUrl ? `${env.publicServerUrl}/v1/webhooks/instagram` : null,
})

/**
 * The WhatsApp inbox status sent to Settings: the connected number plus the webhook URL and verify token. Secrets are
 * never included.
 * Used in: this file (fullStatus).
 */
const toWhatsappStatus = (channel) => ({
  connected: Boolean(channel.phoneNumberId),
  phoneNumberId: channel.phoneNumberId,
  wabaId: channel.wabaId,
  displayPhone: channel.displayPhone,
  verifiedName: channel.verifiedName,
  connectedAt: channel.connectedAt?.getTime() ?? null,
  verifyToken: channel.verifyToken,
  webhookUrl: env.publicServerUrl ? `${env.publicServerUrl}/v1/webhooks/whatsapp` : null,
})

/**
 * The Email inbox status sent to Settings. The password is never included.
 * Used in: this file (fullStatus).
 */
const toEmailStatus = (channel) => ({
  connected: Boolean(channel.connectedAt && channel.emailAddress),
  address: channel.emailAddress,
  user: channel.mailUser,
  imapHost: channel.imapHost,
  imapPort: channel.imapPort,
  imapSecure: channel.imapSecure,
  smtpHost: channel.smtpHost,
  smtpPort: channel.smtpPort,
  smtpSecure: channel.smtpSecure,
  connectedAt: channel.connectedAt?.getTime() ?? null,
  lastCheckedAt: channel.lastCheckedAt?.getTime() ?? null,
  lastError: channel.lastError,
})

/**
 * The status of every inbox channel. Used in: this file (getStatus and every connect / disconnect).
 */
const fullStatus = async () => ({
  ...toStatus(await getMessengerChannel()),
  instagram: toInstagramStatus(await getInstagramChannel()),
  whatsapp: toWhatsappStatus(await getWhatsappChannel()),
  email: toEmailStatus(await getEmailChannel()),
})

/**
 * Channel service methods. Used in: controllers/channelController.js and services/conversationService.js.
 */
/**
 * Writes the audit entry of a channel being connected or disconnected: who, and which channel (messenger, instagram, whatsapp
 * or email). Never a token, secret, page name, phone number or mail address.
 * Used in: this file (every connect and disconnect of channelService).
 */
const auditChannel = (user, action, channel, type, ip) =>
  auditService.record({ action, actor: user, target: { type: 'channel', id: channel._id, label: type }, meta: { channel: type }, ip })

export const channelService = {
  /**
   * Returns the status of every inbox channel.
   * Used in: controllers/channelController.js (status, GET /v1/channels).
   */
  getStatus: () => fullStatus(),

  /**
   * Checks the Page access token with Meta, subscribes the Page to the app webhook and saves the Page and secrets.
   * Used in: controllers/channelController.js (connectMessenger, POST /v1/channels/messenger/connect).
   */
  connectMessenger: async (user, { pageAccessToken, appSecret }, { ip } = {}) => {
    let page
    try {
      page = await messenger.getPage(pageAccessToken)
    } catch (err) {
      console.error(`[messenger] Page token check failed: ${err.message}`)
      throw helper.httpError(StatusCodes.BAD_REQUEST, 'channel.messenger_token_invalid')
    }
    try {
      await messenger.subscribePage(page.id, pageAccessToken)
    } catch (err) {
      console.error(`[messenger] Webhook subscription failed: ${err.message}`)
      throw helper.httpError(StatusCodes.BAD_REQUEST, 'channel.messenger_subscribe_failed')
    }

    const channel = await getMessengerChannel()
    Object.assign(channel, {
      pageId: page.id,
      pageName: page.name,
      pageAccessToken,
      appSecret,
      connectedAt: new Date(),
      connectedBy: user.name,
    })
    await channel.save()
    await auditChannel(user, 'channel.connected', channel, 'messenger', ip)
    return fullStatus()
  },

  /**
   * Forgets the connected Page and its secrets (the verify token is kept so the Meta webhook stays valid).
   * Used in: controllers/channelController.js (disconnectMessenger, POST /v1/channels/messenger/disconnect).
   */
  disconnectMessenger: async (user, { ip } = {}) => {
    const channel = await getMessengerChannel()
    Object.assign(channel, { pageId: null, pageName: null, pageAccessToken: null, appSecret: null, connectedAt: null, connectedBy: null })
    await channel.save()
    await auditChannel(user, 'channel.disconnected', channel, 'messenger', ip)
    return fullStatus()
  },

  /**
   * Checks the Page token with Meta, finds the Instagram professional account linked to that Page (400 when there is
   * none), subscribes the Page to the app webhook and saves the account and secrets.
   * Used in: controllers/channelController.js (connectInstagram, POST /v1/channels/instagram/connect).
   */
  connectInstagram: async (user, { pageAccessToken, appSecret }, { ip } = {}) => {
    let page
    let account
    try {
      page = await messenger.getPage(pageAccessToken)
      account = await instagram.getLinkedAccount(page.id, pageAccessToken)
    } catch (err) {
      console.error(`[instagram] Page token check failed: ${err.message}`)
      throw helper.httpError(StatusCodes.BAD_REQUEST, 'channel.instagram_token_invalid')
    }
    if (!account) throw helper.httpError(StatusCodes.BAD_REQUEST, 'channel.instagram_no_account')
    try {
      await messenger.subscribePage(page.id, pageAccessToken)
    } catch (err) {
      console.error(`[instagram] Webhook subscription failed: ${err.message}`)
      throw helper.httpError(StatusCodes.BAD_REQUEST, 'channel.instagram_subscribe_failed')
    }

    const channel = await getInstagramChannel()
    Object.assign(channel, {
      pageId: page.id,
      pageName: page.name,
      instagramId: account.id,
      instagramUsername: account.username ?? null,
      pageAccessToken,
      appSecret,
      connectedAt: new Date(),
      connectedBy: user.name,
    })
    await channel.save()
    await auditChannel(user, 'channel.connected', channel, 'instagram', ip)
    return fullStatus()
  },

  /**
   * Forgets the connected Instagram account and its secrets (the verify token is kept so the Meta webhook stays valid).
   * Used in: controllers/channelController.js (disconnectInstagram, POST /v1/channels/instagram/disconnect).
   */
  disconnectInstagram: async (user, { ip } = {}) => {
    const channel = await getInstagramChannel()
    Object.assign(channel, {
      pageId: null,
      pageName: null,
      instagramId: null,
      instagramUsername: null,
      pageAccessToken: null,
      appSecret: null,
      connectedAt: null,
      connectedBy: null,
    })
    await channel.save()
    await auditChannel(user, 'channel.disconnected', channel, 'instagram', ip)
    return fullStatus()
  },

  /**
   * Checks the access token against the phone number with Meta, subscribes the app to the WhatsApp Business Account
   * and saves the number and secrets.
   * Used in: controllers/channelController.js (connectWhatsapp, POST /v1/channels/whatsapp/connect).
   */
  connectWhatsapp: async (user, { accessToken, appSecret, phoneNumberId, wabaId }, { ip } = {}) => {
    let phone
    try {
      phone = await whatsapp.getPhoneNumber(phoneNumberId, accessToken)
    } catch (err) {
      console.error(`[whatsapp] Phone number check failed: ${err.message}`)
      throw helper.httpError(StatusCodes.BAD_REQUEST, 'channel.whatsapp_token_invalid')
    }
    try {
      await whatsapp.subscribeAccount(wabaId, accessToken)
    } catch (err) {
      console.error(`[whatsapp] Webhook subscription failed: ${err.message}`)
      throw helper.httpError(StatusCodes.BAD_REQUEST, 'channel.whatsapp_subscribe_failed')
    }

    const channel = await getWhatsappChannel()
    Object.assign(channel, {
      phoneNumberId,
      wabaId,
      displayPhone: phone.display_phone_number ?? null,
      verifiedName: phone.verified_name ?? null,
      pageAccessToken: accessToken,
      appSecret,
      connectedAt: new Date(),
      connectedBy: user.name,
    })
    await channel.save()
    await auditChannel(user, 'channel.connected', channel, 'whatsapp', ip)
    return fullStatus()
  },

  /**
   * Forgets the connected WhatsApp number and its secrets (the verify token is kept so the Meta webhook stays valid).
   * Used in: controllers/channelController.js (disconnectWhatsapp, POST /v1/channels/whatsapp/disconnect).
   */
  disconnectWhatsapp: async (user, { ip } = {}) => {
    const channel = await getWhatsappChannel()
    Object.assign(channel, {
      phoneNumberId: null,
      wabaId: null,
      displayPhone: null,
      verifiedName: null,
      pageAccessToken: null,
      appSecret: null,
      connectedAt: null,
      connectedBy: null,
    })
    await channel.save()
    await auditChannel(user, 'channel.disconnected', channel, 'whatsapp', ip)
    return fullStatus()
  },

  /**
   * Checks the mailbox settings (IMAP sign-in, SMTP sign-in) and saves them with the password encrypted. Only mail that
   * arrives after this moment is imported. Throws 400 with the reason when a host is not allowed or a sign-in fails.
   * Used in: controllers/channelController.js (connectEmail, POST /v1/channels/email/connect).
   */
  connectEmail: async (user, body, { ip } = {}) => {
    const config = { ...body, user: body.user || body.address }
    await mailbox.checkHost(config.imapHost)
    await mailbox.checkHost(config.smtpHost)
    let position
    try {
      position = await mailbox.verify(config)
    } catch (err) {
      console.error(`[email] Mailbox check failed at ${err.stage ?? 'connect'}: ${err.message}`)
      throw helper.httpError(StatusCodes.BAD_REQUEST, err.stage === 'smtp' ? 'channel.email_smtp_failed' : 'channel.email_imap_failed')
    }

    const channel = await getEmailChannel()
    Object.assign(channel, {
      emailAddress: config.address,
      mailUser: config.user,
      mailPass: config.password,
      imapHost: config.imapHost,
      imapPort: config.imapPort,
      imapSecure: config.imapSecure,
      smtpHost: config.smtpHost,
      smtpPort: config.smtpPort,
      smtpSecure: config.smtpSecure,
      mailUidValidity: position.uidValidity,
      mailLastUid: position.lastUid,
      lastCheckedAt: new Date(),
      lastError: null,
      connectedAt: new Date(),
      connectedBy: user.name,
    })
    await channel.save()
    await auditChannel(user, 'channel.connected', channel, 'email', ip)
    return fullStatus()
  },

  /**
   * Forgets the mailbox settings and password. Conversations already imported stay.
   * Used in: controllers/channelController.js (disconnectEmail, POST /v1/channels/email/disconnect).
   */
  disconnectEmail: async (user, { ip } = {}) => {
    const channel = await getEmailChannel()
    Object.assign(channel, {
      emailAddress: null,
      mailUser: null,
      mailPass: null,
      imapHost: null,
      smtpHost: null,
      mailUidValidity: null,
      mailLastUid: 0,
      lastCheckedAt: null,
      lastError: null,
      connectedAt: null,
      connectedBy: null,
    })
    await channel.save()
    await auditChannel(user, 'channel.disconnected', channel, 'email', ip)
    return fullStatus()
  },
}

/**
 * Sends an agent's reply to the Messenger customer of a conversation (contact populated) and returns Meta's message id.
 * Throws a readable error when the Page is not connected or the 24-hour reply window has closed.
 * Used in: services/conversationService.js (sendMessage, for Messenger conversations).
 */
export const sendMessengerReply = async (conversation, text) => {
  const channel = await getMessengerChannel({ withSecrets: true })
  if (!channel.pageId || !channel.pageAccessToken) throw helper.httpError(StatusCodes.CONFLICT, 'channel.messenger_not_connected')
  const psid = conversation.contact?.messengerId
  if (!psid) throw helper.httpError(StatusCodes.UNPROCESSABLE_ENTITY, 'channel.messenger_no_recipient')
  try {
    const result = await messenger.sendText(psid, text, channel.pageAccessToken)
    return result.message_id
  } catch (err) {
    if (messenger.isOutsideWindow(err)) throw helper.httpError(StatusCodes.UNPROCESSABLE_ENTITY, 'channel.messenger_window_closed')
    console.error(`[messenger] Send failed: ${err.message}`)
    throw helper.httpError(StatusCodes.FAILED_DEPENDENCY, 'channel.messenger_send_failed')
  }
}

/**
 * Sends an agent's reply to the Instagram customer of a conversation (contact populated) and returns Meta's message id.
 * Throws a readable error when the account is not connected or the 24-hour reply window has closed.
 * Used in: this file (sendReply).
 */
export const sendInstagramReply = async (conversation, text) => {
  const channel = await getInstagramChannel({ withSecrets: true })
  if (!channel.instagramId || !channel.pageAccessToken) throw helper.httpError(StatusCodes.CONFLICT, 'channel.instagram_not_connected')
  const igsid = conversation.contact?.instagramId
  if (!igsid) throw helper.httpError(StatusCodes.UNPROCESSABLE_ENTITY, 'channel.instagram_no_recipient')
  try {
    const result = await instagram.sendText(igsid, text, channel.pageAccessToken)
    return result.message_id
  } catch (err) {
    if (instagram.isOutsideWindow(err)) throw helper.httpError(StatusCodes.UNPROCESSABLE_ENTITY, 'channel.instagram_window_closed')
    console.error(`[instagram] Send failed: ${err.message}`)
    throw helper.httpError(StatusCodes.FAILED_DEPENDENCY, 'channel.instagram_send_failed')
  }
}

/**
 * Sends an agent's reply to the WhatsApp customer of a conversation (contact populated) and returns WhatsApp's message id.
 * Throws a readable error when the number is not connected or the 24-hour reply window has closed (then only an approved
 * template message can reach the customer, which this inbox does not send yet).
 * Used in: this file (sendReply).
 */
export const sendWhatsappReply = async (conversation, text) => {
  const channel = await getWhatsappChannel({ withSecrets: true })
  if (!channel.phoneNumberId || !channel.pageAccessToken) throw helper.httpError(StatusCodes.CONFLICT, 'channel.whatsapp_not_connected')
  const to = conversation.contact?.whatsappId
  if (!to) throw helper.httpError(StatusCodes.UNPROCESSABLE_ENTITY, 'channel.whatsapp_no_recipient')
  try {
    return await whatsapp.sendText(channel.phoneNumberId, to, text, channel.pageAccessToken)
  } catch (err) {
    if (whatsapp.isOutsideWindow(err)) throw helper.httpError(StatusCodes.UNPROCESSABLE_ENTITY, 'channel.whatsapp_window_closed')
    console.error(`[whatsapp] Send failed: ${err.message}`)
    throw helper.httpError(StatusCodes.FAILED_DEPENDENCY, 'channel.whatsapp_send_failed')
  }
}

/**
 * Inboxes whose replies leave the dashboard through an outside service, with how each is sent and the locale key shown
 * when the service refuses a reply. Used in: this file (sendReply, DELIVERED_INBOXES, sendFailedKey).
 */
const REPLY_CHANNELS = {
  Messenger: { send: (...args) => sendMessengerReply(...args), failedKey: 'channel.messenger_send_failed' },
  Instagram: { send: (...args) => sendInstagramReply(...args), failedKey: 'channel.instagram_send_failed' },
  WhatsApp: { send: (...args) => sendWhatsappReply(...args), failedKey: 'channel.whatsapp_send_failed' },
  Email: { send: (...args) => sendEmailReply(...args), failedKey: 'channel.email_send_failed' },
}

/**
 * Names of the inboxes (constant.inbox) that have an outgoing integration. Replies there are saved as 'pending' and sent in
 * the background. Used in: services/conversationService.js (sendMessage, retryMessage) and services/autoResolveService.js.
 */
export const DELIVERED_INBOXES = Object.keys(REPLY_CHANNELS)

/**
 * Sends `text` to the customer of `conversation` (contact populated) through its inbox's channel and returns the channel's
 * message id. Throws a readable error (with an HTTP status) when the channel is not connected or refuses the reply.
 * `message` (the saved reply) carries the email options of a Reply All / Forward; the other channels ignore it.
 * Used in: services/conversationService.js (deliverReply) and services/autoResolveService.js (deliverClosingMessage).
 */
export const sendReply = (conversation, text, message) => REPLY_CHANNELS[conversation.inbox].send(conversation, text, message)

/**
 * Locale key of the generic "the channel did not accept the reply" message for an inbox.
 * Used in: services/conversationService.js (deliverReply).
 */
export const sendFailedKey = (inbox) => REPLY_CHANNELS[inbox]?.failedKey

/**
 * Sends an agent's reply to the customer of an Email conversation (contact populated) from the support mailbox, as
 * "Re: <subject>", threaded under the customer's latest mail (In-Reply-To / References). Returns the Message-ID of the sent
 * mail, which is saved on the message so the customer's answer lands in the same conversation.
 * Throws a readable error when the mailbox is not connected, the contact has no email address or the server refuses the mail.
 * Used in: services/conversationService.js (sendMessage, retryMessage), services/autoResolveService.js (closing message).
 */
export const sendEmailReply = async (conversation, text, message) => {
  const channel = await getEmailChannel({ withSecrets: true })
  const config = emailConfigOf(channel)
  if (!config) throw helper.httpError(StatusCodes.CONFLICT, 'channel.email_not_connected')
  const forwarded = message?.forwardOf ? await Message.findOne({ _id: message.forwardOf, conversation: conversation._id, sender: 'contact' }) : null
  // The agent's chosen recipients (Reply All / Forward / CC / BCC); a plain reply goes to the customer.
  const chosen = message?.mail
  const own = config.address.toLowerCase()
  const unique = (list) => [...new Set((list ?? []).map((entry) => String(entry.address ?? entry).toLowerCase()).filter((address) => address && address !== own))]
  const to = forwarded ? unique(chosen?.to) : unique(chosen?.to?.length ? chosen.to : [conversation.contact?.email])
  if (!to.length) throw helper.httpError(StatusCodes.UNPROCESSABLE_ENTITY, 'channel.email_no_recipient')
  const cc = unique(chosen?.cc).filter((address) => !to.includes(address))
  const bcc = unique(chosen?.bcc).filter((address) => !to.includes(address) && !cc.includes(address))

  const lastFromCustomer = await Message.findOne({ conversation: conversation._id, sender: 'contact', externalId: { $type: 'string' } })
    .sort({ createdAt: -1, _id: -1 })
    .select('externalId')
  const subject = (forwarded?.mail?.subject || conversation.subject || 'Your conversation').replace(/^(re|fwd?):s*/i, '')
  let body = text
  let attachments
  if (forwarded) {
    const from = forwarded.mail?.from
    body += `

---------- Forwarded message ----------
From: ${from?.name ? `${from.name} <${from.address}>` : (from?.address ?? '')}
Subject: ${forwarded.mail?.subject ?? subject}

${forwarded.text}`
    const wanted = (forwarded.attachments ?? []).filter((file) => !file.skipped && !file.inline).map((file) => file._id)
    if (wanted.length) {
      const files = await EmailAttachment.find({ _id: { $in: wanted } }).select('+data')
      attachments = files.map((file) => ({ filename: file.filename, content: file.data, contentType: file.contentType }))
    }
  }
  try {
    return await mailbox.send(config, {
      to,
      ...(cc.length && { cc }),
      ...(bcc.length && { bcc }),
      subject: `${forwarded ? 'Fwd' : 'Re'}: ${subject}`,
      text: body,
      ...(attachments && { attachments }),
      messageId: `<${crypto.randomUUID()}@${config.address.split('@')[1]}>`,
      ...(!forwarded && lastFromCustomer && { inReplyTo: lastFromCustomer.externalId, references: [lastFromCustomer.externalId] }),
    })
  } catch (err) {
    console.error(`[email] Send failed: ${err.message}`)
    throw helper.httpError(StatusCodes.FAILED_DEPENDENCY, 'channel.email_send_failed')
  }
}
