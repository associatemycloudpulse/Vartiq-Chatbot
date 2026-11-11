// ChatWidget: the floating "Chat with us" launcher and pop-up live chat with the support team, shown on every public page.
// Visitors leave their name, email and a message; agents reply from the dashboard inbox and replies arrive live (Socket.IO).
// Nothing here is answered by AI. Styled by `components/chatWidget/chatWidget.css`. Rendered by `layouts/PublicLayout.jsx`.
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Headset, MessageCircle, Send } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import MessageText from 'components/shared/MessageText/MessageText'
import { formatClock } from 'helpers/formatTime'
import { useIdempotencyKey } from 'helpers/idempotencyKey'
import { connectVisitorSocket, disconnectVisitorSocket, sendVisitorTyping } from 'services/socket'
import { endWidgetChat, receiveWidgetMessage, setWidgetChatStatus, setWidgetTeamTyping, toggleWidget } from 'store/slices/homeSlice'
import { loadWidgetChat, sendWidgetMessage, startWidgetChat } from 'store/thunks/homeThunk'
import { VISITOR_TOKEN } from 'utils/constants/constants'
import { EMAIL_REGEX } from 'utils/constants/regexVariables'
import { errorToast } from 'utils/toastMessage'
import ChatRating from './ChatRating'
import './chatWidget.css'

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
  // Text typed in the composer once the chat has started.
  const [text, setText] = useState('')
  // Ref to the scrollable message thread, used to auto-scroll to the bottom.
  const threadRef = useRef(null)
  // Pending "stopped typing" timer; non-null while the team has been told the visitor is typing.
  const typingTimerRef = useRef(null)
  const conversationId = conversation?.id
  const resolved = conversation?.status === 'resolved'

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
    const onReconnect = () => dispatch(loadWidgetChat())
    const onConnectError = (err) => {
      console.warn('Visitor socket connection error:', err.message)
    }

    socket.on('widget:message', onMessage)
    socket.on('widget:status', onStatus)
    socket.on('widget:typing', onTeamTyping)
    socket.on('connect_error', onConnectError)
    socket.io.on('reconnect', onReconnect)

    return () => {
      socket.off('widget:message', onMessage)
      socket.off('widget:status', onStatus)
      socket.off('widget:typing', onTeamTyping)
      socket.off('connect_error', onConnectError)
      socket.io.off('reconnect', onReconnect)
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
    const nextErrors = validateForm(form)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length || starting) return
    try {
      await dispatch(startWidgetChat(withKey({ name: form.name.trim(), email: form.email.trim(), text: form.text.trim() }))).unwrap()
      renew()
      setForm(EMPTY_FORM)
    } catch (message) {
      errorToast(message)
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
    <div className="chat-widget">
      {open && (
        <div className="chat-widget-panel" role="dialog" aria-label={t('widget.chatWithUs')}>
          {/* Section: panel header with avatar and minimise button */}
          <div className="chat-widget-header">
            <span className="avatar chat-widget-team" aria-hidden="true">
              <Headset size={18} />
            </span>
            <div>
              <strong>{t('widget.title')}</strong>
              <span>
                <i className="online-dot" />
                {t('widget.hereToHelp')}
              </span>
            </div>
            <button type="button" className="icon-btn" aria-label={t('widget.minimise')} onClick={() => dispatch(toggleWidget())}>
              <ChevronDown size={20} />
            </button>
          </div>

          {status === 'loading' && !conversation ? (
            <div className="chat-widget-thread chat-widget-loading">{t('widget.loading')}</div>
          ) : conversation ? (
            <>
              {/* Section: message thread (visitor on the right, agents on the left) */}
              <div className="chat-widget-thread" ref={threadRef}>
                <div className="widget-bubble is-agent">
                  <span className="widget-author">{t('widget.supportTeam')}</span>
                  <p>{t('widget.greeting', { name: conversation.contactName })}</p>
                </div>
                {messages.map((message) => (
                  <div
                    key={message.id}
                    className={`widget-bubble is-${message.sender}${message.pending ? ' is-pending' : ''}${message.failed ? ' is-failed' : ''}`}
                  >
                    {message.sender === 'agent' && <span className="widget-author">{message.author}</span>}
                    <MessageText text={message.text} />
                    <span className="widget-time">{message.failed ? t('widget.notSent') : formatClock(message.createdAt)}</span>
                  </div>
                ))}
                {teamTyping && !resolved && (
                  <div className="widget-bubble is-agent widget-typing" aria-live="polite" aria-label={t('widget.typing')}>
                    <i />
                    <i />
                    <i />
                  </div>
                )}
                {resolved && (
                  <div className="widget-notice">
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
                className="chat-widget-composer"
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
                <button type="submit" className="icon-btn" aria-label={t('thread.send')} disabled={!text.trim()}>
                  <Send size={18} />
                </button>
              </form>
            </>
          ) : (
            /* Section: pre-chat form (name, email, first message) shown before the chat starts */
            <form
              className="chat-widget-start"
              noValidate
              onSubmit={(event) => {
                event.preventDefault()
                startChat()
              }}
            >
              <p className="chat-widget-intro">
                {t('widget.intro')}
              </p>
              <label>
                {t('common.name')}
                <input className="input" value={form.name} onChange={updateField('name')} placeholder={t('widget.namePlaceholder')} maxLength={80} />
                {errors.name && <span className="field-error">{t(errors.name)}</span>}
              </label>
              <label>
                {t('common.email')}
                <input
                  className="input"
                  type="email"
                  value={form.email}
                  onChange={updateField('email')}
                  placeholder="you@example.com"
                />
                {errors.email && <span className="field-error">{t(errors.email)}</span>}
              </label>
              <label>
                {t('thread.message')}
                <textarea
                  className="input"
                  rows={3}
                  value={form.text}
                  onChange={updateField('text')}
                  placeholder={t('widget.howHelp')}
                  maxLength={1000}
                />
                {errors.text && <span className="field-error">{t(errors.text)}</span>}
              </label>
              <button type="submit" className="btn btn-primary" disabled={starting}>
                {starting ? <ButtonSpinner /> : <Send size={16} />}
                <span>{starting ? t('widget.starting') : t('widget.start')}</span>
              </button>
            </form>
          )}
        </div>
      )}

      {/* Section: floating launcher button that opens/closes the panel (badge = unread agent replies) */}
      <button
        type="button"
        className="chat-widget-launcher"
        aria-label={open ? t('widget.minimise') : t('widget.chatWithUs')}
        onClick={() => dispatch(toggleWidget())}
      >
        {open ? <ChevronDown size={22} /> : <MessageCircle size={22} />}
        {!open && unread > 0 && (
          <b className="chat-widget-unread" aria-label={t('widget.newReplies', { count: unread })}>
            {unread}
          </b>
        )}
      </button>
    </div>
  )
}
