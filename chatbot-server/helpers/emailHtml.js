// Makes the HTML of an incoming mail safe to show in the inbox, and splits off the quoted earlier mails.
// Nothing here runs mail code: scripts, styles, forms, frames, objects, SVG, event handlers and every unknown tag or attribute
// are removed (allow-list, not block-list). Remote images are never loaded by default: their address is kept in
// `data-remote-src` (no `src`), so opening a mail makes no request to the sender and a tracking pixel cannot report it.
// An image inside the mail (cid:) becomes `data-attachment="<attachment id>"`, which the inbox fetches with the agent's login.
// Imported by services/emailService.js and tests/emailHtml.test.js.
import sanitizeHtml from 'sanitize-html'

// Most HTML kept per mail (characters); a longer body is cut before it is parsed, so a huge or deeply nested mail cannot
// make the server spend long on it. Used in: this file (cleanEmailHtml).
export const MAX_HTML = 200000

// Tags a mail may use. Used in: this file (POLICY).
const ALLOWED_TAGS = [
  'a', 'abbr', 'address', 'article', 'aside', 'b', 'bdi', 'bdo', 'blockquote', 'br', 'caption', 'center', 'cite', 'code', 'col', 'colgroup',
  'dd', 'del', 'details', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'i',
  'img', 'ins', 'kbd', 'li', 'mark', 'ol', 'p', 'pre', 'q', 's', 'samp', 'section', 'small', 'span', 'strike', 'strong', 'sub', 'summary',
  'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'time', 'tr', 'u', 'ul', 'wbr',
]

// Colours, sizes and alignment only: no url(), no position / display / z-index, so a mail cannot cover the inbox or load anything.
const COLOR = /^(#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*[\d.]+\s*)?\)|[a-z]{3,20})$/i
const SIZE = /^\d{1,3}(\.\d+)?(px|em|rem|%|pt)$/i

// Classes kept because the inbox uses them to fold quotes and signatures. Used in: this file (POLICY, QUOTE_START).
const CLASSES = ['gmail_quote', 'gmail_attr', 'gmail_signature', 'yahoo_quoted', 'moz-cite-prefix', 'moz-signature']

// Used in: this file (cleanEmailHtml).
const POLICY = {
  allowedTags: ALLOWED_TAGS,
  allowedAttributes: {
    a: ['href', 'title', 'target', 'rel'],
    img: ['alt', 'title', 'width', 'height', 'data-remote-src', 'data-attachment'],
    table: ['width', 'border', 'cellpadding', 'cellspacing', 'align'],
    td: ['colspan', 'rowspan', 'width', 'align', 'valign'],
    th: ['colspan', 'rowspan', 'width', 'align', 'valign'],
    div: ['class', 'align', 'dir'],
    '*': ['style', 'dir'],
  },
  allowedClasses: { div: CLASSES, blockquote: CLASSES, span: CLASSES },
  allowedStyles: {
    '*': {
      color: [COLOR],
      'background-color': [COLOR],
      'text-align': [/^(left|right|center|justify)$/],
      'font-weight': [/^(normal|bold|[1-9]00)$/],
      'font-style': [/^(normal|italic)$/],
      'text-decoration': [/^(none|underline|line-through)$/],
      'font-size': [SIZE],
    },
  },
  // Only these link types; no javascript:, data:, vbscript: or file:. No images by address (handled below).
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowProtocolRelative: false,
  // Text of these is dropped with the tag (the default list plus the document head, so a <title> never shows up in the body).
  nonTextTags: ['script', 'style', 'textarea', 'option', 'title', 'head', 'noscript'],
  // An image with neither a remote address nor an attachment (a data: image, an unknown cid) has nothing to show.
  exclusiveFilter: (frame) => frame.tag === 'img' && !frame.attribs['data-remote-src'] && !frame.attribs['data-attachment'],
  transformTags: {
    a: (tagName, attribs) => ({ tagName, attribs: { ...(attribs.href && { href: attribs.href }), ...(attribs.title && { title: attribs.title }), target: '_blank', rel: 'noopener noreferrer nofollow' } }),
    img: (tagName, attribs, { cids, again }) => {
      const out = {}
      const src = String(attribs.src ?? '').trim()
      // The second pass (balancing the halves) sees the first pass's own data-* values; mail source never does.
      if (again) {
        if (/^https?:\/\//i.test(attribs['data-remote-src'] ?? '')) out['data-remote-src'] = attribs['data-remote-src']
        if (/^[a-f0-9]{24}$/i.test(attribs['data-attachment'] ?? '')) out['data-attachment'] = attribs['data-attachment']
      } else if (/^cid:/i.test(src)) {
        const id = cids?.get(src.slice(4).replace(/^<|>$/g, ''))
        if (id) out['data-attachment'] = id
      } else if (/^https?:\/\//i.test(src)) {
        out['data-remote-src'] = src
      }
      if (attribs.alt) out.alt = attribs.alt
      if (attribs.title) out.title = attribs.title
      for (const key of ['width', 'height']) if (/^\d{1,4}$/.test(attribs[key] ?? '')) out[key] = attribs[key]
      return { tagName, attribs: out }
    },
  },
}

// Where a quoted earlier mail starts in cleaned HTML (the clients' own quote wrappers). Used in: this file (splitQuote).
const QUOTE_START = /<blockquote[\s>]|<div class="[^"]*\b(gmail_quote|yahoo_quoted)\b/i

/**
 * Cleans one piece of mail HTML. `cids` maps a Content-ID to the saved attachment's id (see the img transform).
 * Used in: this file (cleanEmailHtml).
 */
const clean = (html, cids, again = false) => {
  // sanitize-html gives transformTags no extra argument, so the cid map is closed over per call.
  const policy = { ...POLICY, transformTags: { ...POLICY.transformTags, img: (tag, attribs) => POLICY.transformTags.img(tag, attribs, { cids, again }) } }
  return sanitizeHtml(html, policy).trim()
}

/**
 * The safe HTML of a mail split into what the customer wrote and the quoted earlier mails below it:
 * { html, quotedHtml }. Both are '' when the mail has no HTML part. Each half is cleaned again so its tags are balanced.
 * `cids`: Map of Content-ID (without < >) to attachment id.
 * Used in: services/emailService.js (receiveEmail) and tests/emailHtml.test.js.
 */
export const cleanEmailHtml = (raw, cids = new Map()) => {
  if (!raw || typeof raw !== 'string') return { html: '', quotedHtml: '' }
  const whole = clean(raw.slice(0, MAX_HTML), cids)
  const at = whole.search(QUOTE_START)
  if (at <= 0) return { html: whole, quotedHtml: '' }
  return { html: clean(whole.slice(0, at), cids, true), quotedHtml: clean(whole.slice(at), cids, true) }
}
