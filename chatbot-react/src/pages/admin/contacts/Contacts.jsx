// Contacts page: searchable table of customers, a detail drawer (details, tags, notes, history)
// and a create/edit modal.
// Styled by ./contacts.css (+ shared table/toolbar styles).
// Rendered by src/routes/index.jsx at urls.contacts ('/admin/contacts') inside AdminLayout.
import { useEffect, useRef, useState } from 'react'
import { Building2, Mail, MapPin, MessageSquare, Phone, Plus, Search, StickyNote, Tag, Upload, Users, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import Avatar from 'components/shared/Avatar/Avatar'
import { useConfirmation } from 'components/shared/ConfirmationModal/useConfirmation'
import Loader from 'components/shared/Loader/Loader'
import { useLatestRequest } from 'helpers/asyncAction'
import useAutoRefresh from 'helpers/autoRefresh'
import { contactHandle } from 'helpers/contactLabel'
import { relativeTime } from 'helpers/formatTime'
import { clearContactHistory, setContactSearch } from 'store/slices/contactSlice'
import { deleteContact, fetchContactHistory, fetchContacts, PAGE_SIZE } from 'store/thunks/contactThunk'
import ContactFormModal from './ContactFormModal'
import ContactImportModal from './ContactImportModal'
import './contacts.css'

// Wait after the last keystroke in the search box before asking the server. Used in: this file (search effect).
const SEARCH_DELAY_MS = 250

// Badge color class per conversation status. Used in: this file (history list).
const STATUS_BADGE = { open: 'badge-blue', pending: 'badge-amber', resolved: 'badge-green' }

/**
 * Contacts page component: loads contacts, filters them by search, shows a drawer for the clicked row.
 * Used in: routes/index.jsx (lazy-loaded route for urls.contacts).
 */
export default function Contacts() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Contact slice state: load status, search text, history and the loaded contacts (the server already filtered them by
  // the search text and sends them a page at a time).
  const { status, search, contacts, total, hasMore, loadingMore, listSearch, history, historyStatus, deleting } = useSelector(
    (store) => store.contact,
  )
  // The delete dialog (components/shared/ConfirmationModal).
  const { confirmDelete, dialog } = useConfirmation()
  // Id of the row clicked to open the detail drawer (null = drawer closed).
  const [selectedId, setSelectedId] = useState(null)
  // Contact being edited in the modal (null = create mode); undefined means modal closed.
  const [editing, setEditing] = useState(undefined)
  // Whether the bulk upload dialog (ContactImportModal.jsx) is open.
  const [importing, setImporting] = useState(false)
  // Full contact object for the drawer.
  const selected = contacts.find((contact) => contact.id === selectedId)

  // A newer search cancels the list request still on its way (the store keeps the list, so leaving does not cancel it);
  // opening another contact, or leaving the page, cancels the history request of the previous one.
  const loadList = useLatestRequest({ abortOnUnmount: false })
  const loadHistory = useLatestRequest()

  // First visit (status 'idle'): load the first page. After that, a changed search text loads the matching first page
  // from the server a moment after the last keystroke -> GET pathObj.CONTACT_LIST ('contacts/list').
  useEffect(() => {
    if (status === 'idle') {
      loadList(fetchContacts())
      return undefined
    }
    if (search.trim() === listSearch) return undefined
    const timer = setTimeout(() => loadList(fetchContacts()), SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [loadList, status, search, listSearch])

  // Keeps the list current: the first page is read again quietly when the page opens (the store still holds the list of the last
  // visit), every 30 seconds and when the tab returns. Skipped while a search is typing, extra pages are loaded (they would be cut
  // back to the first page) or a drawer / dialog is open.
  useAutoRefresh(() => {
    const busy = selectedId || editing !== undefined || importing || loadingMore
    if (status === 'idle' || busy || search.trim() !== listSearch || contacts.length > PAGE_SIZE) return
    loadList(fetchContacts({ quiet: true }))
  })
  const openedRead = useRef(false)
  useEffect(() => {
    if (openedRead.current) return
    openedRead.current = true
    if (status === 'succeeded') loadList(fetchContacts({ quiet: true }))
  }, [loadList, status])

  // Load conversation history whenever the selected contact changes.
  useEffect(() => {
    if (!selectedId) {
      dispatch(clearContactHistory())
      return
    }
    loadHistory(fetchContactHistory(selectedId))
  }, [dispatch, loadHistory, selectedId])

  /**
   * Closes the drawer and clears history. Used in: this file (close button and after delete).
   */
  const closeDrawer = () => setSelectedId(null)

  /**
   * Opens the delete dialog for the selected contact: it names the contact and, once their history is loaded, how many conversations
   * and messages are deleted with them (then their name has to be typed). Used in: this file (drawer Delete button).
   */
  const onDelete = () => {
    if (!selected) return
    const conversations = historyStatus === 'succeeded' ? history.length : 0
    const messages = history.reduce((sum, item) => sum + (item.messageCount ?? 0), 0)
    confirmDelete({
      recordType: t('contacts.record'),
      recordName: selected.name,
      impacts: [
        ...(conversations ? [{ label: t('contacts.conversationNoun', { count: conversations }), count: conversations }] : []),
        ...(messages ? [{ label: t('contacts.messageNoun', { count: messages }), count: messages }] : []),
      ],
      consequences: [t('contacts.deleteConsequence')],
      requireText: conversations ? selected.name : '',
      confirmLabel: t('contacts.deleteConfirm'),
      onConfirm: async () => {
        await dispatch(deleteContact(selected.id)).unwrap()
        closeDrawer()
      },
      successMessage: t('contacts.deleted', { name: selected.name }),
    })
  }

  return (
    <div className="page">
      {/* Section: page header with "Add contact" button */}
      <div className="page-header">
        <div>
          <h1>{t('admin.nav.contacts')}</h1>
          <p>{t('contacts.subtitle', { count: total })}</p>
        </div>
        <div className="btn-row">
          <button type="button" className="btn btn-outline" onClick={() => setImporting(true)}>
            <Upload size={16} /> {t('contactImport.button')}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setEditing(null)}>
            <Plus size={16} /> {t('contacts.add')}
          </button>
        </div>
      </div>

      <div className={selected ? 'contacts-layout has-drawer' : 'contacts-layout'}>
        {/* Section: search toolbar + contacts table */}
        <div className="card table-card">
          <div className="toolbar">
            <div className="input-icon">
              <Search />
              <input
                className="input"
                value={search}
                onChange={(event) => dispatch(setContactSearch(event.target.value))}
                placeholder={t('contacts.searchPlaceholder')}
                aria-label={t('contacts.searchLabel')}
              />
            </div>
          </div>

          {status === 'loading' ? (
            <div className="lazy-loader">
              <Loader label={t('contacts.loading')} />
            </div>
          ) : contacts.length === 0 ? (
            <div className="empty-state">
              <Users />
              <strong>{search.trim() ? t('contacts.noMatch', { search: search.trim() }) : t('contacts.empty')}</strong>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('common.name')}</th>
                    <th className="hide-xs">{t('contacts.company')}</th>
                    <th className="hide-sm">{t('contacts.phone')}</th>
                    <th className="hide-sm">{t('contacts.location')}</th>
                    <th>{t('contacts.lastActivity')}</th>
                  </tr>
                </thead>
                <tbody>
                  {contacts.map((contact) => (
                    <tr
                      key={contact.id}
                      className={contact.id === selectedId ? 'is-clickable is-selected' : 'is-clickable'}
                      onClick={() => setSelectedId(contact.id)}
                    >
                      <td>
                        <div className="cell-user">
                          <Avatar name={contact.name} size="sm" />
                          <div>
                            <strong>{contact.name}</strong>
                            {contact.unsubscribedAt && <span className="badge">{t('contacts.unsubscribed')}</span>}
                            <span>{contactHandle(contact)}</span>
                          </div>
                        </div>
                      </td>
                      <td className="hide-xs">{contact.company || '—'}</td>
                      <td className="hide-sm nowrap">{contact.phone || '—'}</td>
                      <td className="hide-sm">{contact.city || '—'}</td>
                      <td className="muted nowrap">{relativeTime(contact.lastActivity)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {hasMore && (
                <button type="button" className="btn btn-outline btn-sm contacts-load-more" disabled={loadingMore} onClick={() => dispatch(fetchContacts({ append: true }))}>
                  {loadingMore ? t('common.loading') : t('contacts.loadMore')}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Section: detail drawer — customer details, tags, private notes, conversation history */}
        {selected && (
          <aside className="card contact-drawer">
            <button type="button" className="icon-btn contact-drawer-close" aria-label={t('common.close')} onClick={closeDrawer}>
              <X size={18} />
            </button>
            <Avatar name={selected.name} size="lg" />
            <h2>{selected.name}</h2>
            <span className="muted text-sm">{selected.company || '—'}</span>

            <ul className="contact-drawer-details">
              <li>
                <Mail size={15} /> {contactHandle(selected)}
              </li>
              {selected.phone && (
                <li>
                  <Phone size={15} /> {selected.phone}
                </li>
              )}
              {selected.city && (
                <li>
                  <MapPin size={15} /> {selected.city}
                </li>
              )}
              {selected.company && (
                <li>
                  <Building2 size={15} /> {selected.company}
                </li>
              )}
            </ul>

            <div className="contact-drawer-section">
              <h3>
                <Tag size={14} /> {t('tags.title')}
              </h3>
              <div className="contact-drawer-labels">
                {(selected.labels ?? []).length === 0 && <span className="text-sm muted">{t('tags.none')}</span>}
                {(selected.labels ?? []).map((label) => (
                  <span key={label} className="badge badge-blue tag-dot">
                    {label}
                  </span>
                ))}
              </div>
            </div>

            <div className="contact-drawer-section">
              <h3>
                <StickyNote size={14} /> {t('contactPanel.notes')}
              </h3>
              <p className="contact-drawer-notes">{selected.notes?.trim() || t('contactPanel.noNotes')}</p>
            </div>

            <div className="contact-drawer-section">
              <h3>
                <MessageSquare size={14} /> {t('contacts.history')}
              </h3>
              {historyStatus === 'loading' ? (
                <span className="text-sm muted">{t('common.loading')}</span>
              ) : history.length === 0 ? (
                <span className="text-sm muted">{t('contacts.noHistory')}</span>
              ) : (
                <ul className="contact-history-list">
                  {history.map((item) => (
                    <li key={item.id}>
                      <div className="contact-history-meta">
                        <span className={`badge ${STATUS_BADGE[item.status] ?? 'badge-blue'}`}>
                          {t(`status.${item.status}`, { defaultValue: item.status })}
                        </span>
                        <span className="muted text-sm">{t(`channels.${item.inbox?.toLowerCase()}`, { defaultValue: item.inbox })}</span>
                        <span className="muted text-sm nowrap">{relativeTime(item.lastMessageAt)}</span>
                      </div>
                      <p className="contact-history-preview">{item.preview}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="contact-drawer-actions">
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setEditing(selected)}>
                {t('common.edit')}
              </button>
              <button type="button" className="btn btn-danger btn-sm" onClick={onDelete} disabled={deleting}>
                {t('common.delete')}
              </button>
            </div>
          </aside>
        )}
      </div>

      {/* Section: create/edit modal (ContactFormModal.jsx). `editing === undefined` means closed. */}
      {editing !== undefined && <ContactFormModal contact={editing} onClose={() => setEditing(undefined)} />}

      {/* Section: bulk upload of an Excel / CSV file; the list is reloaded so the new contacts show up */}
      {importing && <ContactImportModal onImported={() => loadList(fetchContacts())} onClose={() => setImporting(false)} />}
      {dialog}
    </div>
  )
}
