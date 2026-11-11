// Thin client for the Meta Graph API (Facebook Messenger): page lookup, webhook subscription, user profile,
// sending text replies and checking webhook signatures.
// Imported by services/channelService.js and services/messengerService.js.
import crypto from 'crypto'
import { env } from '../config/env.js'

// Error code/subcode Meta returns when a reply is sent more than 24 hours after the customer's last message.
const OUTSIDE_WINDOW = { code: 10, subcode: 2018278 }
// A Graph API call that takes longer than this is abandoned (throws), so a slow Meta never holds a request open.
// Used in: this file (graph).
const GRAPH_TIMEOUT_MS = 10 * 1000

/**
 * Calls the Graph API and returns the JSON body; throws an Error carrying Meta's `code` / `subcode` on failure
 * (or a TimeoutError after GRAPH_TIMEOUT_MS).
 * Used in: this file (getPage, subscribePage, getProfile, sendText) and helpers/instagram.js, helpers/whatsapp.js.
 */
export async function graph(path, { token, method = 'GET', body, params = {} }) {
  const url = new URL(`https://graph.facebook.com/${env.metaGraphVersion}/${path}`)
  for (const [key, value] of Object.entries({ ...params, access_token: token })) url.searchParams.set(key, value)
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || json.error) {
    const error = new Error(json.error?.message ?? `Graph API request failed (${res.status})`)
    error.code = json.error?.code
    error.subcode = json.error?.error_subcode
    // The explanation Meta words for the person (template and account problems), when it gives one.
    error.userMessage = json.error?.error_user_msg
    throw error
  }
  return json
}

const messenger = {
  /**
   * Returns { id, name } of the Page that owns the access token (throws if the token is not a valid Page token).
   * Used in: services/channelService.js (connectMessenger).
   */
  getPage: (token) => graph('me', { token, params: { fields: 'id,name' } }),

  /**
   * Subscribes the Page to this app's webhook so Meta starts sending its messages.
   * Used in: services/channelService.js (connectMessenger).
   */
  subscribePage: (pageId, token) =>
    graph(`${pageId}/subscribed_apps`, { token, method: 'POST', params: { subscribed_fields: 'messages' } }),

  /**
   * Returns the customer's display name, or null when Meta does not share it.
   * Used in: services/messengerService.js (findOrCreateContact).
   */
  async getProfileName(psid, token) {
    try {
      const profile = await graph(psid, { token, params: { fields: 'first_name,last_name' } })
      return [profile.first_name, profile.last_name].filter(Boolean).join(' ') || null
    } catch {
      return null
    }
  },

  /**
   * Sends a text reply to a customer (page-scoped id) as a response to their message.
   * Used in: services/messengerService.js (sendReply).
   */
  sendText: (psid, text, token) =>
    graph('me/messages', {
      token,
      method: 'POST',
      body: { recipient: { id: psid }, messaging_type: 'RESPONSE', message: { text } },
    }),

  /**
   * True when the Graph error means the 24-hour reply window has closed.
   * Used in: services/messengerService.js (sendReply).
   */
  isOutsideWindow: (error) => error.code === OUTSIDE_WINDOW.code && error.subcode === OUTSIDE_WINDOW.subcode,

  /**
   * Checks Meta's `X-Hub-Signature-256` header (HMAC-SHA256 of the raw body with the app secret) in constant time.
   * Used in: services/messengerService.js (handleWebhook).
   */
  isValidSignature(rawBody, header, appSecret) {
    if (!rawBody || !header?.startsWith('sha256=') || !appSecret) return false
    const expected = Buffer.from(crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex'), 'hex')
    const actual = Buffer.from(header.slice(7), 'hex')
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected)
  },
}

export default messenger
