// SLA badge for a conversation: compares the conversation's age with the workspace's first-response / resolution
// targets (Settings → General, sent by the server in the overview as `sla`).
// Imported by: pages/admin/inbox/ConversationList.jsx and ConversationThread.jsx.
import i18n from 'locales/i18n'
import { unit } from './formatTime'

// A deadline closer than this (or than a quarter of its target) is shown as "due soon". Used in: this file (slaBadge).
const SOON_MINUTES = 15

/**
 * "8m", "2h 5m" or "3d" for a number of minutes.
 * Used in: this file (slaBadge).
 */
function span(minutes) {
  const total = Math.max(1, Math.round(minutes))
  if (total < 60) return unit('m', total)
  if (total < 1440) return `${unit('h', Math.floor(total / 60))}${total % 60 ? ` ${unit('m', total % 60)}` : ''}`
  return unit('d', Math.round(total / 1440))
}

/**
 * The SLA badge to show for a conversation, or null when there is nothing to say: { tone: 'breached' | 'soon', label }
 * (label in the current language).
 * Resolved and snoozed conversations are not chased. A late first reply stays a breach while the chat is open; otherwise
 * the next deadline is shown once it is close, or when it has passed.
 * Used in: pages/admin/inbox/ConversationList.jsx (row badge), ConversationThread.jsx (header).
 */
export function slaBadge(conversation, policy, now = Date.now()) {
  if (!policy?.enabled || ['resolved', 'snoozed'].includes(conversation.status)) return null
  const minute = 60 * 1000
  const firstDue = conversation.createdAt + policy.firstResponseMinutes * minute
  const resolveDue = conversation.createdAt + policy.resolutionMinutes * minute

  if (!conversation.firstReplyAt && now > firstDue) return { tone: 'breached', label: i18n.t('sla.firstReplyOverdue') }
  if (conversation.firstReplyAt && conversation.firstReplyAt > firstDue) return { tone: 'breached', label: i18n.t('sla.firstReplyLate') }
  if (now > resolveDue) return { tone: 'breached', label: i18n.t('sla.resolutionOverdue') }

  const [due, target, what] = conversation.firstReplyAt
    ? [resolveDue, policy.resolutionMinutes, 'sla.resolveIn']
    : [firstDue, policy.firstResponseMinutes, 'sla.replyIn']
  const left = (due - now) / minute
  if (left <= Math.max(SOON_MINUTES, target / 4)) return { tone: 'soon', label: i18n.t(what, { time: span(left) }) }
  return null
}
