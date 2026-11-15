// Body of an email message in the thread: the mail's HTML drawn in its own sandboxed frame (cleaned twice, the sender's layout
// kept, nothing loads by itself), "Load images" for remote pictures, the quoted earlier mails folded away, expandable
// From / To / Cc / Bcc / Subject, the attached files (open, preview, download), and the Reply / Reply all / Forward buttons.
// Styled by ./emailBody.css; the page inside the frame is built by helpers/emailFrame.js.
// Rendered by pages/admin/inbox/ConversationThread.jsx for a message that came by email.
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Download, Eye, File, FileArchive, FileImage, FileSpreadsheet, FileText, Forward, ImageOff, Reply, ReplyAll } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import MessageText from 'components/shared/MessageText/MessageText'
import './emailBody.css'
import { FRAME_SANDBOX, MAIL_ROOT_ID, MAX_FRAME_HEIGHT, mailFrameDocument, mailFrameHeight } from 'helpers/emailFrame'
import { AUTO_IMAGE_BYTES, cleanForDisplay, fittedImageWidth, formatBytes, hasOwnSize, isSpacerImage, isTrackingPixel, isTrustedSender, mailImageSize, splitSignature, trustSender } from 'helpers/emailView'
import { formatDateTime } from 'helpers/formatTime'
import { pathObj } from 'services/apiPath'
import { apiDownload } from 'services/httpServices'
import { errorToast } from 'utils/toastMessage'

// Types shown as a picture / in a tab when previewed (the server only serves these inline). Used in: this file (Attachments).
const PREVIEW_IMAGE = /^image\/(png|jpe?g|gif|webp|avif|bmp)$/
const PREVIEW_PDF = 'application/pdf'

// One list for every message without files, so HtmlView's effect does not run again on each render. Used in: this file (EmailBody).
const NO_FILES = []

/**
 * Fetches one saved file with the agent's login and returns it as a Blob (the file is never reachable by a plain link).
 * Used in: this file (HtmlView, Attachments).
 */
const fetchFile = async (id, inline) => (await apiDownload(pathObj.CONVERSATION_ATTACHMENT, { id, inline })).data

/**
 * "Name <address>" (or just the address) for a header entry. Used in: this file (Details).
 */
const person = (entry) => (entry?.name ? `${entry.name} <${entry.address}>` : (entry?.address ?? ''))

/**
 * The icon for an attached file, from its type and name (PDF and Word as a document, Excel / CSV as a sheet, pictures, archives).
 * Used in: this file (Attachments).
 */
const fileIcon = ({ contentType = '', filename = '' }) => {
  if (contentType.startsWith('image/')) return FileImage
  if (/\.(xlsx?|csv|ods)$/i.test(filename) || /spreadsheet|excel|csv/.test(contentType)) return FileSpreadsheet
  if (/\.(zip|rar|7z|gz|tar)$/i.test(filename) || /zip|compressed|x-tar/.test(contentType)) return FileArchive
  if (contentType === PREVIEW_PDF || /\.(pdf|docx?|rtf|txt|odt)$/i.test(filename) || /word|text\//.test(contentType)) return FileText
  return File
}

/**
 * Sizes a picture once it has loaded (now if it already is). A stretched spacer is left as the sender declared it. In a mail saved
 * before layouts were kept (`legacy`), a picture with no size of its own gets a sensible one (see mailImageSize). Then a picture
 * squeezed by the frame's caps (max-width 100%, max-height 300px) is narrowed to its own proportions (see fittedImageWidth), so it
 * is never distorted and leaves no empty band. A picture is only ever made smaller. Used in: this file (HtmlView).
 */
function fitWhenLoaded(img, legacy, signal) {
  const sized = hasOwnSize(img)
  const fit = () => {
    if (isSpacerImage(img.naturalWidth, img.naturalHeight)) return
    const size = legacy && !sized ? mailImageSize(img.naturalWidth, img.naturalHeight) : null
    if (size) {
      if (size.width) {
        img.style.width = `${size.width}px`
        img.style.height = 'auto'
      }
      // Over the legacy cap in the frame's styles: a big picture may use the width of the mail.
      img.style.setProperty('max-width', '100%', 'important')
    }
    const box = img.getBoundingClientRect()
    const width = fittedImageWidth(box.width, box.height, img.naturalWidth, img.naturalHeight)
    if (width) {
      img.style.setProperty('width', `${width}px`, 'important')
      img.style.setProperty('height', 'auto', 'important')
    }
  }
  if (img.complete && img.naturalWidth) fit()
  else img.addEventListener('load', fit, { once: true, signal })
}

/**
 * Cleaned mail HTML in its own sandboxed frame (helpers/emailFrame.js), sized to the mail so it reads as part of the thread.
 * Once the frame's page has loaded, pictures get their address: files that came with the mail (with the agent's login; one
 * over AUTO_IMAGE_BYTES waits for a click), and remote pictures only when `showRemote` is on (the page is then rebuilt with a
 * policy that lets them load). Tracking pixels (2 px or smaller) are removed in both cases. A picture that is not a link opens
 * at full size in a new tab when clicked. `legacy`: the mail was saved before the sender's layout was kept.
 * Used in: this file (EmailBody).
 */
function HtmlView({ html, attachments, showRemote, legacy }) {
  const { t } = useTranslation()
  const frameRef = useRef(null)
  const clean = useMemo(() => cleanForDisplay(html), [html])
  const page = useMemo(() => mailFrameDocument(clean, { showRemote, legacy }), [clean, showRemote, legacy])
  // Goes up each time the frame has loaded a page (the first one, and the rebuilt one after "Load images"), which runs the
  // effect below on that page.
  const [loads, setLoads] = useState(0)

  useEffect(() => {
    const frame = frameRef.current
    const doc = frame?.contentDocument
    const root = doc?.getElementById(MAIL_ROOT_ID)
    // Not loaded yet, or still the page from before "Load images".
    if (!root || root.dataset.remote !== (showRemote ? '1' : '0')) return undefined
    let alive = true
    const urls = []
    // Ends every listener put on the page below when this effect is cleaned up.
    const listeners = new AbortController()
    const { signal } = listeners

    // The frame is as tall as the mail, so the thread scrolls and the mail does not (a wide mail still scrolls sideways).
    let observer = null
    const resize = () => {
      const view = doc.defaultView
      if (!alive || !view || !doc.body) return
      const pageRoot = doc.documentElement
      pageRoot.style.overflowY = 'hidden'
      const height = mailFrameHeight(doc.body.getBoundingClientRect().height, view.innerHeight - pageRoot.clientHeight)
      if (!height) return
      if (frame.style.height !== `${height}px`) frame.style.height = `${height}px`
      // A mail over the limit scrolls inside its frame and is not measured again.
      if (height >= MAX_FRAME_HEIGHT) {
        pageRoot.style.overflowY = 'auto'
        observer?.disconnect()
      }
    }
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(resize)
      observer.observe(doc.body)
    }
    // A picture that finishes loading (or fails) changes the height too. "load" does not bubble, so it is caught on the way
    // down, and the frame is measured on the next paint: by then the picture has been given its final size (fitWhenLoaded).
    const resizeSoon = () => requestAnimationFrame(resize)
    doc.addEventListener('load', resizeSoon, { capture: true, signal })
    doc.addEventListener('error', resizeSoon, { capture: true, signal })

    const show = (img, url) => {
      img.src = url
      fitWhenLoaded(img, legacy, signal)
      // A picture that is not already a link opens at full size (the frame shows it no taller than 300 px).
      if (!img.closest('a')) {
        img.classList.add('can-open')
        img.addEventListener('click', () => window.open(url, '_blank', 'noopener,noreferrer'), { signal })
      }
    }

    for (const img of root.querySelectorAll('img')) {
      if (isTrackingPixel(img.getAttribute('width'), img.getAttribute('height'))) {
        img.remove()
        continue
      }
      const id = img.dataset.attachment
      const file = id && attachments.find((item) => item.id === id)
      if (file) {
        const load = () =>
          fetchFile(id, true)
            .then((blob) => {
              if (!alive || !PREVIEW_IMAGE.test(blob.type)) return
              const url = URL.createObjectURL(blob)
              urls.push(url)
              img.classList.remove('is-blocked', 'is-waiting')
              img.removeAttribute('title')
              show(img, url)
            })
            .catch(() => {})
        if (file.size > AUTO_IMAGE_BYTES) {
          // A large picture is not fetched by itself: it waits as a placeholder until the agent clicks it.
          img.removeAttribute('src')
          img.classList.add('is-blocked', 'is-waiting')
          img.alt = img.alt || file.filename
          img.title = t('email.imageTooLarge', { name: file.filename, size: formatBytes(file.size) })
          img.addEventListener(
            'click',
            (event) => {
              event.preventDefault()
              load()
            },
            { once: true, signal },
          )
          continue
        }
        load()
      } else if (img.dataset.remoteSrc) {
        if (showRemote) {
          img.classList.remove('is-blocked')
          img.referrerPolicy = 'no-referrer'
          // A picture the sender's server no longer serves falls back to the same quiet placeholder instead of a broken icon.
          img.addEventListener('error', () => img.classList.add('is-blocked', 'is-failed'), { once: true, signal })
          show(img, img.dataset.remoteSrc)
        } else {
          img.classList.add('is-blocked')
        }
      }
    }
    resize()
    return () => {
      alive = false
      observer?.disconnect()
      listeners.abort()
      urls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [loads, attachments, showRemote, legacy, t])

  return <iframe ref={frameRef} className="email-frame" title={t('email.content')} sandbox={FRAME_SANDBOX} srcDoc={page} onLoad={() => setLoads((count) => count + 1)} />
}

/**
 * The files that came with the mail (those shown inside the body are not listed again): type icon, name, size, then Open for a
 * PDF (in a new tab), Preview for a picture (below the row) and Download for everything. The name itself does the first of
 * those the file allows. A Word, Excel or other file cannot be drawn by a browser: it downloads and opens in its own program.
 * A file that was too big to keep is listed without buttons.
 * Used in: this file (EmailBody).
 */
function Attachments({ files }) {
  const { t } = useTranslation()
  // Picture previews already opened: { [file id]: object URL }.
  const [previews, setPreviews] = useState({})
  const [busy, setBusy] = useState(null)
  const previewsRef = useRef(previews)
  useEffect(() => {
    previewsRef.current = previews
  })
  useEffect(() => () => Object.values(previewsRef.current).forEach((url) => URL.revokeObjectURL(url)), [])

  const download = async (file) => {
    setBusy(file.id)
    try {
      const url = URL.createObjectURL(await fetchFile(file.id, false))
      const link = document.createElement('a')
      link.href = url
      link.download = file.filename
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
    } catch (error) {
      errorToast(error)
    } finally {
      setBusy(null)
    }
  }

  const openPdf = async (file) => {
    // The tab is opened inside the click itself, so no browser treats it as a pop-up, and is cut off from this page; the file
    // is shown in it once it has arrived.
    const tab = window.open('', '_blank')
    if (tab) tab.opener = null
    setBusy(file.id)
    try {
      const url = URL.createObjectURL(await fetchFile(file.id, true))
      if (tab) tab.location.replace(url)
      else window.open(url, '_blank', 'noopener,noreferrer')
      setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch (error) {
      tab?.close()
      errorToast(error)
    } finally {
      setBusy(null)
    }
  }

  const preview = async (file) => {
    if (previews[file.id]) {
      URL.revokeObjectURL(previews[file.id])
      setPreviews(({ [file.id]: _closed, ...rest }) => rest)
      return
    }
    setBusy(file.id)
    try {
      const url = URL.createObjectURL(await fetchFile(file.id, true))
      setPreviews((current) => ({ ...current, [file.id]: url }))
    } catch (error) {
      errorToast(error)
    } finally {
      setBusy(null)
    }
  }

  return (
    <ul className="email-files" aria-label={t('email.attachments')}>
      {files.map((file) => {
        const isPdf = !file.skipped && file.contentType === PREVIEW_PDF
        const isPicture = !file.skipped && PREVIEW_IMAGE.test(file.contentType)
        const Icon = fileIcon(file)
        // What a click on the name does: the most direct way to see this file.
        const open = isPdf ? openPdf : isPicture ? preview : download
        return (
          <li key={file.id} className="email-file">
            <div className="email-file-row">
              <Icon size={16} aria-hidden="true" className="email-file-icon" />
              {file.skipped ? (
                <span className="email-file-name">{file.filename}</span>
              ) : (
                <button type="button" className="email-file-name" disabled={busy === file.id} onClick={() => open(file)}>
                  {file.filename}
                </button>
              )}
              <span className="email-file-size">{formatBytes(file.size)}</span>
              {file.skipped ? (
                <span className="email-file-skipped">{t('email.tooLarge')}</span>
              ) : (
                <>
                  {isPdf && (
                    <button type="button" className="email-link-btn" disabled={busy === file.id} onClick={() => openPdf(file)}>
                      <Eye size={13} aria-hidden="true" /> {t('email.open')}
                    </button>
                  )}
                  {isPicture && (
                    <button type="button" className="email-link-btn" disabled={busy === file.id} onClick={() => preview(file)}>
                      <Eye size={13} aria-hidden="true" /> {previews[file.id] ? t('email.hidePreview') : t('email.preview')}
                    </button>
                  )}
                  <button type="button" className="email-link-btn" disabled={busy === file.id} onClick={() => download(file)}>
                    <Download size={13} aria-hidden="true" /> {t('email.download')}
                  </button>
                </>
              )}
            </div>
            {previews[file.id] && <img className="email-file-preview" src={previews[file.id]} alt={file.filename} />}
          </li>
        )
      })}
    </ul>
  )
}

/**
 * From / To / Cc / Bcc / Subject / date, shown when the agent opens "Details". Used in: this file (EmailBody).
 */
function Details({ mail, createdAt }) {
  const { t } = useTranslation()
  const rows = [
    ['from', mail.from?.address ? [person(mail.from)] : []],
    ['to', (mail.to ?? []).map(person)],
    ['cc', (mail.cc ?? []).map(person)],
    ['bcc', (mail.bcc ?? []).map(person)],
    ['subject', mail.subject ? [mail.subject] : []],
    ['date', [formatDateTime(createdAt)]],
  ].filter(([, values]) => values.length)
  return (
    <dl className="email-details">
      {rows.map(([key, values]) => (
        <div key={key}>
          <dt>{t(`email.${key}`)}</dt>
          <dd>{values.join(', ')}</dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * The email view of one message. `onAction(mode)` starts a reply ('reply' | 'replyAll' | 'forward'); it is omitted when the user
 * cannot answer customers (admins), which hides the buttons.
 * Used in: pages/admin/inbox/ConversationThread.jsx.
 */
export default function EmailBody({ message, onAction }) {
  const { t } = useTranslation()
  const [showDetails, setShowDetails] = useState(false)
  const [showQuoted, setShowQuoted] = useState(false)
  const senderAddress = message.mail?.from?.address
  // Starts on for a sender the agent chose to always trust (this browser only); everyone else needs the click.
  const [showRemote, setShowRemote] = useState(() => isTrustedSender(senderAddress))
  const attachments = message.attachments ?? NO_FILES
  const shownHtml = `${message.html ?? ''}${message.quotedHtml ?? ''}`
  // Listed under the mail: every file the body does not show as a picture. That includes a file an older mail marked "inline"
  // without showing it (a PDF from Apple Mail), which used to be hidden.
  const listed = attachments.filter((file) => !file.inline || !shownHtml.includes(`data-attachment="${file.id}"`))
  const hasRemote = /data-remote-src=/.test(shownHtml)
  // Mails saved before the sender's layout was kept have no htmlVersion (chatbot-server: helpers/emailHtml.js HTML_VERSION).
  const legacy = !(message.htmlVersion >= 2)
  const hasQuote = Boolean(message.quotedHtml || message.quotedText)
  const { body, signature } = useMemo(() => splitSignature(message.text), [message.text])
  const incoming = message.sender === 'contact'

  return (
    <div className="email-body">
      {message.mail && (
        <div className="email-head">
          <button type="button" className="email-link-btn" aria-expanded={showDetails} onClick={() => setShowDetails((open) => !open)}>
            {showDetails ? <ChevronUp size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
            {showDetails ? t('email.hideDetails') : t('email.details')}
          </button>
          {showDetails && <Details mail={message.mail} createdAt={message.createdAt} />}
        </div>
      )}

      {hasRemote && !showRemote && (
        <div className="email-notice" role="status">
          <ImageOff size={14} aria-hidden="true" />
          <span>{t('email.imagesBlocked')}</span>
          <button type="button" className="email-link-btn" onClick={() => setShowRemote(true)}>
            {t('email.loadImages')}
          </button>
          {senderAddress && (
            <button
              type="button"
              className="email-link-btn"
              onClick={() => {
                trustSender(senderAddress)
                setShowRemote(true)
              }}
            >
              {t('email.alwaysLoad')}
            </button>
          )}
        </div>
      )}

      {message.html ? (
        <HtmlView html={message.html} attachments={attachments} showRemote={showRemote} legacy={legacy} />
      ) : (
        <>
          <MessageText text={body} />
          {signature && <MessageText text={`-- \n${signature}`} />}
        </>
      )}

      {hasQuote && (
        <>
          <button type="button" className="email-quote-toggle" aria-expanded={showQuoted} onClick={() => setShowQuoted((open) => !open)} title={showQuoted ? t('email.hideQuoted') : t('email.showQuoted')}>
            •••
          </button>
          {showQuoted &&
            (message.quotedHtml ? (
              <div className="email-quoted">
                <HtmlView html={message.quotedHtml} attachments={attachments} showRemote={showRemote} legacy={legacy} />
              </div>
            ) : (
              <div className="email-quoted">
                <MessageText text={message.quotedText} />
              </div>
            ))}
        </>
      )}

      {listed.length > 0 && <Attachments files={listed} />}

      {incoming && onAction && (
        <div className="email-actions">
          <button type="button" className="email-link-btn" onClick={() => onAction('reply')}>
            <Reply size={13} aria-hidden="true" /> {t('email.reply')}
          </button>
          <button type="button" className="email-link-btn" onClick={() => onAction('replyAll')}>
            <ReplyAll size={13} aria-hidden="true" /> {t('email.replyAll')}
          </button>
          <button type="button" className="email-link-btn" onClick={() => onAction('forward')}>
            <Forward size={13} aria-hidden="true" /> {t('email.forward')}
          </button>
        </div>
      )}
    </div>
  )
}
