// Helpers for showing an email message in the inbox: a second, strict clean-up of the HTML the server already made safe
// (defence in depth: the browser never trusts one layer), Reply All recipients, file sizes and the plain-text signature split.
// Imported by pages/admin/inbox/EmailBody.jsx and pages/admin/inbox/ConversationThread.jsx.
import DOMPurify from 'dompurify'

// Most a picture that came with the mail may weigh to be fetched at once; bigger ones wait for a click. Used in: EmailBody.jsx.
export const AUTO_IMAGE_BYTES = 1.5 * 1024 * 1024

// Link types a mail may use. Used in: this file (cleanForDisplay).
const LINKS = /^(https?:|mailto:|tel:)/i

// One DOMPurify instance with its own hook, so no other part of the app is affected. Used in: this file (cleanForDisplay).
const purifier = DOMPurify(typeof window === 'undefined' ? undefined : window)
purifier.addHook?.('afterSanitizeAttributes', (node) => {
  // Every link leaves the app in a new tab without the opener or referrer.
  if (node.tagName === 'A' && node.getAttribute('href')) {
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noopener noreferrer nofollow')
  }
})

/**
 * HTML ready for dangerouslySetInnerHTML. `src` is removed from everything, so nothing in the mail loads by itself: pictures
 * are given their address afterwards by EmailBody (attachments always, remote ones only after "Load images").
 * Used in: pages/admin/inbox/EmailBody.jsx and helpers/emailView.test.js.
 */
export const cleanForDisplay = (html) =>
  purifier.sanitize(String(html ?? ''), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'iframe', 'object', 'embed', 'svg', 'math', 'link', 'meta', 'base'],
    FORBID_ATTR: ['src', 'srcset', 'srcdoc', 'background', 'ping', 'action', 'formaction'],
    ADD_ATTR: ['target', 'rel'],
    ALLOWED_URI_REGEXP: LINKS,
  })

/**
 * True for a picture too small to be anything but a tracking pixel (declared 2 px or less in either direction).
 * Used in: pages/admin/inbox/EmailBody.jsx (never loaded, even after "Load images").
 */
export const isTrackingPixel = (width, height) => [width, height].some((size) => size !== undefined && size !== null && size !== '' && Number(size) <= 2)

// localStorage key of the senders whose pictures the agent chose to always load. Used in: this file (isTrustedSender, trustSender).
const TRUSTED_KEY = 'vartiq:trusted-image-senders'

/**
 * The sender addresses (lower-case) whose remote pictures load without a click; [] when nothing is saved or storage is blocked.
 * Used in: this file (isTrustedSender, trustSender).
 */
const readTrusted = () => {
  try {
    const list = JSON.parse(localStorage.getItem(TRUSTED_KEY) ?? '[]')
    return Array.isArray(list) ? list.filter((item) => typeof item === 'string') : []
  } catch {
    return []
  }
}

/**
 * Whether the agent chose "Always load pictures from this sender" for this address.
 * Used in: pages/admin/inbox/EmailBody.jsx (first state of the remote pictures).
 */
export const isTrustedSender = (address) => {
  const key = String(address ?? '').trim().toLowerCase()
  return Boolean(key) && readTrusted().includes(key)
}

/**
 * Remembers a sender (this browser only, the last 200) so their pictures load by themselves from now on. Does nothing for an empty
 * address; a blocked storage simply forgets it.
 * Used in: pages/admin/inbox/EmailBody.jsx ("Always load from this sender").
 */
export const trustSender = (address) => {
  const key = String(address ?? '').trim().toLowerCase()
  if (!key) return
  try {
    localStorage.setItem(TRUSTED_KEY, JSON.stringify([...new Set([...readTrusted(), key])].slice(-200)))
  } catch {
    // Storage blocked: the choice only lasts for this message.
  }
}

/**
 * "12 KB" style size. Used in: pages/admin/inbox/EmailBody.jsx (attachment list).
 */
export const formatBytes = (bytes) => {
  if (!Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

const unique = (list) => [...new Set(list.filter(Boolean))]

/**
 * The recipients a Reply All starts with: the customer in To, everyone else from the mail's To and Cc in Cc, never the support
 * mailbox and never twice. `message.mail` is the header saved on the customer's mail.
 * Used in: pages/admin/inbox/ConversationThread.jsx (Reply all).
 */
export const replyAllRecipients = (message, customerEmail) => {
  const own = String(message?.mail?.mailbox ?? '').toLowerCase()
  const customer = String(customerEmail ?? message?.mail?.from?.address ?? '').toLowerCase()
  const others = [...(message?.mail?.to ?? []), ...(message?.mail?.cc ?? [])].map((entry) => String(entry.address ?? '').toLowerCase())
  return { to: unique([customer]), cc: unique(others).filter((address) => address !== own && address !== customer) }
}

/**
 * Reads a typed list of addresses ("a@x.com, b@y.com; c@z.com") into { list, invalid }: the valid, lower-cased, de-duplicated
 * addresses and the pieces that are not addresses. Used in: pages/admin/inbox/ConversationThread.jsx (recipient fields).
 */
export const parseAddresses = (text) => {
  const pieces = String(text ?? '')
    .split(/[\s,;]+/)
    .map((piece) => piece.trim().toLowerCase())
    .filter(Boolean)
  const valid = (piece) => /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]{2,}$/.test(piece) && piece.length <= 254
  return { list: unique(pieces.filter(valid)), invalid: pieces.filter((piece) => !valid(piece)) }
}

/**
 * Splits a plain-text mail at its signature line ("-- " on its own line, the convention mail programs use).
 * Returns { body, signature } with signature '' when there is none. Nothing is dropped.
 * Used in: pages/admin/inbox/EmailBody.jsx.
 */
export const splitSignature = (text) => {
  const value = String(text ?? '')
  const match = /\r?\n-- ?\r?\n/.exec(value)
  if (!match || match.index === 0) return { body: value, signature: '' }
  return { body: value.slice(0, match.index), signature: value.slice(match.index + match[0].length).trim() }
}
