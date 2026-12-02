// ChatWidget: the floating "Chat with us" launcher and pop-up live chat with the support team, shown on every public page.
// Visitors leave their name, email and a message; agents reply from the dashboard inbox and replies arrive live (Socket.IO).
// Nothing here is answered by AI. Styled by `components/chatWidget/chatWidget.css`. Rendered by `layouts/PublicLayout.jsx`.
import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, Headset, MessageCircle, Send, X } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import MessageText from 'components/shared/MessageText/MessageText'
import { formatClock } from 'helpers/formatTime'
import { useIdempotencyKey } from 'helpers/idempotencyKey'
import { useConnection } from 'helpers/useConnection'
import { connectVisitorSocket, disconnectVisitorSocket, sendVisitorTyping } from 'services/socket'
import { endWidgetChat, receiveWidgetMessage, setWidgetChatStatus, setWidgetTeamTyping, toggleWidget } from 'store/slices/homeSlice'
import { loadWidgetChat, sendWidgetMessage, startWidgetChat } from 'store/thunks/homeThunk'
import { VISITOR_TOKEN } from 'utils/constants/constants'
import { EMAIL_REGEX } from 'utils/constants/regexVariables'
import { errorToast } from 'utils/toastMessage'
import ChatRating from './ChatRating'
import './chatWidget.css'
import { cap } from 'helpers/classNames'


// Empty pre-chat form. Used in: this file (form state).
const EMPTY_FORM = { name: '', email: '', text: '' }
// The visitor counts as "typing" until this long after their last keystroke. Used in: this file (typing signal).
const TYPING_IDLE_MS = 3000

/**
 * Checks the pre-chat form and returns { field: translation key } for each problem (empty object = valid).
 * Used in: this file (startChat).
 */
function validateForm({ name, email, text }) {
  const errors = {}
  if (name.trim().length < 2) errors.name = 'validation.enterName'
  if (!EMAIL_REGEX.test(email.trim())) errors.email = 'validation.validEmail'
  if (!text.trim()) errors.text = 'widget.enterMessage'
  return errors
}

/**
 * Floating website live chat. State lives in Redux (`store.home.widget`, store/slices/homeSlice.js). Takes no props.
 * Used in: `layouts/PublicLayout.jsx`
 */
export default function ChatWidget() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Idempotency key for the submit below (helpers/idempotencyKey.js): a retried submit is not saved twice.
  const { withKey, renew } = useIdempotencyKey()
  // Widget state: panel open?, saved-chat load status, pre-chat submitting flag, conversation, messages, unread badge.
  const { open, status, starting, conversation, messages, unread, teamTyping } = useSelector((store) => store.home.widget)
  // Pre-chat form values and their validation errors.
  const [form, setForm] = useState(EMPTY_FORM)
  const [errors, setErrors] = useState({})
  // Prefix for the form's element ids (labels, error messages), so two widgets on a page could never share one.
  const formId = useId()
  // True from the moment the form is submitted until the request ends: a second tap in the same instant cannot send it twice
  // (the Redux `starting` flag only flips after the dispatch).
  const submittingRef = useRef(false)
  // Text typed in the composer once the chat has started.
  const [text, setText] = useState('')
  // Ref to the scrollable message thread, used to auto-scroll to the bottom.
  const threadRef = useRef(null)
  // Pending "stopped typing" timer; non-null while the team has been told the visitor is typing.
  const typingTimerRef = useRef(null)
  const conversationId = conversation?.id
  const resolved = conversation?.status === 'resolved'
  // Whether the live connection to the support team is up; shown in the header while a chat is open.
  const connection = useConnection('visitor')
  const reconnecting = Boolean(conversation) && ['reconnecting', 'offline'].includes(connection)

  // Restore the visitor's chat after a refresh (only when this browser has a saved visitor token).
  useEffect(() => {
    if (status === 'idle' && localStorage.getItem(VISITOR_TOKEN)) dispatch(loadWidgetChat())
  }, [dispatch, status])

  // Live updates for the open chat: agent replies, status changes, and a reload after reconnecting to catch missed messages.
  // Shared visitor socket + explicit off() so Strict Mode remounts do not stack duplicate listeners.
  useEffect(() => {
    if (!conversationId) {
      disconnectVisitorSocket()
      return undefined
    }
    const visitorToken = localStorage.getItem(VISITOR_TOKEN)
    const socket = connectVisitorSocket(visitorToken)
    if (!socket) return undefined

    const onMessage = (message) => {
      dispatch(receiveWidgetMessage(message))
      // A reply has arrived, so the "typing" dots can go.
      if (message.sender === 'agent') dispatch(setWidgetTeamTyping(false))
    }
    const onStatus = ({ status: next, canRate }) => dispatch(setWidgetChatStatus({ status: next, canRate }))
    const onTeamTyping = ({ typing }) => dispatch(setWidgetTeamTyping(typing))
    // After a drop, read the chat again to pick up what the team wrote meanwhile. If that read fails (the network is still shaky) it is tried
    // again a few times, a little later each time, and the chat stays on screen meanwhile.
    let retryTimer = null
    const refreshChat = (attempt = 0) => {
      dispatch(loadWidgetChat())
        .unwrap()
        .then((result) => {
          if (result?.stale && attempt < 4) retryTimer = setTimeout(() => refreshChat(attempt + 1), 2000 * 2 ** attempt)
        })
        .catch(() => {})
    }
    // Every connect after the first is a reconnect (the "connect" event, not the manager's "reconnect" one, which a quick reconnect started by
    // services/socket.js does not fire).
    let connectedBefore = socket.connected
    const onConnect = () => {
      if (!connectedBefore) {
        connectedBefore = true
        return
      }
      clearTimeout(retryTimer)
      refreshChat()
    }
    const onConnectError = (err) => {
      console.warn('Visitor socket connection error:', err.message)
    }

    socket.on('widget:message', onMessage)
    socket.on('widget:status', onStatus)
    socket.on('widget:typing', onTeamTyping)
    socket.on('connect_error', onConnectError)
    socket.on('connect', onConnect)

    return () => {
      clearTimeout(retryTimer)
      socket.off('widget:message', onMessage)
      socket.off('widget:status', onStatus)
      socket.off('widget:typing', onTeamTyping)
      socket.off('connect_error', onConnectError)
      socket.off('connect', onConnect)
      disconnectVisitorSocket()
    }
  }, [dispatch, conversationId])

  // Auto-scroll to the newest message whenever messages change, the panel opens, the team starts typing or the
  // rating card appears.
  useEffect(() => {
    const thread = threadRef.current
    if (thread) thread.scrollTop = thread.scrollHeight
  }, [messages, open, teamTyping, conversation?.canRate])

  /**
   * Tells the agents viewing this chat that the visitor stopped typing (only if they were told it started).
   * Used in: this file (idle timer, send).
   */
  const stopTyping = () => {
    if (!typingTimerRef.current) return
    clearTimeout(typingTimerRef.current)
    typingTimerRef.current = null
    sendVisitorTyping(false)
  }

  /**
   * Updates the composer text and keeps the visitor's typing signal in step (starts once, stops after a pause).
   * Used in: this file (composer input onChange).
   */
  const changeText = (value) => {
    setText(value)
    if (!value.trim()) return stopTyping()
    if (!typingTimerRef.current) sendVisitorTyping(true)
    clearTimeout(typingTimerRef.current)
    typingTimerRef.current = setTimeout(stopTyping, TYPING_IDLE_MS)
  }

  /**
   * Validates the pre-chat form and starts the chat via `startWidgetChat` (POST widget/chat/start).
   * Used in: this file (pre-chat form onSubmit).
   */
  const startChat = async () => {
    if (submittingRef.current) return
    const nextErrors = validateForm(form)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length || starting) return
    submittingRef.current = true
    try {
      await dispatch(startWidgetChat(withKey({ name: form.name.trim(), email: form.email.trim(), text: form.text.trim() }))).unwrap()
      renew()
      setForm(EMPTY_FORM)
    } catch (message) {
      errorToast(message)
    } finally {
      submittingRef.current = false
    }
  }

  /**
   * Sends the composer text via `sendWidgetMessage` (POST widget/chat/messages) and clears the input.
   * Used in: this file (composer form onSubmit).
   */
  const send = () => {
    const message = text.trim()
    if (!message) return
    stopTyping()
    dispatch(sendWidgetMessage(message))
    setText('')
  }

  /**
   * Forgets the current chat (removes the visitor token) so the pre-chat form shows again.
   * Used in: this file ("Start a new chat" button under a resolved conversation).
   */
  const startOver = () => {
    disconnectVisitorSocket()
    localStorage.removeItem(VISITOR_TOKEN)
    dispatch(endWidgetChat())
  }

  /**
   * Updates one pre-chat form field and clears its error.
   * Used in: this file (pre-chat inputs onChange).
   */
  const updateField = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
  }

  return (
    <div className={open ? 'chatWidget isOpen' : 'chatWidget'}>
      {open && (
        <div
          className="chatWidgetPanel"
          role="dialog"
          aria-label={t('widget.chatWithUs')}
          onKeyDown={(event) => {
            if (event.key === 'Escape') dispatch(toggleWidget())
          }}
        >
          {/* Section: panel header – support icon, title, online status and the close button */}
          <div className="chatWidgetHeader">
            <span className="chatWidgetTeam" aria-hidden="true">
              <Headset size={20} />
            </span>
            <div className="chatWidgetHeaderText">
              <strong>{t('widget.title')}</strong>
              <span className="chatWidgetStatus">
                <i className={reconnecting ? 'onlineDot isDown' : 'onlineDot'} aria-hidden="true" />
                {reconnecting ? t(connection === 'offline' ? 'widget.offline' : 'widget.reconnecting') : `${t('widget.online')} · ${t('widget.hereToHelp')}`}
              </span>
            </div>
            <button type="button" className="chatWidgetClose" aria-label={t('widget.minimise')} onClick={() => dispatch(toggleWidget())}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          {status === 'loading' && !conversation ? (
            <div className="chatWidgetThread chatWidgetLoading">{t('widget.loading')}</div>
          ) : conversation ? (
            <>
              {/* Section: message thread (visitor on the right, agents on the left) */}
              <div className="chatWidgetThread" ref={threadRef}>
                <div className="widgetBubble isAgent">
                  <span className="widgetAuthor">{t('widget.supportTeam')}</span>
                  <p>{t('widget.greeting', { name: conversation.contactName })}</p>
                </div>
                {messages.map((message) => (
                  <div
                    key={message.id}
                    className={`widgetBubble is${cap(message.sender)}${message.pending ? ' isPending' : ''}${message.failed ? ' isFailed' : ''}`}
                  >
                    {message.sender === 'agent' && <span className="widgetAuthor">{message.author}</span>}
                    <MessageText text={message.text} />
                    <span className="widgetTime">{message.failed ? t('widget.notSent') : formatClock(message.createdAt)}</span>
                  </div>
                ))}
                {teamTyping && !resolved && (
                  <div className="widgetBubble isAgent widgetTyping" aria-live="polite" aria-label={t('widget.typing')}>
                    <i />
                    <i />
                    <i />
                  </div>
                )}
                {resolved && (
                  <div className="widgetNotice">
                    <Trans
                      i18nKey="widget.resolved"
                      components={{
                        start: (
                          <button type="button" onClick={startOver}>
                            <strong />
                          </button>
                        ),
                      }}
                    />
                  </div>
                )}
                {resolved && <ChatRating canRate={conversation.canRate} rating={conversation.rating} />}
              </div>

              {/* Section: message composer (submit calls `send`) */}
              <form
                className="chatWidgetComposer"
                onSubmit={(event) => {
                  event.preventDefault()
                  send()
                }}
              >
                <input
                  value={text}
                  onChange={(event) => changeText(event.target.value)}
                  placeholder={t('widget.typePlaceholder')}
                  aria-label={t('thread.message')}
                  maxLength={1000}
                />
                <button type="submit" className="iconBtn" aria-label={t('thread.send')} disabled={!text.trim()}>
                  <Send size={18} />
                </button>
              </form>
            </>
          ) : (
            /* Section: pre-chat form (name, email, first message) shown before the chat starts */
            <form
              className="chatWidgetStart"
              noValidate
              aria-busy={starting}
              onSubmit={(event) => {
                event.preventDefault()
                startChat()
              }}
            >
              {/* Only the fields scroll; the Start conversation button stays pinned in the footer, so it is never cut off by error messages */}
              <div className="chatWidgetStartBody">
              <div className="chatWidgetWelcome">
                <h2>{t('widget.welcomeTitle')}</h2>
                <p>{t('widget.intro')}</p>
              </div>
              <div className="chatWidgetField">
                <label htmlFor={`${formId}-name`}>{t('common.name')}</label>
                <input
                  id={`${formId}-name`}
                  className={errors.name ? 'input hasError' : 'input'}
                  value={form.name}
                  onChange={updateField('name')}
                  placeholder={t('widget.namePlaceholder')}
                  autoComplete="name"
                  maxLength={80}
                  disabled={starting}
                  aria-invalid={Boolean(errors.name)}
                  aria-describedby={errors.name ? `${formId}-name-error` : undefined}
                />
                {errors.name && (
                  <span id={`${formId}-name-error`} className="fieldError" role="alert">
                    {t(errors.name)}
                  </span>
                )}
              </div>
              <div className="chatWidgetField">
                <label htmlFor={`${formId}-email`}>{t('common.email')}</label>
                <input
                  id={`${formId}-email`}
                  className={errors.email ? 'input hasError' : 'input'}
                  type="email"
                  value={form.email}
                  onChange={updateField('email')}
                  placeholder="you@example.com"
                  autoComplete="email"
                  inputMode="email"
                  disabled={starting}
                  aria-invalid={Boolean(errors.email)}
                  aria-describedby={errors.email ? `${formId}-email-error` : undefined}
                />
                {errors.email && (
                  <span id={`${formId}-email-error`} className="fieldError" role="alert">
                    {t(errors.email)}
                  </span>
                )}
              </div>
              <div className="chatWidgetField isGrow">
                <label htmlFor={`${formId}-text`}>{t('thread.message')}</label>
                <textarea
                  id={`${formId}-text`}
                  className={errors.text ? 'input hasError' : 'input'}
                  rows={4}
                  value={form.text}
                  onChange={updateField('text')}
                  placeholder={t('widget.howHelp')}
                  maxLength={1000}
                  disabled={starting}
                  aria-invalid={Boolean(errors.text)}
                  aria-describedby={errors.text ? `${formId}-text-error` : undefined}
                />
                {errors.text && (
                  <span id={`${formId}-text-error`} className="fieldError" role="alert">
                    {t(errors.text)}
                  </span>
                )}
              </div>
              </div>
              <div className="chatWidgetStartFooter">
                <button type="submit" className="btn btnPrimary btnBlock chatWidgetSubmit" disabled={starting}>
                  {starting ? <ButtonSpinner /> : <Send size={16} aria-hidden="true" />}
                  <span>{starting ? t('widget.starting') : t('widget.start')}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Section: floating launcher button that opens/closes the panel (badge = unread agent replies) */}
      <button
        type="button"
        className="chatWidgetLauncher"
        aria-label={open ? t('widget.minimise') : t('widget.chatWithUs')}
        onClick={() => dispatch(toggleWidget())}
      >
        {open ? <ChevronDown size={22} /> : <MessageCircle size={22} />}
        {!open && unread > 0 && (
          <b className="chatWidgetUnread" aria-label={t('widget.newReplies', { count: unread })}>
            {unread}
          </b>
        )}
      </button>
    </div>
  )
}
