// The page a mail is shown in inside the inbox. Mail HTML is drawn in its own sandboxed <iframe>, never in the app's page:
// - the mail keeps the layout its sender gave it (its own style sheet, classes, table sizes) and the app's CSS cannot bend it;
// - nothing in the mail can style, cover or reach the app: the frame runs no scripts, submits no forms and cannot move the tab;
// - the frame's own Content-Security-Policy lets nothing load by itself: only files the app hands over (blob:), and pictures
//   from outside only after the agent chose "Load images" (the page is rebuilt with a wider policy then).
// The picture rules live here too (never wider than the mail, never taller than MAX_IMAGE_HEIGHT), so they apply inside the
// frame and to nothing else in the app.
// Note for deploys: a Content-Security-Policy sent with the web app also applies inside this frame, so it must allow
// `style-src 'unsafe-inline'` and `img-src blob: https: http:` (see chatbot-react/README.md).
// Imported by pages/admin/inbox/EmailBody.jsx and helpers/emailFrame.test.js.

// Id of the element that wraps the mail inside the frame. Used in: this file and EmailBody.jsx (HtmlView).
export const MAIL_ROOT_ID = 'vartiq-mail'

// What the frame may do: be read and sized by the app (same origin, with scripts off this is safe) and open links in a normal
// new tab. Not listed, so refused: scripts, forms, moving the top page, downloads. Used in: EmailBody.jsx (HtmlView).
export const FRAME_SANDBOX = 'allow-same-origin allow-popups allow-popups-to-escape-sandbox'

// Tallest a picture inside a mail is shown (px). Used in: this file (FRAME_CSS).
export const MAX_IMAGE_HEIGHT = 300

// Tallest the frame is made (px); a longer mail scrolls inside it. Also stops a mail whose styles grow with their own frame.
// Used in: this file (mailFrameHeight) and EmailBody.jsx (HtmlView).
export const MAX_FRAME_HEIGHT = 30000

/**
 * The Content-Security-Policy of the mail's page. Nothing may load except the app's own files (blob:) and, once the agent
 * allowed it, pictures from outside. Styles written in the mail are allowed; style sheets, fonts, media and frames from
 * outside never are.
 * Used in: this file (mailFrameDocument).
 */
export const frameCsp = (showRemote) => `default-src 'none'; style-src 'unsafe-inline'; img-src blob:${showRemote ? ' http: https:' : ''}; form-action 'none'`

// The frame's base styles. Rules marked !important are the ones a mail may not change: the page scrolls sideways only, takes
// its height from its content (EmailBody sizes the frame to it), and pictures stay inside the mail and under the height cap.
// Everything else is a default the mail's own styles override. `.is-legacy` marks a mail saved before the sender's layout was
// kept (no htmlVersion): it gets the fallbacks it was shown with before.
// Used in: this file (mailFrameDocument).
const FRAME_CSS = `
html { height: auto !important; min-height: 0 !important; overflow-x: auto; background: #ffffff; }
body {
  box-sizing: border-box !important; width: auto !important; min-width: 0 !important; height: auto !important; min-height: 0 !important;
  margin: 0 !important; padding: 14px 16px !important; overflow: visible !important; position: static !important;
  font: 14px/1.55 system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; color: #1f2430; overflow-wrap: break-word;
}
#${MAIL_ROOT_ID} { display: flow-root; }
img { max-width: 100% !important; max-height: ${MAX_IMAGE_HEIGHT}px !important; object-fit: contain; }
img.can-open { cursor: zoom-in; }
img.is-blocked {
  display: inline-block; min-width: 48px; min-height: 24px; height: auto !important; overflow: hidden; vertical-align: middle;
  border: 1px dashed #d9dce6; border-radius: 6px; background: #f3f4f8; color: #5b6070; font-size: 11px; line-height: 1.3;
}
img.is-failed { opacity: 0.7; }
img.is-waiting { cursor: pointer; }
table { max-width: 100%; }
pre { max-width: 100%; overflow-x: auto; white-space: pre-wrap; }
a { color: #1d4ed8; }
blockquote { margin: 6px 0; padding-left: 10px; border-left: 3px solid #d9dce6; color: #5b6070; }
.gmail_signature, .moz-signature { margin-top: 10px; padding-top: 8px; border-top: 1px solid #d9dce6; font-size: 12px; color: #5b6070; }
.is-legacy p { margin: 0; }
.is-legacy table { border-collapse: collapse; }
.is-legacy img { vertical-align: middle; }
.is-legacy img:not([width]):not([height]):not([style*='width']) { max-width: min(100%, 240px) !important; }
`

/**
 * The whole page for the frame's `srcdoc`: the policy, the base styles, then the cleaned mail (helpers/emailView.js
 * cleanForDisplay) inside the root element. `showRemote`: pictures from outside may load. `legacy`: the mail was saved before
 * its layout was kept. The root carries data-remote so the code that fills in pictures can tell a rebuilt page from the old one.
 * Used in: pages/admin/inbox/EmailBody.jsx (HtmlView).
 */
export const mailFrameDocument = (cleanHtml, { showRemote = false, legacy = false } = {}) =>
  `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${frameCsp(showRemote)}">` +
  `<meta name="color-scheme" content="light"><base target="_blank"><style>${FRAME_CSS}</style></head>` +
  `<body><div id="${MAIL_ROOT_ID}"${legacy ? ' class="is-legacy"' : ''} data-remote="${showRemote ? '1' : '0'}">${cleanHtml ?? ''}</div></body></html>`

/**
 * The height (px) to give the frame: the page's content plus the sideways scrollbar when a wide mail has one, never over
 * MAX_FRAME_HEIGHT. Returns 0 when the content has no height yet.
 * Used in: pages/admin/inbox/EmailBody.jsx (HtmlView).
 */
export const mailFrameHeight = (contentHeight, scrollbarHeight = 0) => {
  const content = Number(contentHeight)
  if (!(content > 0)) return 0
  return Math.min(MAX_FRAME_HEIGHT, Math.ceil(content) + Math.max(0, Math.round(Number(scrollbarHeight) || 0)))
}
