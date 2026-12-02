// Middle column of the inbox: conversation header (urgency / assign / resolve, SLA hint), live presence, message history and the
// reply / private-note composer with "/" quick replies.
// Styled by ./conversations.css (.inboxThread, .message, .composer, .quickPicker ...).
// Rendered by pages/admin/inbox/Conversations.jsx.
import { Fragment, useEffect, useRef, useState } from 'react'
import { AlarmClock, ArrowLeft, Check, CheckCheck, CircleAlert, CircleCheck, Inbox, Lock, RefreshCw, RotateCcw, Send, X, Zap } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import Avatar from 'components/shared/Avatar/Avatar'
import ChannelIcon from 'components/shared/ChannelIcon/ChannelIcon'
import MessageText from 'components/shared/MessageText/MessageText'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import { useAsyncAction } from 'helpers/asyncAction'
import { parseAddresses, replyAllRecipients } from 'helpers/emailView'
import { formatClock, formatDate } from 'helpers/formatTime'
import { useIdempotencyKey } from 'helpers/idempotencyKey'
import { slaBadge } from 'helpers/sla'
import { snoozeLabel } from 'helpers/snooze'
import { isAbortError } from 'services/errorHandler'
import { sendAgentTyping } from 'services/socket'
import { removeConversation, selectSla, setDraft } from 'store/slices/conversationSlice'
import {
  assignConversation,
  changeConversationStatus,
  fetchConversations,
  fetchMessages,
  retryMessage,
  sendMessage,
  setConversationPriority,
} from 'store/thunks/conversationThunk'
import { fetchQuickReplies } from 'store/thunks/quickReplyThunk'
import { fetchTeam } from 'store/thunks/teamThunk'
import { PRIORITIES } from 'utils/constants/constants'
import { errorToast, successToast } from 'utils/toastMessage'
import { deliveryState } from './deliveryState'
import EmailBody from './EmailBody'
import PresenceBar from './PresenceBar'
import QuickReplyPicker from './QuickReplyPicker'
import useFollowNewest from './useFollowNewest'
import { cap } from 'helpers/classNames'


// "/word" being typed at the end of the draft (at the start or after a space). Used in: this file (quick reply picker).
const SLASH_QUERY = /(^|\s)\/([\w-]*)$/
// Inboxes whose replies are sent through Meta in the background (the server saves them as pending, then sent or failed).
// Used in: this file (DeliveryStatus).
const META_INBOXES = ['Messenger', 'Instagram', 'WhatsApp']
// Typing stops counting after this long without a keystroke. Used in: this file (typing signal).
const TYPING_IDLE_MS = 4000
// Most quick replies listed at once. Used in: this file (quick reply picker).
const PICKER_LIMIT = 6

/**
 * Label of the divider above the first message of a day: "Today", "Yesterday" or the date. `t` comes from useTranslation.
 * Used in: this file (day dividers in the message list).
 */
function dayLabel(t, timestamp) {
  const day = new Date(timestamp)
  const startOfToday = new Date()
  startOfToday.setHours(0, 0, 0, 0)
  const daysAgo = Math.round((startOfToday - new Date(day.getFullYear(), day.getMonth(), day.getDate())) / 86400000)
  if (daysAgo <= 0) return t('thread.today')
  if (daysAgo === 1) return t('thread.yesterday')
  return formatDate(timestamp)
}

/**
 * True when two timestamps fall on the same calendar day (the viewer's own time zone).
 * Used in: this file (day dividers in the message list).
 */
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString()

/**
 * Returns the author label for a message bubble (contact name, "Auto-resolve" for the closing message set in
 * Settings → General, "Automatic message", or the team member / "You"). `t` comes from useTranslation.
 * Used in: this file (author line of each message bubble).
 */
function authorFor(t, message, contactName) {
  if (message.sender === 'contact') return contactName
  if (message.source === 'auto-resolve') return t('thread.autoResolve')
  if (message.sender === 'bot') return t('thread.automatic')
  return message.author ?? t('common.you')
}

/**
 * Delivery line under an agent's public reply in a Messenger, Instagram or WhatsApp conversation: "Sending…", "Sent" (one
 * tick), WhatsApp's "Delivered" and "Read" (two ticks, blue once read), or the reason it failed with a Retry button for agents
 * (the reply stays in the thread, nothing is lost). Nothing for other messages.
 * Used in: this file (message bubble).
 */
function DeliveryStatus({ message, inbox, retrying, onRetry, canRetry }) {
  const { t } = useTranslation()
  if (!META_INBOXES.includes(inbox) || message.sender !== 'agent' || message.isPrivate || !message.delivery) return null
  if (message.delivery === 'failed') {
    return (
      <span className="messageDelivery isFailed" role="alert">
        <CircleAlert size={12} aria-hidden="true" />
        <span>
          {t('delivery.failed')}
          {message.deliveryError ? ` · ${message.deliveryError}` : ''}
        </span>
        {canRetry && (
          <button type="button" className="messageRetry" disabled={retrying} onClick={() => onRetry(message)}>
            <RotateCcw size={12} aria-hidden="true" /> {retrying ? t('delivery.retrying') : t('delivery.retry')}
          </button>
        )}
      </span>
    )
  }
  const { label, ticks, seen } = deliveryState(message.delivery)
  const classes = ['messageDelivery', message.delivery === 'pending' && 'isPending', seen && 'isRead'].filter(Boolean).join(' ')
  return (
    <span className={classes} aria-live="polite">
      {ticks === 1 && <Check size={12} aria-hidden="true" />}
      {ticks === 2 && <CheckCheck size={12} aria-hidden="true" />}
      {label}
    </span>
  )
}

/**
 * Fills a quick reply's placeholders ({{contact_name}}, {{contact_first_name}}, {{agent_name}}).
 * Used in: this file (insertQuickReply).
 */
function fillPlaceholders(text, contact, agent) {
  const name = contact?.name?.trim() || 'there'
  return text
    .replaceAll('{{contact_name}}', name)
    .replaceAll('{{contact_first_name}}', name.split(/\s+/)[0])
    .replaceAll('{{agent_name}}', agent?.name ?? '')
}

/**
 * Message thread for `conversation` (null shows an empty state). `onBack` returns to the list on mobile.
 * Used in: pages/admin/inbox/Conversations.jsx.
 */
export default function ConversationThread({ conversation, onBack, layoutTools = null }) {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Idempotency key for the submit below (helpers/idempotencyKey.js): a retried submit is not saved twice.
  const { withKey, renew } = useIdempotencyKey()
  const user = useSelector((store) => store.auth.user)
  // Each agent's live status and "open / limit" (store/slices/teamPresenceSlice.js), for the assign menu.
  const teamPresence = useSelector((store) => store.teamPresence.byId)
  // SLA targets (from the inbox overview) for the header badge.
  const sla = useSelector(selectSla)
  // Composer text plus sending flag (store/slices/conversationSlice.js).
  const { draft, sending } = useSelector((store) => store.conversation)
  // This conversation's loaded messages (store.conversation.threads): the newest page, plus older ones on request.
  const thread = useSelector((store) => (conversation ? store.conversation.threads[conversation.id] : undefined))
  const messages = thread?.messages ?? []
  // True while the customer is typing (socket 'conversation:visitor-typing').
  const customerTyping = useSelector((store) => Boolean(conversation && store.conversation.visitorTyping[conversation.id]))
  // Sends a failed Messenger reply again (the message turns to "Sending…" at once; the result is pushed live). One retry
  // at a time; `retryingId` is the message being retried (disables its button). Used in: DeliveryStatus "Retry" button.
  const [retry, retryingId] = useAsyncAction((message) => dispatch(retryMessage(message.id)).unwrap(), {
    key: (message) => message.id,
  })
  // Runs one header action at a time; `headerAction` is its name ('status' | 'assign' | 'priority') while it runs, which
  // disables every header control so Resolve, Unsnooze, Assign and Urgency cannot fire twice or race each other.
  const [runHeader, headerAction] = useAsyncAction((name, work) => work(), { key: (name) => name })
  // Answering customers needs the permission conversation:public_reply (agents, admins and superadmins unless Roles & permissions took it away).
  const canReply = Boolean(user?.permissions?.includes('conversation:public_reply'))
  // Composer mode: 'reply' (sent to customer) or 'note' (private, team only).
  const [mode, setMode] = useState(canReply ? 'reply' : 'note')
  // Active teammates for the assign menu.
  const [team, setTeam] = useState([])
  // Saved quick replies and the highlighted row of the "/" picker (null = picker dismissed with Esc).
  const [quickReplies, setQuickReplies] = useState([])
  const [pickerIndex, setPickerIndex] = useState(0)
  const [pickerClosed, setPickerClosed] = useState(false)
  // Email reply options while the agent is doing a Reply all / Forward / adding Cc or Bcc: { mode, forwardOf, to, cc, bcc }
  // (the three lists are the text typed in the fields), or null for a plain reply to the customer.
  const [emailState, setEmailReply] = useState(null)
  // Ref to the scrollable message list for auto-scroll, and to the textarea for focus after inserting a reply.
  const threadRef = useRef(null)
  const inputRef = useRef(null)
  // What this agent last told the server about typing: { conversationId, isPrivate } or null, plus the idle timer.
  const typingRef = useRef({ state: null, timer: null })
  const conversationId = conversation?.id
  // The options only apply to the conversation they were made in.
  const emailReply = emailState?.conversationId === conversationId ? emailState : null

  useEffect(() => {
    let active = true
    const teamRequest = dispatch(fetchTeam())
    teamRequest
      .unwrap()
      .then((members) => {
        if (active) setTeam(members)
      })
      .catch(() => {})
    const repliesRequest = dispatch(fetchQuickReplies())
    repliesRequest
      .unwrap()
      .then((replies) => {
        if (active) setQuickReplies(replies)
      })
      .catch(() => {})
    return () => {
      active = false
      teamRequest.abort()
      repliesRequest.abort()
    }
  }, [dispatch])

  // Load the newest page of messages whenever a conversation is opened (messages that arrived live are kept). Opening
  // another conversation before it arrives cancels it.
  useEffect(() => {
    if (!conversationId) return undefined
    const request = dispatch(fetchMessages({ conversationId }))
    // A conversation that no longer exists (deleted, or reassigned to someone else) answers 404: drop it from the inbox and
    // read the list again, instead of leaving an empty thread that fails on every open.
    request.unwrap().catch((error) => {
      if (isAbortError(error) || !/not found/i.test(String(error))) return
      dispatch(removeConversation(conversationId))
      dispatch(fetchConversations())
    })
    return () => request.abort()
  }, [dispatch, conversationId])

  // Scroll to the newest message when the conversation changes, a newer message is added or the customer starts
  // typing, and stay on it while a mail body or a picture is still getting its height. Loading older messages above
  // does not move the view (see loadEarlier).
  const newestId = messages.at(-1)?.id
  useFollowNewest(threadRef, `${conversationId}|${newestId}|${customerTyping}`)

  /**
   * Loads the page of messages older than the oldest one shown and keeps the view on the message the agent was reading.
   * Used in: this file ("Earlier messages" button).
   */
  const loadEarlier = async () => {
    const list = threadRef.current
    const before = messages[0]?.id
    if (!list || !before) return
    const previousHeight = list.scrollHeight
    try {
      await dispatch(fetchMessages({ conversationId, before })).unwrap()
      requestAnimationFrame(() => {
        list.scrollTop += list.scrollHeight - previousHeight
      })
    } catch (error) {
      errorToast(error)
    }
  }

  /**
   * Tells teammates (and, for replies, the customer) that this agent stopped typing.
   * Used in: this file (idle timer, send, empty draft, conversation switch / unmount).
   */
  const stopTyping = () => {
    const current = typingRef.current
    clearTimeout(current.timer)
    if (current.state) sendAgentTyping(current.state.conversationId, false, current.state.isPrivate)
    current.state = null
  }

  /**
   * Signals typing for the open conversation; only sends when it starts or the mode changes, and stops by itself
   * after TYPING_IDLE_MS without keystrokes.
   * Used in: this file (textarea onChange, switchMode).
   */
  const signalTyping = (isPrivate = mode === 'note') => {
    const current = typingRef.current
    if (current.state?.conversationId !== conversationId || current.state?.isPrivate !== isPrivate) {
      if (current.state) sendAgentTyping(current.state.conversationId, false, current.state.isPrivate)
      sendAgentTyping(conversationId, true, isPrivate)
      current.state = { conversationId, isPrivate }
    }
    clearTimeout(current.timer)
    current.timer = setTimeout(stopTyping, TYPING_IDLE_MS)
  }

  // Leaving a conversation (or the page) ends any typing signal for it.
  useEffect(() => stopTyping, [conversationId])

  /**
   * Switches Reply ↔ Private note; while the agent is typing, teammates and the customer hear about the new mode.
   * Used in: this file (composer tabs).
   */
  const switchMode = (next) => {
    setMode(next)
    if (typingRef.current.state) signalTyping(next === 'note')
  }

  // No conversation selected: show the empty state.
  if (!conversation) {
    return (
      <section className="inboxThread">
        <div className="emptyState inboxThreadEmpty">
          <Inbox />
          <strong>{t('thread.emptyTitle')}</strong>
          <span className="textSm">{t('thread.emptyText')}</span>
        </div>
      </section>
    )
  }

  const { contact } = conversation
  // True when the conversation is resolved (switches the Resolve button to Reopen).
  const resolved = conversation.status === 'resolved'
  // True while snoozed (shows "Unsnooze" and the wake-up time), and the SLA badge for the header (or null).
  const snoozed = conversation.status === 'snoozed'
  const late = slaBadge(conversation, sla)
  // Quick reply picker: open while "/word" is being typed, filtered by shortcut prefix (then by text).
  const slash = draft.match(SLASH_QUERY)
  const query = slash?.[2].toLowerCase() ?? ''
  const matches = slash
    ? [
        ...quickReplies.filter((reply) => reply.shortcut.startsWith(query)),
        ...quickReplies.filter((reply) => !reply.shortcut.startsWith(query) && query && reply.text.toLowerCase().includes(query)),
      ].slice(0, PICKER_LIMIT)
    : []
  const pickerOpen = Boolean(slash) && !pickerClosed
  const activeIndex = Math.min(pickerIndex, Math.max(matches.length - 1, 0))

  /**
   * Updates the draft, resets the picker for new input and keeps the typing signal in step.
   * Used in: this file (textarea onChange, insertQuickReply).
   */
  const changeDraft = (value) => {
    dispatch(setDraft(value))
    setPickerIndex(0)
    setPickerClosed(false)
    if (value.trim()) signalTyping()
    else stopTyping()
  }

  /**
   * Replaces the "/word" at the end of the draft with the quick reply's text (placeholders filled) and refocuses.
   * Used in: this file (picker click, Enter / Tab in the textarea).
   */
  const insertQuickReply = (reply) => {
    const filled = fillPlaceholders(reply.text, contact, user)
    changeDraft(draft.replace(SLASH_QUERY, (match, lead) => `${lead}${filled}`))
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  /**
   * Sends the composer text via the sendMessage thunk -> POST pathObj.SEND_MESSAGE ('conversations/send-message');
   * `isPrivate` is true in note mode. Skips empty text or when already sending.
   * Used in: this file (composer form onSubmit and Enter key in the textarea).
   */
  const send = async () => {
    const text = draft.trim()
    if (!text || sending) return
    // Recipients of a Reply all / Forward / Cc / Bcc: every typed piece must be an address before anything is sent.
    let email
    if (emailReply && mode === 'reply') {
      const lists = { to: parseAddresses(emailReply.to), cc: parseAddresses(emailReply.cc), bcc: parseAddresses(emailReply.bcc) }
      const wrong = Object.values(lists).flatMap((entry) => entry.invalid)[0]
      if (wrong) return errorToast(t('email.invalidAddress', { value: wrong }))
      if (emailReply.mode === 'forward' && !lists.to.list.length) return errorToast(t('email.forwardNeedsRecipient'))
      email = { mode: emailReply.mode, to: lists.to.list, cc: lists.cc.list, bcc: lists.bcc.list, ...(emailReply.forwardOf && { forwardOf: emailReply.forwardOf }) }
    }
    stopTyping()
    try {
      // Same draft, same key: resending after a lost answer (socket or REST) cannot post the reply twice.
      await dispatch(sendMessage(withKey({ conversationId: conversation.id, text, isPrivate: mode === 'note', ...(email && { email }) }))).unwrap()
      renew()
      setEmailReply(null)
    } catch (message) {
      errorToast(message)
    }
  }

  /**
   * Composer keys: with the picker open ↑ / ↓ move, Enter / Tab insert, Esc closes; otherwise Enter sends
   * (Shift+Enter adds a line).
   * Used in: this file (textarea onKeyDown).
   */
  const onComposerKey = (event) => {
    if (pickerOpen && matches.length > 0) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const step = event.key === 'ArrowDown' ? 1 : -1
        setPickerIndex((activeIndex + step + matches.length) % matches.length)
        return
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault()
        insertQuickReply(matches[activeIndex])
        return
      }
    }
    if (pickerOpen && event.key === 'Escape') {
      event.preventDefault()
      setPickerClosed(true)
      return
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      send()
    }
  }

  /**
   * Runs one header action (`name`: 'status' | 'assign' | 'priority') unless another is still running: dispatches the
   * thunk from `request`, shows `success` as a toast when given, or the error toast.
   * Used in: this file (toggleStatus, unsnooze, assignTo, changePriority).
   */
  const runHeaderAction = async (name, request, success) => {
    runHeader(name, async () => {
      await dispatch(request).unwrap()
      if (success) successToast(success)
    })
  }

  /**
   * Resolves or reopens the conversation via the changeConversationStatus thunk
   * -> POST pathObj.CONVERSATION_STATUS ('conversations/status'), then shows a toast.
   * Used in: this file (Resolve / Reopen button onClick).
   */
  const toggleStatus = () =>
    runHeaderAction(
      'status',
      changeConversationStatus({ conversationId: conversation.id, status: resolved ? 'open' : 'resolved' }),
      resolved ? t('thread.reopened') : t('thread.resolved'),
    )

  /**
   * Brings a snoozed conversation back to open right away (changeConversationStatus with status 'open').
   * Used in: this file (Unsnooze button).
   */
  const unsnooze = () =>
    runHeaderAction('status', changeConversationStatus({ conversationId: conversation.id, status: 'open' }), t('thread.openAgain'))

  /**
   * Assigns the conversation to a teammate via the assignConversation thunk
   * -> POST pathObj.ASSIGN_CONVERSATION ('conversations/assign').
   * Used in: this file (Assign menu onChange).
   */
  const assignTo = (assigneeId) => {
    if (!assigneeId) return
    return runHeaderAction('assign', assignConversation({ conversationId: conversation.id, assigneeId }), t('thread.assigned'))
  }

  /**
   * Sets the urgency via the setConversationPriority thunk -> POST pathObj.CONVERSATION_PRIORITY.
   * Used in: this file (urgency menu onChange).
   */
  const changePriority = (priority) =>
    runHeaderAction('priority', setConversationPriority({ conversationId: conversation.id, priority }))

  /**
   * Starts a Reply, Reply all or Forward of the customer's mail `message`: switches the composer to Reply and fills the recipients.
   * Used in: this file (EmailBody action buttons).
   */
  const startEmailReply = (action, message) => {
    const customer = contact.email ?? message.mail?.from?.address ?? ''
    const reply = { conversationId, mode: action, to: customer, cc: '', bcc: '' }
    if (action === 'replyAll') {
      const people = replyAllRecipients(message, customer)
      Object.assign(reply, { to: people.to.join(', '), cc: people.cc.join(', ') })
    }
    if (action === 'forward') Object.assign(reply, { to: '', forwardOf: message.id })
    setMode('reply')
    setEmailReply(reply)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  // Conversations are assigned to agents only (the server refuses an admin as assignee).
  const teammates = team.filter((member) => member.id !== user?.id && member.role === 'agent')
  const priority = conversation.priority ?? 'none'

  return (
    <section className="inboxThread" aria-label={t('thread.with', { name: contact.name })}>
      {/* Section: header with back button, contact name and Urgency / Assign / Resolve actions */}
      <header className="inboxThreadHead">
        <button type="button" className="iconBtn inboxBack" aria-label={t('thread.backToList')} onClick={onBack}>
          <ArrowLeft size={18} />
        </button>
        <Avatar name={contact.name} />
        <div className="inboxThreadTitle">
          <strong>{contact.name}</strong>
          <span>
            #{conversation.id.slice(-6)} · <ChannelIcon inbox={conversation.inbox} withLabel />
            {conversation.subject && ` · ${conversation.subject}`}
            {snoozed && conversation.snoozedUntil && ` · ${t('status.snoozed')} ${snoozeLabel(conversation.snoozedUntil)}`}
            {late && <span className={late.tone === 'breached' ? 'inboxSla isBreached' : 'inboxSla'}> · {late.label}</span>}
          </span>
        </div>
        <div className="inboxThreadActions">
          <select
            className={`select inboxAssign inboxPriority is${cap(priority)}`}
            value={priority}
            aria-label={t('inbox.urgency')}
            disabled={Boolean(headerAction)}
            onChange={(event) => changePriority(event.target.value)}
          >
            {PRIORITIES.map((item) => (
              <option key={item.id} value={item.id}>
                {t(item.label)}
              </option>
            ))}
          </select>
          <select
            className="select inboxAssign"
            value=""
            aria-label={t('thread.assignLabel')}
            disabled={Boolean(headerAction)}
            onChange={(event) => assignTo(event.target.value)}
          >
            <option value="">{t('thread.assign')}</option>
            {canReply && conversation.assignee !== 'me' && user?.id && <option value={user.id}>{t('thread.assignMe')}</option>}
            {teammates.map((member) => {
              // What the team sees of this agent (live): their status and "open / limit". An Offline agent, or a full one
              // when this conversation is open, cannot be given it (the server refuses too), so they are greyed out.
              const info = teamPresence[member.id]
              const full = info && conversation.status === 'open' && info.open >= info.limit
              return (
                <option key={member.id} value={member.id} disabled={Boolean(info && (info.presence === 'offline' || full))}>
                  {member.name}
                  {info && ` · ${t(`availability.${info.presence}`)} · ${info.open}/${info.limit}`}
                </option>
              )
            })}
          </select>
          {/* No Snooze menu any more; a conversation that is already snoozed can still be brought back. */}
          {snoozed && (
            <button type="button" className="btn btnOutline btnSm" onClick={unsnooze} disabled={Boolean(headerAction)}>
              <AlarmClock size={14} /> {t('thread.unsnooze')}
            </button>
          )}
          <button
            type="button"
            className={resolved ? 'btn btnOutline btnSm' : 'btn btnPrimary btnSm'}
            onClick={toggleStatus}
            disabled={Boolean(headerAction)}
          >
            {headerAction === 'status' ? <ButtonSpinner /> : resolved ? <RefreshCw size={14} /> : <CircleCheck size={14} />}
            <span>{resolved ? t('thread.reopen') : t('thread.resolve')}</span>
          </button>
        </div>
        {layoutTools && <div className="inboxLayoutTools">{layoutTools}</div>}
      </header>

      {/* Section: teammates viewing / typing in this conversation right now */}
      <PresenceBar conversationId={conversation.id} />

      {/* Section: message bubbles (incoming on the left, outgoing/bot/notes on the right) */}
      <div className="inboxMessages" ref={threadRef}>
        {thread?.hasMore && (
          <button type="button" className="btn btnOutline btnSm inboxEarlier" disabled={thread.status === 'loadingMore'} onClick={loadEarlier}>
            {thread.status === 'loadingMore' ? t('common.loading') : t('thread.earlier')}
          </button>
        )}
        {messages.length === 0 && thread?.status === 'loading' && <span className="muted textSm inboxEarlier">{t('thread.loadingMessages')}</span>}
        {messages.map((message, index) => {
          const outgoing = message.sender !== 'contact'
          // A mail with its own layout (HTML, headers, attachments) uses the full width of the thread instead of a narrow bubble.
          const isMail = conversation.inbox === 'Email' && Boolean(message.html || message.mail || message.attachments?.length || message.quotedText)
          const classes = ['message', outgoing ? 'isOut' : 'isIn', `is-${message.sender}`, message.isPrivate ? 'isPrivate' : '', isMail ? 'isMail' : '']
          // A divider ("Today", "Yesterday", a date) above the first message of each day.
          const newDay = index === 0 || !sameDay(messages[index - 1].createdAt, message.createdAt)
          return (
            <Fragment key={message.id}>
              {newDay && (
                <div className="inboxDay" role="separator">
                  <span>{dayLabel(t, message.createdAt)}</span>
                </div>
              )}
              <div className={classes.join(' ')}>
                {!outgoing && <Avatar name={contact.name} size="sm" />}
                <div className="messageBubble">
                  <span className="messageAuthor">
                    {message.isPrivate && <Lock size={11} />}
                    {authorFor(t, message, contact.name)}
                  </span>
                  {isMail ? (
                    <EmailBody message={message} onAction={canReply ? (action) => startEmailReply(action, message) : undefined} />
                  ) : (
                    <MessageText text={message.text} />
                  )}
                  <div className="messageMeta">
                    <span className="messageTime">{formatClock(message.createdAt)}</span>
                    <DeliveryStatus message={message} inbox={conversation.inbox} retrying={retryingId === message.id} onRetry={retry} canRetry={canReply} />
                  </div>
                </div>
                {outgoing && (message.sender === 'bot' ? <Avatar bot size="sm" /> : <Avatar name={message.author ?? t('common.you')} size="sm" />)}
              </div>
            </Fragment>
          )
        })}
        {customerTyping && (
          <div className="message isIn" aria-live="polite">
            <Avatar name={contact.name} size="sm" />
            <div className="messageBubble typingBubble" aria-label={t('thread.typing', { name: contact.name })}>
              <i />
              <i />
              <i />
            </div>
          </div>
        )}
      </div>

      {/* Composer: replies are written by the agent; typing dispatches the setDraft reducer. */}
      <form
        className={mode === 'note' ? 'composer isNote' : 'composer'}
        onSubmit={(event) => {
          event.preventDefault()
          send()
        }}
      >
        {pickerOpen && (
          <QuickReplyPicker replies={matches} query={query} activeIndex={activeIndex} onPick={insertQuickReply} onHover={setPickerIndex} />
        )}
        <div className="composerTabs">
          {canReply && (
            <button type="button" className={mode === 'reply' ? 'isActive' : ''} onClick={() => switchMode('reply')}>
              {t('thread.reply')}
            </button>
          )}
          <button type="button" className={mode === 'note' ? 'isActive' : ''} onClick={() => switchMode('note')}>
            <Lock size={12} /> {t('thread.privateNote')}
          </button>
          {mode === 'reply' && conversation.inbox !== 'Website' && (
            <span className="composerVia">
              {t('thread.sendingVia')} <ChannelIcon inbox={conversation.inbox} withLabel />
            </span>
          )}
        </div>
        {conversation.inbox === 'Email' && mode === 'reply' && (
          <div className="composerRecipients">
            {emailReply ? (
              <>
                <div className="composerRecipientsTitle">
                  <strong>{t(`email.${emailReply.mode}`)}</strong>
                  <button type="button" className="iconBtn" aria-label={t('email.cancel')} onClick={() => setEmailReply(null)}>
                    <X size={14} />
                  </button>
                </div>
                {[['to', 'email.to'], ['cc', 'email.cc'], ['bcc', 'email.bcc']].map(([field, label]) => (
                  <label key={field} className="composerRecipient">
                    <span>{t(label)}</span>
                    <input
                      type="text"
                      value={emailReply[field]}
                      onChange={(event) => setEmailReply((current) => ({ ...current, [field]: event.target.value }))}
                      placeholder={t('email.addressesPlaceholder')}
                      autoComplete="off"
                    />
                  </label>
                ))}
              </>
            ) : (
              <button type="button" className="emailLinkBtn" onClick={() => setEmailReply({ conversationId, mode: 'reply', to: contact.email ?? '', cc: '', bcc: '' })}>
                {t('email.addCcBcc')}
              </button>
            )}
          </div>
        )}
        <textarea
          ref={inputRef}
          value={draft}
          onChange={(event) => changeDraft(event.target.value)}
          onKeyDown={onComposerKey}
          onBlur={stopTyping}
          placeholder={mode === 'note' ? t('thread.notePlaceholder') : t('thread.replyPlaceholder')}
          aria-label={t('thread.message')}
          rows={3}
        />
        <div className="composerActions">
          <button
            type="button"
            className="btn btnGhost btnSm"
            title={t('thread.insertQuickReply')}
            onClick={() => {
              changeDraft(draft && !/\s$/.test(draft) ? `${draft} /` : `${draft}/`)
              inputRef.current?.focus()
            }}
          >
            <Zap size={14} /> {t('thread.quickReply')}
          </button>
          <button type="submit" className="btn btnPrimary btnSm" disabled={!draft.trim() || sending}>
            {sending ? <ButtonSpinner /> : <Send size={14} />}
            <span>{mode === 'note' ? t('thread.addNote') : t('thread.send')}</span>
          </button>
        </div>
      </form>
    </section>
  )
}
