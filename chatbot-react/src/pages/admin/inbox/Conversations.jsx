// Conversations (inbox) page: three-column layout of conversation list, message thread and contact panel.
// Styled by ./conversations.css (also styles ConversationList, ConversationThread and ContactPanel).
// Rendered by src/routes/index.jsx at urls.conversations ('/admin/inbox') inside AdminLayout.
import { useEffect, useState } from 'react'
import { PanelRightClose, PanelRightOpen, RotateCcw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import Loader from 'components/shared/Loader/Loader'
import { selectActiveConversation, setActiveConversation } from 'store/slices/conversationSlice'
import { markConversationRead } from 'store/thunks/conversationThunk'
import ContactPanel from './ContactPanel'
import ConversationList from './ConversationList'
import ConversationThread from './ConversationThread'
import PanelResizer from './PanelResizer'
import { CONTACT_WIDTH, LIST_WIDTH, useInboxLayout } from './useInboxLayout'
import './conversations.css'

/**
 * Inbox page component. The first page of conversations is fetched by layouts/AdminLayout.jsx (fetchConversations),
 * so this page only shows a loader until it arrives, then wires the list, thread and contact panel together.
 * The list loads further pages and re-filters on the server; the thread loads its own messages.
 * Used in: routes/index.jsx (lazy-loaded route for urls.conversations).
 */
// True while the window is at most 1200px wide: the contact panel is then a drawer (see conversations.css) closed by default.
const NARROW_QUERY = '(max-width: 1200px)'
function useNarrow() {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia(NARROW_QUERY).matches)
  useEffect(() => {
    const query = window.matchMedia(NARROW_QUERY)
    const update = () => setNarrow(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return narrow
}

export default function Conversations() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Load status of the conversation list (store/slices/conversationSlice.js).
  const status = useSelector((store) => store.conversation.status)
  // True once at least one conversation is in the store.
  const hasConversations = useSelector((store) => store.conversation.conversations.length > 0)
  // Currently open conversation (selectActiveConversation selector in conversationSlice.js).
  const active = useSelector(selectActiveConversation)
  // Mobile only: true shows the thread instead of the list (adds .is-thread-open).
  const [showThread, setShowThread] = useState(false)
  // Widths of the list and contact panels, the collapsed contact panel and the drag state (useInboxLayout.js).
  const panels = useInboxLayout()
  const narrow = useNarrow()
  // Narrow screens: whether the contact drawer is open (reset to closed when another conversation opens).
  const [drawerOpen, setDrawerOpen] = useState(false)
  const { layout, attachBox, style: boxStyle } = panels
  const activeId = active?.id
  const activeUnread = active?.unread ?? 0

  // A customer message that arrives live in the open conversation is read immediately.
  useEffect(() => {
    if (activeId && activeUnread > 0) dispatch(markConversationRead(activeId))
  }, [dispatch, activeId, activeUnread])

  // Show a full-page loader while the first fetch is pending.
  if (!hasConversations && (status === 'idle' || status === 'loading')) {
    return (
      <div className="lazy-loader">
        <Loader label={t('inbox.loading')} />
      </div>
    )
  }


  const openConversation = (conversation) => {
    dispatch(setActiveConversation(conversation.id))
    setShowThread(true)
  }

  // Contact panel (and its drag handle) show only for an open conversation, unless the agent collapsed them.
  const contactOpen = narrow ? drawerOpen : !layout.collapsed
  const toggleContact = narrow ? () => setDrawerOpen((open) => !open) : panels.toggleContact
  const contactShown = Boolean(active) && contactOpen
  const className = ['inbox', showThread && 'is-thread-open', panels.resizing && 'is-resizing', !contactShown && 'is-contact-hidden']
    .filter(Boolean)
    .join(' ')

  // Buttons at the end of the thread header. Wide screens: the panel closes with its own X, so only "reset layout" is here (it also
  // brings a closed panel back). Narrow screens: one button opens / closes the contact drawer.
  const layoutTools = narrow ? (
    <button
      type="button"
      className="icon-btn inbox-layout-btn"
      aria-label={t(contactOpen ? 'inbox.hideContact' : 'inbox.showContact')}
      aria-pressed={contactOpen}
      title={t(contactOpen ? 'inbox.hideContact' : 'inbox.showContact')}
      onClick={toggleContact}
    >
      {contactOpen ? <PanelRightClose size={18} /> : <PanelRightOpen size={18} />}
    </button>
  ) : (
    !panels.isDefault && (
      <button
        type="button"
        className="icon-btn inbox-layout-btn"
        aria-label={t('inbox.resetLayout')}
        title={t('inbox.resetLayout')}
        onClick={panels.resetLayout}
      >
        <RotateCcw size={16} />
      </button>
    )
  )

  // Layout: list (left) | handle | thread (middle, takes the remaining width; onBack returns to the list on mobile) | handle | contact panel.
  return (
    <div className={className} ref={attachBox} style={boxStyle}>
      <ConversationList activeId={active?.id} onSelect={openConversation} />
      <PanelResizer
        side="list"
        label={t('inbox.resizeList')}
        value={layout.list}
        limits={panels.limitsFor('list', layout)}
        defaultValue={LIST_WIDTH.def}
        onChange={(width) => panels.setWidth('list', width)}
        onReset={() => panels.resetWidth('list')}
        onDragChange={panels.setResizing}
      />
      <ConversationThread conversation={active} onBack={() => setShowThread(false)} layoutTools={active ? layoutTools || null : null} />
      {contactShown && (
        <PanelResizer
          side="contact"
          label={t('inbox.resizeContact')}
          value={layout.contact}
          limits={panels.limitsFor('contact', layout)}
          defaultValue={CONTACT_WIDTH.def}
          onChange={(width) => panels.setWidth('contact', width)}
          onReset={() => panels.resetWidth('contact')}
          onDragChange={panels.setResizing}
        />
      )}
      {active && <ContactPanel conversation={active} onClose={toggleContact} />}
    </div>
  )
}
