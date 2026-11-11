// Active / Pending / Inactive pill for a human agent, using the shared .badge classes from assets/css/style.css.
// Rendered by pages/admin/team/Team.jsx (Status column) and pages/admin/team/AgentDetailsModal.jsx.
import { useTranslation } from 'react-i18next'

/**
 * Status badge for `status` ('active' | 'pending_verification' | 'inactive'). Pending = invited, has not set a password yet.
 * Used in: Team.jsx, AgentDetailsModal.jsx.
 */
export default function AgentStatusBadge({ status }) {
  const { t } = useTranslation()
  if (status === 'pending_verification') return <span className="badge badge-violet tag-dot">{t('team.pending')}</span>
  return status === 'active' ? (
    <span className="badge badge-green tag-dot">{t('team.active')}</span>
  ) : (
    <span className="badge tag-dot">{t('team.inactive')}</span>
  )
}
