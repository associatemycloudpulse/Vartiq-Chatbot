// Invitation pill for a human agent: Accepted / Pending / Expired / Cancelled, using the shared .badge classes from assets/css/style.css.
// Rendered by pages/admin/team/Team.jsx (Invitation column) and pages/admin/team/AgentDetailsModal.jsx.
import { useTranslation } from 'react-i18next'
import { formatDateTime } from 'helpers/formatTime'

// Badge colour of each invitation status. Used in: this file.
const TONE = { accepted: 'badge-green', pending: 'badge-violet', expired: 'badge-amber', cancelled: '' }

/**
 * Badge for `invitation` ({ status, sentAt, expiresAt } from the server). A pending invitation shows when its link ends on hover.
 * Used in: Team.jsx, AgentDetailsModal.jsx.
 */
export default function InvitationBadge({ invitation }) {
  const { t } = useTranslation()
  const status = invitation?.status
  if (!status) return <span className="muted">-</span>
  const title = status === 'pending' && invitation.expiresAt ? t('team.invitationEnds', { time: formatDateTime(new Date(invitation.expiresAt).getTime()) }) : undefined
  return (
    <span className={`badge tag-dot ${TONE[status] ?? ''}`} title={title}>
      {t(`team.invitationStatus.${status}`)}
    </span>
  )
}
