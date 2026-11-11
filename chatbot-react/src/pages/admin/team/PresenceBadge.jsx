// Online / Busy / Offline pill for one agent, kept live by the server's `team:presence` push (store.teamPresence), using
// the shared .badge classes from assets/css/style.css. Shows a dash for anyone the push does not cover (admins, inactive
// accounts) and until the first push arrives.
// Rendered by pages/admin/dashboard/Dashboard.jsx (Team workload), pages/admin/team/Team.jsx and AgentDetailsModal.jsx.
import { useTranslation } from 'react-i18next'
import { useSelector } from 'react-redux'

// Badge classes per presence. Used in: this file.
const TONE = {
  online: 'badge badge-green tag-dot',
  busy: 'badge badge-amber tag-dot',
  offline: 'badge badge-red tag-dot',
}

/**
 * Presence pill for the agent with id `agentId`.
 * Used in: Dashboard.jsx, Team.jsx, AgentDetailsModal.jsx.
 */
export default function PresenceBadge({ agentId }) {
  const { t } = useTranslation()
  const presence = useSelector((store) => store.teamPresence.byId[agentId]?.presence)
  if (!presence) return <span className="muted">—</span>
  return <span className={TONE[presence] ?? TONE.offline}>{t(`availability.${presence}`)}</span>
}
