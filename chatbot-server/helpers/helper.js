// Shared utility functions: HTTP errors, JWT, password-reset codes, slugs, escaping and sending email.
// Imported by services/* (authService, profileService, conversationService, contactService, helpCenterService).
import crypto from 'crypto'
import ejs from 'ejs'
import jwt from 'jsonwebtoken'
import nodemailer from 'nodemailer'
import path from 'path'
import { fileURLToPath } from 'url'
import { env } from '../config/env.js'
import { sendViaApi, verifyApiKey } from './mailApi.js'

// Folder with EJS email templates (view/template/email.ejs).
const viewsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'view', 'template')

const helper = {
  /**
   * Creates an Error with an HTTP `status`; `message` is an i18n key translated by middleware/errorHandler.js.
   * `params` fills the {{placeholders}} of that translation (e.g. the reason Meta gave).
   * Used in: services/authService.js, services/profileService.js, services/conversationService.js,
   * services/contactService.js, services/helpCenterService.js, services/whatsappTemplateService.js.
   */
  httpError(status, message, params) {
    const error = new Error(message)
    error.status = status
    if (params) error.params = params
    // An error we chose to raise, with a message meant for the person (even for a 5xx): middleware/errorHandler.js shows it.
    error.expose = true
    return error
  },

  /**
   * Signs a JWT containing the user id (expires after JWT_EXPIRES_IN).
   * Used in: services/authService.js (createSession, after login).
   */
  generateAuthToken(user) {
    return jwt.sign({ id: user.id }, env.jwtSecret, { expiresIn: env.jwtExpiresIn })
  },

  /**
   * Signs the website visitor's chat token: it only grants access to one conversation and has no user id,
   * so it can never pass as an agent login.
   * Used in: services/widgetService.js (startChat).
   */
  generateVisitorToken(conversationId) {
    return jwt.sign({ kind: 'visitor', conversationId: String(conversationId) }, env.jwtSecret, {
      expiresIn: env.visitorTokenExpiresIn,
    })
  },

  /**
   * Verifies a visitor chat token and returns its conversation id; throws if it is invalid, expired or not a visitor token.
   * Used in: middleware/verifyVisitor.js and socket/index.js (visitor socket login).
   */
  readVisitorToken(token) {
    const payload = jwt.verify(token, env.jwtSecret)
    if (payload.kind !== 'visitor' || !payload.conversationId) throw new Error('Not a visitor token')
    return payload.conversationId
  },

  /**
   * Creates a random numeric verification code, e.g. "048213" for length 6.
   * Used in: services/authService.js (forgotPassword).
   */
  generateResetCode(length) {
    return String(crypto.randomInt(0, 10 ** length)).padStart(length, '0')
  },

  /**
   * HMAC-SHA256 of the code keyed with JWT_SECRET and bound to the user id, so a leaked database
   * hash cannot be brute-forced offline or reused for another account.
   * Used in: this file (isResetCodeMatch) and services/authService.js (forgotPassword).
   */
  hashResetCode(userId, code) {
    return crypto.createHmac('sha256', env.jwtSecret).update(`${userId}:${code}`).digest('hex')
  },

  /**
   * Constant-time check of a typed code against the stored hash.
   * Used in: services/authService.js (checkResetCode).
   */
  isResetCodeMatch(userId, code, storedHash) {
    const actual = Buffer.from(helper.hashResetCode(userId, code), 'hex')
    const expected = Buffer.from(storedHash, 'hex')
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected)
  },

  /**
   * Converts text to a URL slug, e.g. "Hello World!" -> "hello-world".
   * Used in: services/helpCenterService.js (uniqueSlug, for article URLs).
   */
  slugify(value) {
    return value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
  },

  /**
   * Escapes HTML special characters so user text is safe inside email HTML.
   * Used in: services/authService.js (forgotPassword email body).
   */
  escapeHtml(value) {
    const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
    return String(value).replace(/[&<>"']/g, (char) => entities[char])
  },

  /**
   * Returns true when SMTP settings (EMAIL_HOST, EMAIL_USER, EMAIL_PASS) or the Brevo API key (BREVO_API_KEY) are present.
   * Used in: this file (verifyEmailTransport) and services/authService.js (forgotPassword: send email, otherwise log the code).
   */
  isEmailConfigured() {
    return env.email.configured
  },

  /**
   * Builds the nodemailer SMTP transport from EMAIL_* variables (port 465 = SSL, otherwise STARTTLS). Timeouts keep
   * an unreachable mail server from holding invite / password-reset requests open (nodemailer waits minutes by default).
   * Used in: this file (verifyEmailTransport, sendEmail).
   */
  createMailTransport() {
    const { host, port, user, pass } = env.email
    return nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
      connectionTimeout: 10 * 1000,
      greetingTimeout: 10 * 1000,
      socketTimeout: 20 * 1000,
    })
  },

  /**
   * Logs on startup whether emails can be sent, so a wrong SMTP login is spotted before anyone resets a password.
   * Used in: app.js (after the server starts listening).
   */
  async verifyEmailTransport() {
    if (!helper.isEmailConfigured()) {
      console.warn('Email is not configured (EMAIL_HOST/EMAIL_USER/EMAIL_PASS in .env). Outside production the password reset and invite codes are printed here instead of emailed; in production those requests fail until email is set up.')
      return
    }
    try {
      if (env.email.apiKey) await verifyApiKey()
      else await helper.createMailTransport().verify()
      console.log(`Email ready (${env.email.apiKey ? 'Brevo API' : 'SMTP'}): sending as ${env.email.from}`)
    } catch (err) {
      console.error(`Email check failed (${err.message}). Check ${env.email.apiKey ? 'BREVO_API_KEY' : 'EMAIL_*'} in the environment.`)
    }
  },

  /**
   * Renders view/template/email.ejs with the heading/content and sends it via SMTP (nodemailer). `footer` (trusted HTML)
   * replaces the default footer line and `headers` adds mail headers (campaigns use both for the unsubscribe link).
   * Used in: services/authService.js (forgotPassword), services/teamService.js (invite) and services/campaignService.js.
   */
  async sendEmail({ to, subject, heading, content, footer, headers }) {
    const html = await ejs.renderFile(path.join(viewsDir, 'email.ejs'), { heading, content, footer: footer ?? null })
    const replyTo = env.email.replyTo || undefined
    // HTTPS API when BREVO_API_KEY is set (works where SMTP ports are blocked), else SMTP.
    if (env.email.apiKey) {
      await sendViaApi({ from: env.email.from, to, subject, html, headers, replyTo })
      return
    }
    await helper.createMailTransport().sendMail({ from: env.email.from, to, subject, html, ...(replyTo && { replyTo }), ...(headers && { headers }) })
  },

  /**
   * Renders a page from view/template (HTML for people who followed a link in an email, not a JSON reply).
   * Used in: controllers/contactController.js (unsubscribe pages).
   */
  renderTemplate: (name, data) => ejs.renderFile(path.join(viewsDir, name), data),

  /**
   * Link a campaign email carries to unsubscribe one contact: a signed token that never expires (an old email must
   * keep working) and can do nothing but unsubscribe that contact. Built on PUBLIC_SERVER_URL, else this server's address.
   * Used in: services/campaignService.js (deliver).
   */
  unsubscribeUrl(contactId) {
    const token = jwt.sign({ kind: 'unsubscribe', contactId: String(contactId) }, env.jwtSecret)
    const base = env.publicServerUrl || `http://localhost:${env.port}`
    return `${base}/v1/contacts/unsubscribe?token=${token}`
  },

  /**
   * 1x1 picture a campaign email carries to count opens: a signed token that holds one delivery id and can do nothing else.
   * Used in: services/campaignService.js (deliverAdSet).
   */
  trackOpenUrl(deliveryId) {
    const token = jwt.sign({ kind: 'track-open', d: String(deliveryId) }, env.jwtSecret)
    const base = env.publicServerUrl || `http://localhost:${env.port}`
    return `${base}/v1/track/open/${token}.gif`
  },

  /**
   * Link that counts a click and then sends the reader to `url`. The destination is inside the signed token, so the link can only
   * lead where the campaign author put it (never an open redirect).
   * Used in: services/campaignService.js (deliverAdSet).
   */
  trackClickUrl(deliveryId, url) {
    const token = jwt.sign({ kind: 'track-click', d: String(deliveryId), u: url }, env.jwtSecret)
    const base = env.publicServerUrl || `http://localhost:${env.port}`
    return `${base}/v1/track/click/${token}`
  },

  /**
   * Payload of a tracking token of the given kind ('track-open' | 'track-click'); throws when it is not one.
   * Used in: services/campaignReportService.js (recordOpen, recordClick).
   */
  readTrackToken(token, kind) {
    const payload = jwt.verify(token, env.jwtSecret)
    if (payload.kind !== kind || !payload.d) throw new Error('Not a tracking token')
    return payload
  },

  /**
   * Contact id inside an unsubscribe token; throws when the token is not a valid unsubscribe token.
   * Used in: services/contactService.js (unsubscribe).
   */
  readUnsubscribeToken(token) {
    const payload = jwt.verify(token, env.jwtSecret)
    if (payload.kind !== 'unsubscribe' || !payload.contactId) throw new Error('Not an unsubscribe token')
    return payload.contactId
  },
}

export default helper
