// Live presence strip under the thread header: which teammates have this conversation open right now and whether
// they are typing a reply or a private note, so two people do not answer the same customer at once.
// Styled by ./conversations.css (.inbox-presence). Rendered by pages/admin/inbox/ConversationThread.jsx.
import { Eye, PenLine } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSelector } from 'react-redux'
import Avatar from 'components/shared/Avatar/Avatar'

// Stable empty list so the selector does not return a new array for conversations nobody else is viewing.
const NOBODY = []

/**
 * Joins names as "A", "A and B" or "A, B and 2 others" in the current language (`t` from useTranslation).
 * Used in: this file (sentence for viewers and typists).
 */
function nameList(t, names) {
  if (names.length === 1) return names[0]
  if (names.length === 2) return t('presence.pair', { first: names[0], second: names[1] })
  return t('presence.others', { names: names.slice(0, 2).join(', '), count: names.length - 2 })
}

/**
 * Presence strip for `conversationId`; renders nothing when the signed-in user is alone.
 * Used in: pages/admin/inbox/ConversationThread.jsx.
 */
export default function PresenceBar({ conversationId }) {
  const { t } = useTranslation()
  const userId = useSelector((store) => store.auth.user?.id)
  // Teammates in this conversation (store/slices/conversationSlice.js, from socket 'conversation:presence').
  const viewers = useSelector((store) => store.conversation.presence[conversationId] ?? NOBODY)
  const others = viewers.filter((viewer) => viewer.id !== userId)
  if (others.length === 0) return null

  const replying = others.filter((viewer) => viewer.typing === 'reply').map((viewer) => viewer.name)
  const noting = others.filter((viewer) => viewer.typing === 'note').map((viewer) => viewer.name)
  const watching = others.filter((viewer) => !viewer.typing).map((viewer) => viewer.name)
  const busy = replying.length > 0

  return (
    <div className={busy ? 'inbox-presence is-busy' : 'inbox-presence'} role="status" aria-live="polite">
      <span className="inbox-presence-avatars" aria-hidden="true">
        {others.slice(0, 3).map((viewer) => (
          <Avatar key={viewer.id} name={viewer.name} size="sm" />
        ))}
      </span>
      <span>
        {busy && (
          <strong>
            <PenLine size={13} /> {t('presence.replying', { names: nameList(t, replying), count: replying.length })}
          </strong>
        )}
        {noting.length > 0 && <span> {t('presence.noting', { names: nameList(t, noting), count: noting.length })}</span>}
        {watching.length > 0 && (
          <span>
            {' '}
            <Eye size={13} /> {t('presence.viewing', { names: nameList(t, watching), count: watching.length })}
          </span>
        )}
      </span>
    </div>
  )
}
