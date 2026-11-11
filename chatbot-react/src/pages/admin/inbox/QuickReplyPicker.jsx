// Pop-up list of quick replies shown above the composer while the agent types "/shortcut".
// Keyboard handling (↑ ↓ Enter Tab Esc) lives in ConversationThread.jsx; this component only renders the list.
// Styled by ./conversations.css (.quick-picker). Rendered by pages/admin/inbox/ConversationThread.jsx.
import { Zap } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/**
 * Matching quick replies for the current "/query". `activeIndex` is highlighted; `onPick(reply)` inserts one.
 * Shows a hint when nothing matches. Used in: pages/admin/inbox/ConversationThread.jsx (composer).
 */
export default function QuickReplyPicker({ replies, query, activeIndex, onPick, onHover }) {
  const { t } = useTranslation()
  return (
    <div className="quick-picker" role="listbox" aria-label={t('quickReplies.title')}>
      <div className="quick-picker-head">
        <Zap size={13} /> {t('quickReplies.title')} {query && <span>· {t('quickReplies.matching', { query })}</span>}
      </div>
      {replies.length === 0 ? (
        <p className="quick-picker-empty">{t('quickReplies.noMatch', { query })}</p>
      ) : (
        replies.map((reply, index) => (
          <button
            key={reply.id}
            type="button"
            role="option"
            aria-selected={index === activeIndex}
            className={index === activeIndex ? 'quick-picker-item is-active' : 'quick-picker-item'}
            // mousedown (not click) keeps focus in the textarea.
            onMouseDown={(event) => {
              event.preventDefault()
              onPick(reply)
            }}
            onMouseEnter={() => onHover(index)}
          >
            <code>/{reply.shortcut}</code>
            <span>{reply.text}</span>
          </button>
        ))
      )}
    </div>
  )
}
