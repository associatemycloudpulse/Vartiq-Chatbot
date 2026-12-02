// Talks to a real mailbox for the Email inbox: IMAP to read new mail, SMTP to send replies. It is kept apart from the
// services and exported as one plain object so tests can replace its functions with fakes (no mail server needed).
// Imported by services/channelService.js and services/emailService.js.
import dns from 'dns/promises'
import net from 'net'
import { StatusCodes } from 'http-status-codes'
import { ImapFlow } from 'imapflow'
import { simpleParser } from 'mailparser'
import nodemailer from 'nodemailer'
import { env } from '../config/env.js'
import helper from './helper.js'
import { sendViaApi } from './mailApi.js'

// nodemailer error codes that mean "could not reach the SMTP server" (blocked port, no route, timeout), not a refused mail.
// Used in: this file (send).
const SMTP_BLOCKED = new Set(['ETIMEDOUT', 'ECONNECTION', 'ESOCKET', 'ECONNREFUSED', 'EDNS'])

// Most mails read per check, and the most of one mail that is downloaded (a bigger mail is cut off and its attachments are
// not kept, see `truncated`; the text parts are at the start). A batch is held in memory, so the two numbers together stay
// near 240 MB at worst. Used in: this file (fetchNew).
const BATCH = 20
const MAX_SOURCE_BYTES = 12 * 1024 * 1024

/**
 * True for an address a mailbox server should not have: this machine, the local network, link-local, carrier NAT.
 * Used in: this file (checkHost) and tests/emailChannel.test.js.
 */
export const isPrivateAddress = (address) => {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)
  const ip = mapped ? mapped[1] : address
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number)
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)
  }
  const lower = ip.toLowerCase()
  return lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd') || /^fe[89ab]/.test(lower)
}

/**
 * Refuses a mail host that is (or resolves to) a private address, so an admin cannot use "Connect email" to make the server
 * talk to machines inside its own network. Skipped when ALLOW_PRIVATE_MAIL_HOSTS=true (a mail server on your own network).
 * Throws 400 'channel.email_host_not_allowed'. A name is checked once, here; it is not a defence against DNS rebinding.
 * Used in: services/channelService.js (connectEmail), through the `mailbox` object.
 */
const checkHost = async (host) => {
  if (env.allowPrivateMailHosts) return
  const addresses = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map((entry) => entry.address)
  if (addresses.some(isPrivateAddress) || host.toLowerCase() === 'localhost') {
    throw helper.httpError(StatusCodes.BAD_REQUEST, 'channel.email_host_not_allowed')
  }
}

/**
 * Opens an IMAP session. The 'error' listener is required: without it a dropped connection would be an unhandled event
 * that stops the whole server; the error also reaches the awaited call that was running.
 * Used in: this file (verify, fetchNew).
 */
const openImap = async (config) => {
  const client = new ImapFlow({
    host: config.imapHost,
    port: config.imapPort,
    secure: config.imapSecure,
    auth: { user: config.user, pass: config.password },
    logger: false,
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 60000,
  })
  client.on('error', () => {})
  await client.connect()
  return client
}

/**
 * The SMTP transport for a mailbox config. Used in: this file (verify, send).
 */
const smtpTransport = (config) =>
  nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpSecure,
    auth: { user: config.user, pass: config.password },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000,
  })

/**
 * True for mail a person did not write (auto-replies, bulk mail, mailing lists), which must not open a conversation.
 * Used in: this file (toMail).
 */
const isAutomatic = (headers) => {
  const submitted = String(headers.get('auto-submitted') ?? '').toLowerCase()
  const precedence = String(headers.get('precedence') ?? '').toLowerCase()
  return (submitted !== '' && submitted !== 'no') || ['bulk', 'junk', 'list'].includes(precedence) || headers.has('x-autoreply')
}

/**
 * The addresses of a header (To / Cc / Bcc) as [{ name, address }]; mailparser gives one object, or a list when the header
 * appears twice. Used in: this file (toMail).
 */
const addressesOf = (header) =>
  [header ?? []]
    .flat()
    .flatMap((part) => part.value ?? [])
    .filter((entry) => entry.address)
    .map((entry) => ({ name: entry.name ?? '', address: entry.address.toLowerCase() }))

/**
 * Shapes a parsed mail for the inbox: ids with their angle brackets (the form used in In-Reply-To), sender, recipients,
 * subject, plain text, the HTML part (raw, cleaned later by helpers/emailHtml.js) and the attached files with their bytes.
 * `truncated` is true when the download hit MAX_SOURCE_BYTES, so an attachment may be cut and must not be kept.
 * Used in: this file (fetchNew).
 */
const toMail = (uid, parsed, truncated = false) => {
  const from = parsed.from?.value?.[0] ?? {}
  return {
    uid,
    messageId: parsed.messageId ?? null,
    inReplyTo: parsed.inReplyTo ?? null,
    references: [parsed.references ?? []].flat(),
    from: { name: from.name ?? '', address: (from.address ?? '').toLowerCase() },
    subject: parsed.subject ?? '',
    text: parsed.text ?? '',
    html: typeof parsed.html === 'string' ? parsed.html : '',
    to: addressesOf(parsed.to),
    cc: addressesOf(parsed.cc),
    bcc: addressesOf(parsed.bcc),
    truncated,
    attachments: (parsed.attachments ?? []).map((file) => ({
      filename: file.filename ?? 'attachment',
      contentType: file.contentType ?? 'application/octet-stream',
      size: file.size ?? file.content?.length ?? 0,
      cid: file.cid ? String(file.cid).replace(/^<|>$/g, '') : null,
      inline: Boolean(file.related) || file.contentDisposition === 'inline',
      content: file.content,
    })),
    date: parsed.date ?? null,
    automatic: isAutomatic(parsed.headers),
  }
}

/**
 * The mailbox functions. Tests replace them with fakes.
 */
export const mailbox = {
  checkHost,

  /**
   * Signs in over IMAP and SMTP to prove the settings work, and reads where the inbox is now (uidValidity, lastUid), so
   * only mail that arrives after connecting is imported. Throws an Error with `stage` 'imap' or 'smtp' when one fails.
   * Used in: services/channelService.js (connectEmail).
   */
  async verify(config) {
    let state
    try {
      const client = await openImap(config)
      try {
        const lock = await client.getMailboxLock('INBOX')
        try {
          state = { uidValidity: String(client.mailbox.uidValidity), lastUid: Number(client.mailbox.uidNext) - 1 }
        } finally {
          lock.release()
        }
      } finally {
        await client.logout().catch(() => {})
      }
    } catch (err) {
      throw Object.assign(err, { stage: 'imap' })
    }
    try {
      await smtpTransport(config).verify()
    } catch (err) {
      throw Object.assign(err, { stage: 'smtp' })
    }
    return state
  },

  /**
   * Reads the mail that arrived after UID lastUid (at most BATCH, oldest first) without changing the mailbox (nothing is
   * marked read or moved). When the mailbox was rebuilt (uidValidity changed) the old numbers mean nothing, so it restarts
   * from now with no mail. Returns { uidValidity, lastUid, mails } where lastUid is the last one read.
   * Used in: services/emailService.js (pollEmail).
   */
  async fetchNew(config, { uidValidity, lastUid }) {
    const client = await openImap(config)
    try {
      const lock = await client.getMailboxLock('INBOX')
      try {
        const currentValidity = String(client.mailbox.uidValidity)
        const newest = Number(client.mailbox.uidNext) - 1
        if (currentValidity !== uidValidity) return { uidValidity: currentValidity, lastUid: newest, mails: [] }
        if (newest <= lastUid) return { uidValidity, lastUid, mails: [] }

        const mails = []
        let reached = lastUid
        // "N:*" always includes the newest mail even when it is older than N, so older UIDs are skipped here.
        for await (const message of client.fetch(`${lastUid + 1}:*`, { uid: true, source: { maxLength: MAX_SOURCE_BYTES } }, { uid: true })) {
          if (message.uid <= lastUid) continue
          if (mails.length >= BATCH) break
          reached = message.uid
          try {
            mails.push(toMail(message.uid, await simpleParser(message.source), message.source.length >= MAX_SOURCE_BYTES))
          } catch (err) {
            console.warn(`[email] Could not read the mail with UID ${message.uid}: ${err.message}`)
          }
        }
        return { uidValidity, lastUid: reached, mails }
      } finally {
        lock.release()
      }
    } finally {
      await client.logout().catch(() => {})
    }
  },

  /**
   * Sends one mail over SMTP and returns its Message-ID. The mail is { to, subject, text, messageId, inReplyTo, references }.
   * Used in: services/channelService.js (sendEmailReply).
   */
  async send(config, mail) {
    const transport = smtpTransport(config)
    try {
      const info = await transport.sendMail({ from: config.address, ...mail })
      return info.messageId
    } catch (err) {
      // The host blocks SMTP (Render's free plan): send the same mail through the HTTPS API when one is set up. The sender address must
      // be verified in Brevo; the customer's answer still goes to the mailbox (the From address) and threads by Message-ID.
      if (!env.email.apiKey || !SMTP_BLOCKED.has(err.code)) throw err
      const threading = { ...(mail.inReplyTo && { 'In-Reply-To': mail.inReplyTo }), ...(mail.references?.length && { References: [mail.references].flat().join(' ') }) }
      const id = await sendViaApi({
        from: config.address,
        to: mail.to,
        cc: mail.cc,
        bcc: mail.bcc,
        subject: mail.subject,
        text: mail.text,
        headers: threading,
        attachments: mail.attachments,
      })
      return id || mail.messageId
    } finally {
      transport.close()
    }
  },
}
