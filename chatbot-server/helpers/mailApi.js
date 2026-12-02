// Sends email through Brevo's HTTPS API (https://developers.brevo.com/reference/sendtransacemail) instead of SMTP.
// Why: hosts such as Render's free plan block outbound SMTP ports (25, 465, 587), so nodemailer cannot connect; an HTTPS call
// on port 443 always works. Used when BREVO_API_KEY is set (config/env.js, env.email.apiKey); otherwise SMTP is used as before.
// Imported by helpers/helper.js (sendEmail, verifyEmailTransport) and helpers/mailbox.js (reply fallback when SMTP is blocked).
import { env } from '../config/env.js'

const ENDPOINT = 'https://api.brevo.com/v3'
// A slow provider must not hold a request or a queue job open.
const TIMEOUT_MS = 15 * 1000

/**
 * Splits "Vartiq <you@example.com>" (or a bare address) into { name, email }.
 * Used in: this file (sendViaApi).
 */
export const parseAddress = (value) => {
  const text = String(value ?? '').trim()
  const match = text.match(/^(.*)<([^<>]+)>\s*$/)
  if (!match) return { email: text }
  const name = match[1].trim().replace(/^"|"$/g, '')
  return { ...(name && { name }), email: match[2].trim() }
}

/**
 * One call to the Brevo API. Throws an Error whose message never contains the API key.
 * Used in: this file (sendViaApi, verifyApiKey).
 */
const request = async (path, { method = 'GET', body } = {}) => {
  const response = await fetch(`${ENDPOINT}${path}`, {
    method,
    headers: { accept: 'application/json', 'api-key': env.email.apiKey, ...(body && { 'content-type': 'application/json' }) },
    ...(body && { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(`Brevo API ${response.status}: ${data.message ?? response.statusText}`)
  return data
}

/**
 * Checks the API key (GET /account). Used in: helpers/helper.js (verifyEmailTransport, on server start).
 */
export const verifyApiKey = async () => request('/account')

/**
 * Sends one mail. Fields: from ("Name <addr>"), to / cc / bcc (string or list of addresses), subject, html and / or text,
 * replyTo, headers (object) and attachments ([{ filename, content: Buffer }]). Returns the Message-ID Brevo stamped on it
 * (replies from the customer point at it), or '' when Brevo did not return one.
 * Used in: helpers/helper.js (sendEmail) and helpers/mailbox.js (send, when SMTP is blocked).
 */
export const sendViaApi = async ({ from, to, cc, bcc, subject, html, text, replyTo, headers, attachments }) => {
  const people = (list) => [list ?? []].flat().filter(Boolean).map((entry) => parseAddress(entry))
  const body = {
    sender: parseAddress(from),
    to: people(to),
    ...(people(cc).length && { cc: people(cc) }),
    ...(people(bcc).length && { bcc: people(bcc) }),
    subject,
    ...(html && { htmlContent: html }),
    ...(text && !html && { textContent: text }),
    ...(replyTo && { replyTo: parseAddress(replyTo) }),
    ...(headers && Object.keys(headers).length && { headers }),
    ...(attachments?.length && { attachment: attachments.map((file) => ({ name: file.filename, content: Buffer.from(file.content).toString('base64') })) }),
  }
  const data = await request('/smtp/email', { method: 'POST', body })
  return data.messageId ?? ''
}
