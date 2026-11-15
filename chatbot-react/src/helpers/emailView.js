// Helpers for showing an email message in the inbox: a second, strict clean-up of the HTML the server already made safe
// (defence in depth: the browser never trusts one layer), picture sizing, Reply All recipients, file sizes and the plain-text
// signature split. The page the cleaned mail is drawn in is built by helpers/emailFrame.js.
// Imported by pages/admin/inbox/EmailBody.jsx and pages/admin/inbox/ConversationThread.jsx.
import DOMPurify from 'dompurify'

// Most a picture that came with the mail may weigh to be fetched at once; bigger ones wait for a click. Used in: EmailBody.jsx.
export const AUTO_IMAGE_BYTES = 1.5 * 1024 * 1024

// Link types a mail may use. Used in: this file (cleanForDisplay).
const LINKS = /^(https?:|mailto:|tel:)/i

// The first "#rgb", "#rrggbb" or "rgb(r, g, b)" colour in a CSS value or bgcolor attribute, as [r, g, b]; null when there is none.
// Used in: this file (backgroundOf).
const parseColor = (value) => {
  const text = String(value ?? '')
  const hex = text.match(/#([0-9a-f]{3}|[0-9a-f]{6})\b/i)
  if (hex) {
    const digits = hex[1].length === 3 ? [...hex[1]].map((d) => d + d).join('') : hex[1]
    return [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16))
  }
  const rgb = text.match(/rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})/i)
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null
}

// The background colour a node sits on, from its own or the nearest ancestor's inline background or bgcolor attribute; null when none is set.
// Used in: this file (the link hook below).
const backgroundOf = (node) => {
  for (let el = node; el && el.nodeType === 1; el = el.parentNode) {
    const style = el.getAttribute('style') ?? ''
    const fromStyle = style.match(/background(?:-color)?\s*:\s*([^;]+)/i)
    const rgb = parseColor(fromStyle?.[1]) ?? parseColor(el.getAttribute('bgcolor'))
    if (rgb) return rgb
  }
  return null
}

// Perceived brightness 0 (black) to 1 (white). Used in: this file (the link hook below).
const brightness = ([r, g, b]) => (0.299 * r + 0.587 * g + 0.114 * b) / 255

// One DOMPurify instance with its own hook, so no other part of the app is affected. Used in: this file (cleanForDisplay).
const purifier = DOMPurify(typeof window === 'undefined' ? undefined : window)
// A link may only be http, https, mailto or tel. This is checked on href alone: DOMPurify applies an ALLOWED_URI_REGEXP to EVERY attribute that is not
// a known text one, so using it for this removed width, height, colspan, align and bgcolor from the mail, and with them the sender's sizes and layout.
purifier.addHook?.('uponSanitizeAttribute', (node, data) => {
  if (data.attrName === 'href' && !LINKS.test(String(data.attrValue).trim())) data.keepAttr = false
})
purifier.addHook?.('afterSanitizeAttributes', (node) => {
  // Every link leaves the app in a new tab without the opener or referrer.
  if (node.tagName === 'A' && node.getAttribute('href')) {
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noopener noreferrer nofollow')
    // Buttons made from a link on a coloured cell ("Register now"): when the mail has no style sheet of its own (older mails had it
    // removed), the link would get the default blue and vanish on a blue button. On a dark background with no colour of its own, it
    // turns white. A mail that brought its style sheet colours its own links.
    const style = node.getAttribute('style') ?? ''
    const background = /(^|;)\s*color\s*:/i.test(style) || node.ownerDocument?.querySelector?.('style') ? null : backgroundOf(node)
    if (background && brightness(background) < 0.5) node.setAttribute('style', `${style}${style && !style.trim().endsWith(';') ? ';' : ''}color:#ffffff`)
  }
})

/**
 * Mail HTML ready for the mail frame (helpers/emailFrame.js). `src` is removed from everything, so nothing in the mail loads by
 * itself: pictures are given their address afterwards by EmailBody (attachments always, remote ones only after "Load images").
 * The mail's own <style> is kept (FORCE_BODY keeps one at the very start in place): it is only ever drawn inside the frame,
 * which no style can leave.
 * Used in: pages/admin/inbox/EmailBody.jsx and helpers/emailView.test.js.
 */
export const cleanForDisplay = (html) =>
  purifier.sanitize(String(html ?? ''), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['form', 'input', 'button', 'textarea', 'select', 'iframe', 'object', 'embed', 'svg', 'math', 'link', 'meta', 'base'],
    FORBID_ATTR: ['src', 'srcset', 'srcdoc', 'background', 'ping', 'action', 'formaction'],
    ADD_ATTR: ['target', 'rel'],
    FORCE_BODY: true,
  })

/**
 * How large to show a picture with no size of its own in a mail saved before the sender's layout was kept (no htmlVersion). Its style
 * rules (which shrink icons, app-store badges and logos) are gone, so such a picture would otherwise appear at its full, often
 * retina-sized, original size. Newer mails keep their own sizes and are never guessed.
 * Judged from the picture's natural size: an icon (longest side up to 192 px) is shown about 28 px, a logo or badge about half its
 * size but never over 180 px, a very wide strip (a banner or a text line) at its own size up to 600 px, and a large picture
 * (over 640 px: a photo or hero image) is left to use the width of the mail.
 * Returns { width } in px, or { width: null } to let the picture use the full width, or null when the size is not known yet.
 * Used in: pages/admin/inbox/EmailBody.jsx (HtmlView, when a picture has loaded).
 */
export const mailImageSize = (naturalWidth, naturalHeight) => {
  const w = Number(naturalWidth)
  const h = Number(naturalHeight)
  if (!(w > 0 && h > 0)) return null
  const longest = Math.max(w, h)
  if (longest > 640) return { width: null }
  if (w / h >= 5) return { width: Math.min(w, 600) }
  if (longest <= 192) return { width: Math.round(w * Math.min(1, 28 / longest)) }
  return { width: Math.max(28, Math.min(Math.round(w / 2), 180)) }
}

/**
 * True for a picture the sender gave a size (a width / height attribute or an inline width / height), which must be left as it is.
 * Used in: pages/admin/inbox/EmailBody.jsx (HtmlView).
 */
export const hasOwnSize = (img) => Boolean(img.getAttribute('width') || img.getAttribute('height') || /(^|;)\s*(max-)?(width|height)\s*:/i.test(img.getAttribute('style') ?? ''))

/**
 * The width (px) that makes a picture's box match the picture itself, or null when it already does. `boxWidth` x `boxHeight` is the space the
 * picture has on the page after the caps of the mail frame (helpers/emailFrame.js: max-width 100%, max-height 300px); when a cap squeezed one side only, the picture
 * sits inside that box with empty bands beside or above it. Showing it at the returned width (with height: auto) removes the bands and keeps
 * the original proportions. Never returns a width larger than the box, so a picture is only ever made smaller.
 * Used in: pages/admin/inbox/EmailBody.jsx (HtmlView, when a picture has loaded).
 */
export const fittedImageWidth = (boxWidth, boxHeight, naturalWidth, naturalHeight) => {
  const [bw, bh, nw, nh] = [boxWidth, boxHeight, naturalWidth, naturalHeight].map(Number)
  if (!(bw > 0 && bh > 0 && nw > 0 && nh > 0)) return null
  const scale = Math.min(bw / nw, bh / nh)
  // Less than a pixel of difference is rounding, not a squeezed box.
  if (bw - nw * scale < 1 && bh - nh * scale < 1) return null
  return Math.max(1, Math.floor(nw * scale))
}

/**
 * True for a loaded picture that is really 2 px or smaller both ways: a spacer the sender stretched with a width / height to hold
 * a gap open. It has nothing to show, so it is left exactly as declared and never resized.
 * Used in: pages/admin/inbox/EmailBody.jsx (HtmlView, when a picture has loaded).
 */
export const isSpacerImage = (naturalWidth, naturalHeight) => Number(naturalWidth) > 0 && Number(naturalHeight) > 0 && Number(naturalWidth) <= 2 && Number(naturalHeight) <= 2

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
