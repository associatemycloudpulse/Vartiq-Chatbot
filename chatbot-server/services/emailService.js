// Email inbox, incoming side: every minute (EMAIL_POLL_SECONDS) read the support mailbox over IMAP and turn each new mail
// into a message in Conversations, the way services/messengerService.js does for Messenger. A mail that answers an earlier
// one (In-Reply-To / References) joins that conversation, any other mail opens a new one, assigned like a Messenger chat.
// Sending the replies is channelService.sendEmailReply. The server runs as ONE process (README, "One process"), so one
// timer here is the only reader of the mailbox.
// Imported by app.js (startEmailPoller) and tests/emailChannel.test.js.
import constant from '../helpers/constant.js'
import { env } from '../config/env.js'
import mongoose from 'mongoose'
import { attachmentIdsIn, cleanEmailHtml, HTML_VERSION } from '../helpers/emailHtml.js'
import { mailbox } from '../helpers/mailbox.js'
import Contact from '../models/contact.model.js'
import Conversation from '../models/conversation.model.js'
import EmailAttachment from '../models/emailAttachment.model.js'
import Message from '../models/message.model.js'
import { autoAssign } from './assignmentService.js'
import { emailConfigOf, getEmailChannel } from './channelService.js'
import { broadcastToAgents } from './conversationService.js'
import { saveMessage } from './messageService.js'

export const EMAIL_INBOX = 'Email'

// Longest mail text kept in a message. Used in: this file (splitText).
const MAX_TEXT = 5000
// Largest file kept per attachment, and per mail in total; a bigger file is listed by name and size only.
// Used in: this file (keepAttachments).
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
const MAX_MAIL_ATTACHMENT_BYTES = 12 * 1024 * 1024
// Most attachments listed per mail. Used in: this file (keepAttachments).
const MAX_ATTACHMENTS = 30
// Picture types the inbox can show inside a mail body (the image types services/attachmentService.js serves for display).
// Used in: this file (receiveEmail).
const BODY_PICTURE = /^image\/(png|jpeg|gif|webp|avif|bmp)$/

/**
 * The text a customer wrote, without the quoted earlier mails below it ("On Tue, X wrote:", "> ..." lines, "-----Original
 * Message-----"). Falls back to the whole text when nothing else is left.
 * Used in: this file (receiveEmail).
 */
export const cleanText = (text) => splitText(text).own

/**
 * Splits a mail's text into what the customer wrote (`own`, same rule as cleanText) and the quoted earlier mails below it
 * (`quoted`, '' when there are none).
 * Used in: this file (cleanText, receiveEmail).
 */
export const splitText = (text) => {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n')
  const cut = lines.findIndex((line, index) => /^on .{5,200} wrote:\s*$/i.test(line.trim()) || /^-{2,}\s*original message\s*-{2,}$/i.test(line.trim()) || (line.startsWith('>') && lines.slice(index).every((rest) => rest.startsWith('>') || !rest.trim())))
  const own = (cut === -1 ? lines : lines.slice(0, cut)).join('\n').trim()
  const quoted = cut === -1 || !own ? '' : lines.slice(cut).join('\n').trim()
  return { own: (own || String(text ?? '').trim()).slice(0, MAX_TEXT), quoted: quoted.slice(0, MAX_TEXT) }
}

/**
 * Decides which attached files of a mail are kept. Returns { listed, stored }: `listed` goes on the message (each with a
 * fresh _id), `stored` are the EmailAttachment documents of the files whose bytes are kept. A file that is too big, any file
 * of a mail that was cut off while downloading, or one past MAX_ATTACHMENTS is listed with skipped: true and no bytes.
 * Used in: this file (receiveEmail).
 */
const keepAttachments = (mail, conversationId) => {
  const listed = []
  const stored = []
  // Content-ID -> attachment id, so the mail's own pictures (cid:) can be found by the cleaned HTML.
  const cids = new Map()
  let total = 0
  for (const file of (mail.attachments ?? []).slice(0, MAX_ATTACHMENTS)) {
    const size = file.size ?? file.content?.length ?? 0
    const keep = !mail.truncated && Buffer.isBuffer(file.content) && size <= MAX_ATTACHMENT_BYTES && total + size <= MAX_MAIL_ATTACHMENT_BYTES
    const _id = new mongoose.Types.ObjectId()
    // Names and types come from the sender: kept short and plain.
    const filename = String(file.filename ?? 'attachment').replace(/[\u0000-\u001f\\/]/g, '_').slice(0, 200) || 'attachment'
    const contentType = /^[\w.+-]+\/[\w.+-]+$/.test(file.contentType ?? '') ? file.contentType.toLowerCase() : 'application/octet-stream'
    // `inline` is decided in receiveEmail, once the cleaned HTML shows which files the body really displays.
    listed.push({ _id, filename, contentType, size, inline: false, skipped: !keep })
    if (keep) {
      total += size
      stored.push({ _id, conversation: conversationId, filename, contentType, size, data: file.content })
      if (file.cid) cids.set(file.cid, String(_id))
    }
  }
  return { listed, stored, cids }
}

/**
 * The contact with this email address, created from the mail's sender the first time. Their name is never changed here.
 * Used in: this file (receiveEmail).
 */
const findOrCreateContact = async ({ name, address }) => {
  const existing = await Contact.findOneAndUpdate({ email: address }, { lastActivity: new Date() }, { new: true })
  if (existing) return existing
  try {
    return await Contact.create({ name: name || address.split('@')[0], email: address })
  } catch (err) {
    // Two mails from a new sender were handled at once and the other one created the contact first.
    if (err.code !== 11000) throw err
    return Contact.findOne({ email: address })
  }
}

/**
 * Saves one incoming mail and alerts the agents. Returns true when it was saved, false when it was skipped: sent by the
 * mailbox itself, an automatic reply, no sender or text, or a mail that is already saved (read twice).
 * Used in: this file (pollEmail) and tests/emailChannel.test.js.
 */
export const receiveEmail = async (mail, ownAddress) => {
  const sender = mail.from.address.trim().toLowerCase()
  if (!sender || mail.automatic || sender === ownAddress.toLowerCase()) return false
  const { own, quoted } = splitText(mail.text)
  // A mail with only a picture or a file has no text; it is still shown (with its subject as the line in the list).
  const text = own || (mail.attachments?.length || mail.html ? String(mail.subject ?? '').slice(0, 300) || '(no text)' : '')
  if (!text) return false
  if (mail.messageId && (await Message.exists({ externalId: mail.messageId }))) return false

  const contact = await findOrCreateContact({ name: mail.from.name, address: sender })

  // A reply to a mail we know belongs to that conversation.
  const known = [mail.inReplyTo, ...mail.references].filter(Boolean)
  const parent = known.length ? await Message.findOne({ externalId: { $in: known } }).select('conversation') : null
  let conversation = parent ? await Conversation.findOne({ _id: parent.conversation, inbox: EMAIL_INBOX }) : null
  const isNew = !conversation
  if (isNew) conversation = new Conversation({ contact: contact._id, inbox: EMAIL_INBOX, subject: mail.subject.slice(0, 300) })

  const { listed, stored, cids } = keepAttachments(mail, conversation._id)
  const { html, quotedHtml } = cleanEmailHtml(mail.html, cids)
  // A file is part of the body only when the cleaned mail really shows it as a picture the inbox can display. Anything else
  // the sender marked "inline" (a PDF from Apple Mail, a picture of a text-only mail) is listed as a normal attachment, so
  // no file is ever hidden.
  const shown = attachmentIdsIn(`${html}${quotedHtml}`)
  for (const file of listed) file.inline = shown.has(String(file._id)) && BODY_PICTURE.test(file.contentType)
  const header = {
    from: mail.from,
    to: mail.to ?? [],
    cc: mail.cc ?? [],
    bcc: mail.bcc ?? [],
    subject: String(mail.subject ?? '').slice(0, 300),
    // The support mailbox that received it, so Reply All can leave it out of the recipients.
    mailbox: ownAddress.toLowerCase(),
  }

  const sentAt = mail.date &&!Number.isNaN(mail.date.getTime()) && mail.date <= new Date() ? mail.date : new Date()
  let message
  try {
    const data = {
      sender: constant.messageSender.contact,
      text,
      ...(mail.messageId && { externalId: mail.messageId }),
      mail: header,
      ...(html && { html, htmlVersion: HTML_VERSION }),
      ...(quotedHtml && { quotedHtml }),
      ...(quoted && { quotedText: quoted }),
      ...(listed.length && { attachments: listed }),
      createdAt: sentAt,
    }
    message = await saveMessage(conversation, data, () => {
      // A new mail ends a snooze and reopens a resolved conversation.
      if ([constant.conversationStatus.resolved, constant.conversationStatus.snoozed].includes(conversation.status)) {
        conversation.setStatus(constant.conversationStatus.open)
      }
      conversation.unread += 1
      conversation.lastMessageAt = new Date()
    })
  } catch (err) {
    // The same mail was saved a moment ago (the transaction saved nothing).
    if (err.code === 11000) return false
    throw err
  }
  // The files' bytes are saved after the message (a duplicate mail above saved nothing, so there is nothing to clean up). A
  // failure leaves the file listed but not downloadable (404), and must not lose the mail.
  if (stored.length) await EmailAttachment.insertMany(stored).catch((err) => console.error(`[email] Could not save the attachments of ${mail.messageId}: ${err.message}`))
  // A new conversation is given to the agent who should have it; a failure here must not lose the mail (it waits in the queue).
  if (isNew) await autoAssign(conversation).catch((err) => console.error(`[assign] ${err.message}`))
  await conversation.populate('contact')
  await broadcastToAgents(conversation, true, conversation, message)
  return true
}

// True while a check is running, so a slow mailbox is never read twice at once. Used in: this file (pollEmail).
let running = false

/**
 * One check of the mailbox: imports the mail that arrived since the last check and records the result for Settings
 * (when it ran, and the error if it failed; the next check tries again). Does nothing while the Email inbox is not connected.
 * Returns how many mails became messages.
 * Used in: this file (startEmailPoller) and tests/emailChannel.test.js.
 */
export const pollEmail = async () => {
  if (running) return 0
  running = true
  try {
    const channel = await getEmailChannel({ withSecrets: true })
    const config = emailConfigOf(channel)
    if (!config) return 0

    let saved = 0
    try {
      const result = await mailbox.fetchNew(config, { uidValidity: channel.mailUidValidity, lastUid: channel.mailLastUid })
      for (const mail of result.mails) {
        try {
          if (await receiveEmail(mail, config.address)) saved += 1
        } catch (err) {
          // One bad mail must not block the ones behind it; it is skipped and the reason is logged.
          console.error(`[email] Could not save the mail with UID ${mail.uid}: ${err.message}`)
        }
      }
      Object.assign(channel, { mailUidValidity: result.uidValidity, mailLastUid: result.lastUid, lastCheckedAt: new Date(), lastError: null })
    } catch (err) {
      console.error(`[email] Could not read the mailbox: ${err.message}`)
      Object.assign(channel, { lastCheckedAt: new Date(), lastError: 'Could not read the mailbox. Check the settings and password.' })
    }
    await channel.save()
    return saved
  } finally {
    running = false
  }
}

// The repeating check. Used in: this file (startEmailPoller, stopEmailPoller).
let timer = null

/**
 * Starts checking the mailbox every EMAIL_POLL_SECONDS (once; a second call does nothing). The timer does not keep the
 * process alive on shutdown.
 * Used in: app.js (startup).
 */
export const startEmailPoller = () => {
  if (timer) return
  timer = setInterval(() => {
    pollEmail().catch((err) => console.error(`[email] Check failed: ${err.message}`))
  }, env.emailPollSeconds * 1000)
  timer.unref()
}

/**
 * Stops the repeating check. Used in: app.js (shutdown) and tests.
 */
export const stopEmailPoller = () => {
  clearInterval(timer)
  timer = null
}
