// Makes the HTML of an incoming mail safe to show in the inbox while keeping the layout its sender gave it, and splits off the
// quoted earlier mails.
// Nothing here runs mail code: scripts, forms, frames, objects, SVG, event handlers and every unknown tag or attribute are
// removed (allow-list, not block-list). What survives is what places things: table and font attributes, classes and ids, a
// wide list of inline styles (sizes, spacing, borders, colours, display; never position, url() or expressions) and the mail's
// own style sheet. Remote images are never loaded by default: their address is kept in `data-remote-src` (no `src`), so
// opening a mail makes no request to the sender and a tracking pixel cannot report it. An image inside the mail (cid:)
// becomes `data-attachment="<attachment id>"`, which the inbox fetches with the agent's login.
// The inbox shows this HTML in a sandboxed frame with its own Content-Security-Policy (chatbot-react: helpers/emailFrame.js);
// that frame, not this file, is what keeps a mail's style sheet away from the app and stops it loading anything.
// Imported by services/emailService.js and tests/emailHtml.test.js.
import sanitizeHtml from 'sanitize-html'

// Most HTML kept per mail (characters); a longer body is cut before it is parsed, so a huge or deeply nested mail cannot
// make the server spend long on it. Used in: this file (cleanEmailHtml).
export const MAX_HTML = 200000

// Saved on the message as `htmlVersion` (models/message.model.js). 2: the sender's layout is kept, as described above. Mails
// saved before that have no version: their sizes and spacing were removed, so the inbox guesses picture sizes for them.
// Used in: services/emailService.js (receiveEmail).
export const HTML_VERSION = 2

// Most of a mail's own style sheet that is kept (characters). Used in: this file (scrubCss).
const MAX_CSS = 60000

// Tags a mail may use. <style> is kept on purpose (see the file header); <body> is handled in POLICY.transformTags.
// Used in: this file (POLICY).
const ALLOWED_TAGS = [
  'a', 'abbr', 'address', 'article', 'aside', 'b', 'bdi', 'bdo', 'big', 'blockquote', 'br', 'caption', 'center', 'cite', 'code', 'col',
  'colgroup', 'dd', 'del', 'details', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure', 'font', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'header', 'hr', 'i', 'img', 'ins', 'kbd', 'li', 'main', 'mark', 'nav', 'ol', 'p', 'pre', 'q', 's', 'samp', 'section', 'small', 'span',
  'strike', 'strong', 'style', 'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'time', 'tr', 'tt', 'u', 'ul', 'wbr',
]

// A colour in an attribute (bgcolor, <font color>): hex with or without "#", rgb() / rgba(), or a colour name.
// Used in: this file (ATTRIBUTE_VALUES, cssColor).
const COLOR = /^(#?[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*[\d.]+\s*)?\)|[a-z]{3,20})$/i

// A style value that cannot load or run anything wherever it is shown: no url() or other function that fetches or computes from
// the page, no script words, no CSS escapes (they can spell a forbidden word), none of the characters that could end the
// declaration, and no window-sized units (inside the inbox's frame, which is as tall as the mail, 100vh would grow without end).
// Used in: this file (POLICY.allowedStyles).
const SAFE_VALUE =
  /^(?![\s\S]*(?:url|image(?:-set)?|cross-fade|element|expression|attr|var|env|paint)\s*\()(?![\s\S]*(?:javascript|behavior|binding))(?![\s\S]*\d(?:[sld]?v[hwib]|vmin|vmax)\b)[^\\<>{}@;]{1,300}$/i

const SIDES = ['top', 'right', 'bottom', 'left']

// Inline style properties a mail may use: text, sizes, spacing, borders, backgrounds (colours and gradients only, see SAFE_VALUE)
// and the display / float / flex rules that place things. Left out on purpose: position, top / left, z-index, transform, filter,
// content, cursor, animation and transition, so a mail can never be drawn over anything else. Used in: this file (POLICY).
const STYLE_PROPERTIES = [
  // Text
  'color', 'direction', 'font', 'font-family', 'font-size', 'font-stretch', 'font-style', 'font-variant', 'font-weight', 'hyphens',
  'letter-spacing', 'line-height', 'overflow-wrap', 'tab-size', 'text-align', 'text-align-last', 'text-decoration', 'text-decoration-color',
  'text-decoration-line', 'text-decoration-style', 'text-indent', 'text-overflow', 'text-shadow', 'text-transform', 'vertical-align',
  'white-space', 'word-break', 'word-spacing', 'word-wrap',
  // Size and spacing
  'box-shadow', 'box-sizing', 'height', 'margin', 'max-height', 'max-width', 'min-height', 'min-width', 'opacity', 'overflow', 'overflow-x',
  'overflow-y', 'padding', 'visibility', 'width',
  ...SIDES.flatMap((side) => [`margin-${side}`, `padding-${side}`]),
  // Background
  'background', 'background-color', 'background-position', 'background-repeat', 'background-size',
  // Borders
  'border', 'border-collapse', 'border-color', 'border-radius', 'border-spacing', 'border-style', 'border-width',
  'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius',
  ...SIDES.flatMap((side) => [`border-${side}`, `border-${side}-color`, `border-${side}-style`, `border-${side}-width`]),
  // Placement
  'align-content', 'align-items', 'align-self', 'clear', 'column-gap', 'display', 'flex', 'flex-basis', 'flex-direction', 'flex-flow',
  'flex-grow', 'flex-shrink', 'flex-wrap', 'float', 'gap', 'justify-content', 'order', 'row-gap',
  // Tables, lists and pictures
  'aspect-ratio', 'caption-side', 'empty-cells', 'list-style', 'list-style-position', 'list-style-type', 'object-fit', 'table-layout',
]

// Attributes whose value must have this form (anything else is dropped); attributes not listed here hold plain text.
// Used in: this file (POLICY.transformTags '*').
const NUMBER = /^\d{1,4}$/
const ATTRIBUTE_VALUES = {
  align: /^(left|right|center|justify|middle|top|bottom|baseline|absmiddle)$/i,
  bgcolor: COLOR,
  border: NUMBER,
  cellpadding: NUMBER,
  cellspacing: NUMBER,
  color: COLOR,
  colspan: NUMBER,
  dir: /^(ltr|rtl|auto)$/i,
  face: /^[\w ,'"-]{1,120}$/,
  height: /^\d{1,4}%?$/,
  hspace: NUMBER,
  id: /^[a-z][\w:.-]{0,99}$/i,
  lang: /^[a-z]{2,8}(-[a-z0-9]{1,8}){0,3}$/i,
  role: /^(presentation|none)$/i,
  rowspan: NUMBER,
  size: /^[+-]?\d{1,2}$/,
  span: NUMBER,
  start: /^-?\d{1,6}$/,
  type: /^(1|a|A|i|I|disc|circle|square|none)$/,
  valign: /^(top|middle|bottom|baseline)$/i,
  value: /^-?\d{1,6}$/,
  vspace: NUMBER,
  width: /^\d{1,4}%?$/,
}

// Attributes every tag may carry, and the ones a table cell may. Used in: this file (POLICY).
const ANY_TAG = ['align', 'class', 'dir', 'id', 'lang', 'style', 'title']
const CELL = ['bgcolor', 'colspan', 'height', 'nowrap', 'rowspan', 'valign', 'width']

/**
 * A colour attribute as a CSS colour ("FFFFFF" becomes "#FFFFFF"), or '' when it is not a colour.
 * Used in: this file (the <body> transform).
 */
const cssColor = (value) => {
  const text = String(value ?? '').trim()
  if (!COLOR.test(text)) return ''
  return /^[0-9a-f]{3,8}$/i.test(text) && /\d/.test(text) ? `#${text}` : text
}

/**
 * Style property names in lower case ("COLOR:red", Outlook.com's "Margin:0"): the allow-list is matched exactly as written.
 * Used in: this file (POLICY.transformTags '*').
 */
const lowerProperties = (style) => String(style).replace(/(^|;)(\s*)([a-z-]+)(\s*:)/gi, (match, start, space, property, colon) => `${start}${space}${property.toLowerCase()}${colon}`)

// Used in: this file (clean).
const POLICY = {
  allowedTags: ALLOWED_TAGS,
  // <style> is listed on purpose (see the file header); this only silences the library's warning about it.
  allowVulnerableTags: true,
  allowedAttributes: {
    '*': ANY_TAG,
    a: ['href', 'target', 'rel'],
    img: ['alt', 'width', 'height', 'border', 'hspace', 'vspace', 'data-remote-src', 'data-attachment'],
    table: ['bgcolor', 'border', 'cellpadding', 'cellspacing', 'height', 'role', 'width'],
    tr: ['bgcolor', 'height', 'valign'],
    td: CELL,
    th: CELL,
    thead: ['valign'],
    tbody: ['valign'],
    tfoot: ['valign'],
    col: ['span', 'width'],
    colgroup: ['span', 'width'],
    font: ['color', 'face', 'size'],
    hr: ['color', 'noshade', 'size', 'width'],
    ol: ['reversed', 'start', 'type'],
    ul: ['type'],
    li: ['type', 'value'],
  },
  allowedStyles: { '*': Object.fromEntries(STYLE_PROPERTIES.map((property) => [property, [SAFE_VALUE]])) },
  // Only these link types; no javascript:, data:, vbscript: or file:. No images by address (handled below).
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowProtocolRelative: false,
  // Text of these is dropped with the tag (the default list plus <title>, so it never shows up in the body). <head> is not
  // listed: the mail's style sheet lives there.
  nonTextTags: ['script', 'style', 'textarea', 'option', 'title', 'noscript'],
  // An image with neither a remote address nor an attachment (a data: image, an unknown cid) has nothing to show.
  exclusiveFilter: (frame) => frame.tag === 'img' && !frame.attribs['data-remote-src'] && !frame.attribs['data-attachment'],
  transformTags: {
    // Runs on every tag, after its own transform below: values of the wrong form go, sizes lose a stray "px".
    '*': (tagName, attribs) => {
      for (const key of ['width', 'height']) if (typeof attribs[key] === 'string') attribs[key] = attribs[key].trim().replace(/px$/i, '')
      for (const [key, form] of Object.entries(ATTRIBUTE_VALUES)) if (key in attribs && !form.test(attribs[key])) delete attribs[key]
      if (attribs.style) attribs.style = lowerProperties(attribs.style)
      return { tagName, attribs }
    },
    a: (tagName, attribs) => ({ tagName, attribs: { ...attribs, target: '_blank', rel: 'noopener noreferrer nofollow' } }),
    // <body> itself is not allowed, so its colours and font would be lost on everything inside it. When it carries any, it
    // becomes a <div> that keeps them; a bare <body> is simply dropped (its content stays).
    body: (tagName, attribs) => {
      const background = cssColor(attribs.bgcolor)
      const text = cssColor(attribs.text)
      const style = `${background && `background-color:${background};`}${text && `color:${text};`}${attribs.style ?? ''}`
      const kept = { ...(attribs.class && { class: attribs.class }), ...(attribs.dir && { dir: attribs.dir }), ...(attribs.lang && { lang: attribs.lang }), ...(style && { style }) }
      return Object.keys(kept).length ? { tagName: 'div', attribs: kept } : { tagName, attribs: {} }
    },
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
      // Everything else the mail wrote stays (the allow-lists above decide what survives), except the two it may not forge.
      const { src: ignored, 'data-remote-src': remote, 'data-attachment': attachment, ...rest } = attribs
      return { tagName, attribs: { ...out, ...rest } }
    },
  },
}

// Where a quoted earlier mail starts in cleaned HTML (the clients' own quote wrappers). Used in: this file (cleanEmailHtml).
const QUOTE_START = /<blockquote[\s>]|<div\b[^>]*\bclass="[^"]*\b(gmail_quote|yahoo_quoted)\b/i

// One <style> element as the library writes it out (its text is raw, and can never contain "</style"). Used in: this file (clean).
const STYLE_BLOCK = /<style\b[^>]*>([\s\S]*?)<\/style>/gi

// What may not stay in a declaration of a mail's style sheet. Used in: this file (scrubCss).
const CSS_FETCH = /(^|[{};])[^{};]*(?:url|image-set|cross-fade|element|expression|paint)\s*\([^;}]*/gi
const CSS_SCRIPT = /(^|[{};])\s*(?:behavior|-moz-binding)\s*:[^;}]*/gi
const CSS_WINDOW_SIZE = /(^|[{};])[^{};]*\d(?:[sld]?v[hwib]|vmin|vmax)\b[^;}]*/gi

/**
 * A mail's style sheet with the parts removed that have no place in it: comments, HTML markers ("<!--", any "<") and CSS
 * escapes (a backslash can spell a forbidden word), @import, @charset, @namespace and @font-face (no outside file is ever
 * fetched), and every declaration that fetches or runs something (url(), image-set(), expression(), behavior) or sizes itself
 * by the window (vh, vw). Rules that only style the mail stay, media queries included. This is a clean-up, not the protection:
 * the inbox's frame is (see the file header). Cut to MAX_CSS at the end of a rule.
 * Used in: this file (clean).
 */
const scrubCss = (css) => {
  const kept = String(css)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--|-->|[<\\]/g, '')
    .replace(/@(?:import|charset|namespace)\b[^;{}]*;?/gi, '')
    .replace(/@font-face\s*\{[^}]*\}?/gi, '')
    .replace(CSS_FETCH, '$1')
    .replace(CSS_SCRIPT, '$1')
    .replace(CSS_WINDOW_SIZE, '$1')
    .replace(/javascript\s*:/gi, '')
    .trim()
  return kept.length > MAX_CSS ? kept.slice(0, kept.lastIndexOf('}', MAX_CSS) + 1) : kept
}

/**
 * Cleans one piece of mail HTML into { body, css }: the safe HTML without its <style> elements, and their rules as one
 * scrubbed style sheet ('' when the mail has none). `cids` maps a Content-ID to the saved attachment's id (see the img transform).
 * Used in: this file (cleanEmailHtml).
 */
const clean = (html, cids, again = false) => {
  // sanitize-html gives transformTags no extra argument, so the cid map is closed over per call.
  const policy = { ...POLICY, transformTags: { ...POLICY.transformTags, img: (tag, attribs) => POLICY.transformTags.img(tag, attribs, { cids, again }) } }
  const sheets = []
  const body = sanitizeHtml(html, policy)
    .replace(STYLE_BLOCK, (block, css) => {
      sheets.push(css)
      return ''
    })
    .trim()
  return { body, css: scrubCss(sheets.join('\n')) }
}

/**
 * The safe HTML of a mail split into what the customer wrote and the quoted earlier mails below it:
 * { html, quotedHtml }. Both are '' when the mail has no HTML part. Each half is cleaned again so its tags are balanced, and
 * each starts with the mail's own style sheet (one <style>), so both look the way the sender meant.
 * `cids`: Map of Content-ID (without < >) to attachment id.
 * Used in: services/emailService.js (receiveEmail) and tests/emailHtml.test.js.
 */
export const cleanEmailHtml = (raw, cids = new Map()) => {
  if (!raw || typeof raw !== 'string') return { html: '', quotedHtml: '' }
  const whole = clean(raw.slice(0, MAX_HTML), cids)
  if (!whole.body) return { html: '', quotedHtml: '' }
  const sheet = whole.css ? `<style>${whole.css}</style>` : ''
  const at = whole.body.search(QUOTE_START)
  if (at <= 0) return { html: `${sheet}${whole.body}`, quotedHtml: '' }
  return { html: `${sheet}${clean(whole.body.slice(0, at), cids, true).body}`, quotedHtml: `${sheet}${clean(whole.body.slice(at), cids, true).body}` }
}

/**
 * The ids of the saved attachments that cleaned mail HTML shows as pictures (the data-attachment of its <img> tags).
 * Used in: services/emailService.js (receiveEmail, to tell a picture in the body from a file to list).
 */
export const attachmentIdsIn = (html) => new Set([...String(html ?? '').matchAll(/<img\b[^>]*\bdata-attachment="([a-f0-9]{24})"/gi)].map((match) => match[1].toLowerCase()))
