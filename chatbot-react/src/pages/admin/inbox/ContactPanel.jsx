// Right column of the inbox: one scrolling profile panel (banner card with the contact and call / WhatsApp / email buttons, then
// conversation info, contact details, tags, private notes and previous threads). Docked on desktop, a drawer on smaller screens.
// Styled by ./conversations.css (.inbox-contact, .inbox-contact-section, .tag-editor ...).
// Rendered by pages/admin/inbox/Conversations.jsx when a conversation is open.
import { useEffect, useState } from 'react'
import { Building2, Mail, MapPin, MessageCircle, Phone, Star, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import Avatar from 'components/shared/Avatar/Avatar'
import ChannelIcon from 'components/shared/ChannelIcon/ChannelIcon'
import { useAsyncAction } from 'helpers/asyncAction'
import { contactHandle } from 'helpers/contactLabel'
import { relativeTime } from 'helpers/formatTime'
import { ADMIN_ROLE, normalizeRole } from 'routes/url'
import { selectKnownTags } from 'store/slices/conversationSlice'
import { fetchContactHistory } from 'store/thunks/contactThunk'
import { setConversationLabels } from 'store/thunks/conversationThunk'
import { warningToast } from 'utils/toastMessage'

// Badge color class per conversation status. Used in: this file (Status badge).
const STATUS_BADGE = { open: 'badge-blue', pending: 'badge-amber', resolved: 'badge-green' }
// Tag rules (must match backend constant.conversationTags and the tag pattern in helpers/validation.js).
const MAX_TAGS = 10
const TAG_PATTERN = /^[\p{L}\p{N} _-]{1,30}$/u

/**
 * Editable tag list for one conversation: remove with ×, add by typing and pressing Enter (suggestions come from
 * tags already used in the inbox). Saves through POST conversations/labels.
 * Used in: this file (ContactPanel "Conversation tags" section).
 */
function TagEditor({ conversation }) {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const knownTags = useSelector(selectKnownTags)
  const [value, setValue] = useState('')
  const labels = conversation.labels

  // Saves the tag list (one save at a time; `saving` disables the editor). Resolves true once saved; a failure is toasted.
  const [save, saving] = useAsyncAction(async (next) => {
    await dispatch(setConversationLabels({ conversationId: conversation.id, labels: next })).unwrap()
    return true
  })

  const add = async () => {
    const tag = value.trim().toLowerCase()
    if (!tag) return
    if (!TAG_PATTERN.test(tag)) return warningToast(t('tags.invalid'))
    if (labels.includes(tag)) return setValue('')
    if (labels.length >= MAX_TAGS) return warningToast(t('tags.tooMany', { max: MAX_TAGS }))
    if (await save([...labels, tag])) setValue('')
  }

  const listId = `tag-suggestions-${conversation.id}`
  return (
    <div className="tag-editor">
      <div className="inbox-item-labels">
        {labels.length === 0 && <span className="text-sm muted">{t('tags.noneYet')}</span>}
        {labels.map((label) => (
          <span key={label} className="badge badge-blue tag-chip">
            {label}
            <button type="button" aria-label={t('tags.remove', { tag: label })} disabled={saving} onClick={() => save(labels.filter((item) => item !== label))}>
              <X size={11} />
            </button>
          </span>
        ))}
      </div>
      {labels.length < MAX_TAGS && (
        <input
          className="input tag-editor-input"
          value={value}
          list={listId}
          maxLength={30}
          disabled={saving}
          placeholder={t('tags.addPlaceholder')}
          aria-label={t('tags.addLabel')}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              add()
            }
          }}
        />
      )}
      <datalist id={listId}>
        {knownTags
          .filter((tag) => !labels.includes(tag))
          .map((tag) => (
            <option key={tag} value={tag} />
          ))}
      </datalist>
    </div>
  )
}

/**
 * Five small stars, `score` of them filled.
 * Used in: this file ("Customer rating" row).
 */
function Stars({ score }) {
  const { t } = useTranslation()
  return (
    <span className="rating-stars" aria-label={t('rating.outOf5', { score })}>
      {[1, 2, 3, 4, 5].map((value) => (
        <Star key={value} size={13} className={value <= score ? 'is-on' : ''} />
      ))}
    </span>
  )
}

/**
 * Read-only side panel for the open `conversation` and its contact.
 * Used in: pages/admin/inbox/Conversations.jsx (rendered only when `active` exists).
 */
export default function ContactPanel({ conversation, onClose = null }) {
  const { t } = useTranslation()
  const { contact } = conversation
  const dispatch = useDispatch()
  // Contact history needs the backend's contact:manage permission, which only admins have (agents would get a 403).
  const canSeeHistory = useSelector((state) => normalizeRole(state.auth.user?.role) === ADMIN_ROLE)
  // This contact's conversations (POST contacts/history), loaded from the server because the inbox list only holds a page.
  const [historyItems, setHistoryItems] = useState([])
  useEffect(() => {
    if (!canSeeHistory) return undefined
    let active = true
    const request = dispatch(fetchContactHistory(contact.id))
    request
      .unwrap()
      .then((items) => {
        if (active) setHistoryItems(items)
      })
      .catch(() => {})
    return () => {
      active = false
      request.abort()
    }
  }, [dispatch, contact.id, canSeeHistory])
  // Other conversations with the same contact. Used in: "Previous conversations" section.
  const history = historyItems.filter((item) => item.id !== conversation.id)
  const contactTags = contact.labels ?? []

  // Quick actions that only exist when the contact has what they need: a phone number to call or message on WhatsApp, an
  // email to write to. They open the phone / chat / mail app; nothing is sent from here.
  const phoneDigits = (contact.phone ?? '').replace(/\D/g, '')
  const actions = [
    phoneDigits.length >= 7 && { id: 'call', Icon: Phone, label: t('contactPanel.call'), href: `tel:${contact.phone.replace(/[^\d+]/g, '')}` },
    phoneDigits.length >= 8 && { id: 'whatsapp', Icon: MessageCircle, label: t('channels.whatsapp'), href: `https://wa.me/${phoneDigits}`, external: true },
    contact.email && { id: 'email', Icon: Mail, label: t('channels.email'), href: `mailto:${encodeURIComponent(contact.email)}` },
  ].filter(Boolean)
  // Contact detail rows that have a value (an empty row would only be an icon).
  const details = [
    { id: 'handle', Icon: Mail, value: contactHandle(contact) },
    { id: 'phone', Icon: Phone, value: contact.phone },
    { id: 'city', Icon: MapPin, value: contact.city },
    { id: 'company', Icon: Building2, value: contact.company },
  ].filter((row) => row.value)
  const assignee = conversation.assignee === 'me' ? t('common.you') : (conversation.assignee ?? t('inbox.tabs.unassigned'))
  const place = [contact.city, contact.company].filter(Boolean).join(' · ')

  return (
    <aside className="inbox-contact" aria-label={t('contactPanel.label')}>
      {/* Section: profile card – banner, close button, avatar, name, place, channel and quick actions */}
      <div className="inbox-contact-card">
        <div className="inbox-contact-banner" aria-hidden="true" />
        <div className="inbox-contact-bar">
          <h2>{t('contactPanel.label')}</h2>
          {onClose && (
            <button type="button" className="icon-btn" aria-label={t('inbox.hideContact')} title={t('inbox.hideContact')} onClick={onClose}>
              <X size={16} />
            </button>
          )}
        </div>
        <div className="inbox-contact-profile">
          <Avatar name={contact.name} size="lg" />
          <strong>{contact.name}</strong>
          {place && (
            <span className="inbox-contact-place">
              <MapPin size={13} /> {place}
            </span>
          )}
          <ChannelIcon inbox={conversation.inbox} withLabel />
        </div>
        {actions.length > 0 && (
          <div className="inbox-contact-actions">
            {actions.map(({ id, Icon, label, href, external }) => (
              <a key={id} className="inbox-contact-action" href={href} {...(external && { target: '_blank', rel: 'noopener noreferrer' })}>
                <Icon size={16} aria-hidden="true" />
                <span>{label}</span>
              </a>
            ))}
          </div>
        )}
      </div>

      <div className="inbox-contact-body">
        {/* Section: conversation status, inbox, assignee, start time, rating */}
        <div className="inbox-contact-section">
          <h3>{t('contactPanel.conversation')}</h3>
          <dl>
            <dt>{t('contactPanel.status')}</dt>
            <dd>
              <span className={`badge ${STATUS_BADGE[conversation.status]}`}>
                {t(`status.${conversation.status}`, { defaultValue: conversation.status })}
              </span>
            </dd>
            <dt>{t('admin.nav.inbox')}</dt>
            <dd>{t(`channels.${conversation.inbox?.toLowerCase()}`, { defaultValue: conversation.inbox })}</dd>
            <dt>{t('contactPanel.assignee')}</dt>
            <dd>{assignee}</dd>
            <dt>{t('contactPanel.started')}</dt>
            <dd>{relativeTime(conversation.firstMessage?.createdAt ?? conversation.createdAt)}</dd>
            {conversation.rating && (
              <>
                <dt>{t('rating.customer')}</dt>
                <dd>
                  <Stars score={conversation.rating.score} />
                </dd>
              </>
            )}
          </dl>
          {conversation.rating?.comment && <p className="text-sm rating-comment">“{conversation.rating.comment}”</p>}
        </div>

        {/* Section: contact details */}
        {details.length > 0 && (
          <div className="inbox-contact-section">
            <h3>{t('contactPanel.tabContact')}</h3>
            <ul className="inbox-contact-details">
              {details.map(({ id, Icon, value }) => (
                <li key={id}>
                  <Icon size={15} /> <span>{value}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Section: contact tags (from the Contact record) */}
        <div className="inbox-contact-section">
          <h3>{t('tags.title')}</h3>
          <div className="inbox-item-labels">
            {contactTags.length === 0 && <span className="text-sm muted">{t('tags.none')}</span>}
            {contactTags.map((label) => (
              <span key={label} className="badge badge-blue tag-dot">
                {label}
              </span>
            ))}
          </div>
        </div>

        {/* Section: editable conversation tags */}
        <div className="inbox-contact-section">
          <h3>{t('tags.conversationTags')}</h3>
          <TagEditor conversation={conversation} />
        </div>

        {/* Section: private notes stored on the contact */}
        <div className="inbox-contact-section">
          <h3>{t('contactPanel.notes')}</h3>
          <p className="text-sm">{contact.notes?.trim() || t('contactPanel.noNotes')}</p>
        </div>

        {/* Section: previous conversations (first message of each). Admins only: agents cannot load the history. */}
        {canSeeHistory && (
          <div className="inbox-contact-section">
            <h3>{t('contactPanel.previous')}</h3>
            {history.length === 0 ? (
              <span className="text-sm muted">{t('contactPanel.firstConversation')}</span>
            ) : (
              history.map((item) => (
                <p key={item.id} className="text-sm">
                  {item.firstText || item.preview}
                </p>
              ))
            )}
          </div>
        )}
      </div>
    </aside>
  )
}
