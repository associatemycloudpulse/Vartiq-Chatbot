// Body of an email message in the thread: the mail's HTML (cleaned twice, nothing loads by itself), "Load images" for remote
// pictures, the quoted earlier mails folded away, the sender's signature toned down, expandable From / To / Cc / Bcc / Subject,
// the attached files with preview and download, and the Reply / Reply all / Forward buttons.
// Styled by ./emailBody.css. Rendered by pages/admin/inbox/ConversationThread.jsx for a message that came by email.
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Download, Eye, Forward, ImageOff, Paperclip, Reply, ReplyAll } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import MessageText from 'components/shared/MessageText/MessageText'
import './emailBody.css'
import { AUTO_IMAGE_BYTES, cleanForDisplay, fittedImageWidth, formatBytes, hasOwnSize, isSpacerImage, isTrackingPixel, isTrustedSender, mailImageSize, splitSignature, trustSender } from 'helpers/emailView'
import { formatDateTime } from 'helpers/formatTime'
import { pathObj } from 'services/apiPath'
import { apiDownload } from 'services/httpServices'
import { errorToast } from 'utils/toastMessage'

// Types shown as a picture / in a tab when previewed (the server only serves these inline). Used in: this file (Attachments).
const PREVIEW_IMAGE = /^image\/(png|jpe?g|gif|webp|avif|bmp)$/
const PREVIEW_PDF = 'application/pdf'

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
 * Sizes a picture once it has loaded (now if it already is): a stretched spacer is removed, a picture the sender gave no size gets a sensible
 * one (see mailImageSize), and a picture squeezed by the caps in emailBody.css (max-width: 100%, max-height: 300px) is narrowed to its own
 * proportions (see fittedImageWidth). A picture is only ever made smaller. Used in: this file (HtmlView).
 */
function fitWhenLoaded(img) {
  const sized = hasOwnSize(img)
  const fit = () => {
    if (isSpacerImage(img.naturalWidth, img.naturalHeight)) {
      img.remove()
      return
    }
    const size = sized ? null : mailImageSize(img.naturalWidth, img.naturalHeight)
    if (size) {
      if (size.width) {
        img.style.width = `${size.width}px`
        img.style.height = 'auto'
      }
      // Over the fallback cap in emailBody.css: a big picture may use the width of the mail.
      img.style.maxWidth = '100%'
    }
    const box = img.getBoundingClientRect()
    const width = fittedImageWidth(box.width, box.height, img.naturalWidth, img.naturalHeight)
    if (width) {
      img.style.width = `${width}px`
      img.style.height = 'auto'
    }
  }
  if (img.complete && img.naturalWidth) fit()
  else img.addEventListener('load', fit, { once: true })
}

/**
 * Cleaned mail HTML. After it is drawn, pictures get their address: files that came with the mail (up to AUTO_IMAGE_BYTES, with
 * the agent's login), and remote pictures only when `showRemote` is on. Tracking pixels (2 px or smaller) are removed in both cases.
 * Used in: this file (EmailBody).
 */
function HtmlView({ html, attachments, showRemote }) {
  const { t } = useTranslation()
  const ref = useRef(null)
  const clean = useMemo(() => cleanForDisplay(html), [html])

  useEffect(() => {
    const root = ref.current
    if (!root) return undefined
    let alive = true
    const urls = []
    for (const img of root.querySelectorAll('img')) {
      if (isTrackingPixel(img.getAttribute('width'), img.getAttribute('height'))) {
        img.remove()
        continue
      }
      const id = img.dataset.attachment
      const file = id && attachments.find((item) => item.id === id)
      if (file) {
        if (file.size > AUTO_IMAGE_BYTES) {
          img.classList.add('is-blocked')
          img.alt = img.alt || file.filename
          img.title = t('email.imageTooLarge', { name: file.filename, size: formatBytes(file.size) })
          continue
        }
        fetchFile(id, true)
          .then((blob) => {
            if (!alive || !PREVIEW_IMAGE.test(blob.type)) return
            const url = URL.createObjectURL(blob)
            urls.push(url)
            img.src = url
            fitWhenLoaded(img)
          })
          .catch(() => {})
      } else if (img.dataset.remoteSrc) {
        if (showRemote) {
          img.classList.remove('is-blocked')
          img.referrerPolicy = 'no-referrer'
          img.loading = 'lazy'
          // A picture the sender's server no longer serves falls back to the same quiet placeholder instead of a broken icon.
          img.addEventListener('error', () => img.classList.add('is-blocked', 'is-failed'), { once: true })
          img.src = img.dataset.remoteSrc
          fitWhenLoaded(img)
        } else {
          img.classList.add('is-blocked')
        }
      }
    }
    return () => {
      alive = false
      urls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [clean, attachments, showRemote, t])

  return <div className="email-html" ref={ref} dangerouslySetInnerHTML={{ __html: clean }} />
}

/**
 * The files that came with the mail (those shown inside the body are not listed again): name, size, Preview for pictures and
 * PDF, Download for everything. A file that was too big to keep is listed without buttons.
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

  const preview = async (file) => {
    if (previews[file.id]) {
      URL.revokeObjectURL(previews[file.id])
      setPreviews(({ [file.id]: _closed, ...rest }) => rest)
      return
    }
    setBusy(file.id)
    try {
      const blob = await fetchFile(file.id, true)
      const url = URL.createObjectURL(blob)
      if (blob.type === PREVIEW_PDF) {
        window.open(url, '_blank', 'noopener,noreferrer')
        setTimeout(() => URL.revokeObjectURL(url), 60000)
      } else {
        setPreviews((current) => ({ ...current, [file.id]: url }))
      }
    } catch (error) {
      errorToast(error)
    } finally {
      setBusy(null)
    }
  }

  return (
    <ul className="email-files" aria-label={t('email.attachments')}>
      {files.map((file) => {
        const canPreview = !file.skipped && (PREVIEW_IMAGE.test(file.contentType) || file.contentType === PREVIEW_PDF)
        return (
          <li key={file.id} className="email-file">
            <div className="email-file-row">
              <Paperclip size={14} aria-hidden="true" />
              <span className="email-file-name">{file.filename}</span>
              <span className="email-file-size">{formatBytes(file.size)}</span>
              {file.skipped ? (
                <span className="email-file-skipped">{t('email.tooLarge')}</span>
              ) : (
                <>
                  {canPreview && (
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
  const attachments = message.attachments ?? []
  const listed = attachments.filter((file) => !file.inline)
  const hasRemote = /data-remote-src=/.test(`${message.html ?? ''}${message.quotedHtml ?? ''}`)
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
        <HtmlView html={message.html} attachments={attachments} showRemote={showRemote} />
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
                <HtmlView html={message.quotedHtml} attachments={attachments} showRemote={showRemote} />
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
