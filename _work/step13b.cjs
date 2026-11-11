const edit = require('./edit.cjs')

// ---------- thunks ----------
let f = 'src/store/thunks/teamThunk.js'
edit(f, `/**
 * Permanently deletes an agent;`, `/**
 * The live sign-ins of an agent ([{ id, ip, userAgent, lastSeenAt, createdAt, expiresAt }], newest first). Never cached: the list must be current.
 * API: GET team/agents/:id/sessions. Admin only.
 * Used in: pages/admin/team/AgentSessions.jsx.
 */
export const fetchAgentSessions = createApiThunk('team/fetchAgentSessions', (id, { signal }) => apiGet(\`\${agentPath(id)}/sessions\`, {}, { signal }))

/**
 * Signs the agent out everywhere: ends every live session and closes their inbox connection; resolves with { revoked }.
 * API: POST team/agents/:id/sessions/revoke. Admin only.
 * Used in: pages/admin/team/AgentSessions.jsx ("Sign out everywhere").
 */
export const revokeAgentSessions = createApiThunk('team/revokeAgentSessions', (id) => apiPost(\`\${agentPath(id)}/sessions/revoke\`, {}))

/**
 * Permanently deletes an agent;`)

// ---------- helpers ----------
f = 'src/pages/admin/team/agentFormat.js'
edit(f, `/**
 * Sorts agents by name`, `/**
 * A short, readable device name from a browser's user-agent text, such as "Chrome on Windows". Unknown text gives "Unknown device".
 * Used in: AgentSessions.jsx (one line per live sign-in).
 */
export const deviceLabel = (userAgent) => {
  const text = String(userAgent ?? '')
  const browser = /Edg\\//.test(text) ? 'Edge' : /OPR\\/|Opera/.test(text) ? 'Opera' : /Firefox\\//.test(text) ? 'Firefox' : /Chrome\\/|CriOS/.test(text) ? 'Chrome' : /Safari\\//.test(text) ? 'Safari' : ''
  const system = /Windows/.test(text) ? 'Windows' : /Android/.test(text) ? 'Android' : /iPhone|iPad|iPod/.test(text) ? 'iOS' : /Mac OS X|Macintosh/.test(text) ? 'macOS' : /Linux/.test(text) ? 'Linux' : ''
  if (browser && system) return \`\${browser} on \${system}\`
  return browser || system || 'Unknown device'
}

/**
 * Sorts agents by name`)

// ---------- invitation badge ----------
const fs = require('fs')
fs.writeFileSync('src/pages/admin/team/InvitationBadge.jsx', `// Invitation pill for a human agent: Accepted / Pending / Expired / Cancelled, using the shared .badge classes from assets/css/style.css.
// Rendered by pages/admin/team/Team.jsx (Invitation column) and pages/admin/team/AgentDetailsModal.jsx.
import { useTranslation } from 'react-i18next'
import { formatDateTime } from 'helpers/formatTime'

// Badge colour of each invitation status. Used in: this file.
const TONE = { accepted: 'badge-green', pending: 'badge-violet', expired: 'badge-amber', cancelled: '' }

/**
 * Badge for \`invitation\` ({ status, sentAt, expiresAt } from the server). A pending invitation shows when its link ends on hover.
 * Used in: Team.jsx, AgentDetailsModal.jsx.
 */
export default function InvitationBadge({ invitation }) {
  const { t } = useTranslation()
  const status = invitation?.status
  if (!status) return <span className="muted">-</span>
  const title = status === 'pending' && invitation.expiresAt ? t('team.invitationEnds', { time: formatDateTime(new Date(invitation.expiresAt).getTime()) }) : undefined
  return (
    <span className={\`badge tag-dot \${TONE[status] ?? ''}\`} title={title}>
      {t(\`team.invitationStatus.\${status}\`)}
    </span>
  )
}
`)

// ---------- sessions panel ----------
fs.writeFileSync('src/pages/admin/team/AgentSessions.jsx', `// Live sign-ins of one agent for the admin (agent details): where and when each device signed in, and "Sign out everywhere".
// Data: GET team/agents/:id/sessions; ending them: POST team/agents/:id/sessions/revoke (the server also closes the agent's inbox connection).
// Rendered by pages/admin/team/AgentDetailsModal.jsx.
import { useCallback, useEffect, useState } from 'react'
import { MonitorSmartphone } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import { formatDateTime, relativeTime } from 'helpers/formatTime'
import { getErrorMessage } from 'services/errorHandler'
import { fetchAgentSessions, revokeAgentSessions } from 'store/thunks/teamThunk'
import { errorToast, successToast } from 'utils/toastMessage'
import { deviceLabel } from './agentFormat'

/**
 * Sessions of the agent \`agentId\`. \`name\` is used in the confirmation and the success message.
 * Used in: AgentDetailsModal.jsx.
 */
export default function AgentSessions({ agentId, name }) {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // null while loading, then the list; 'failed' when it could not be loaded.
  const [sessions, setSessions] = useState(null)
  // 'confirm' shows the "are you sure" line, 'working' while the request runs.
  const [step, setStep] = useState('idle')

  const load = useCallback(() => {
    setSessions(null)
    const request = dispatch(fetchAgentSessions(agentId))
    request
      .unwrap()
      .then((list) => setSessions(list))
      .catch((error) => {
        if (error?.name !== 'AbortError') setSessions('failed')
      })
    return request
  }, [dispatch, agentId])

  useEffect(() => {
    const request = load()
    return () => request.abort()
  }, [load])

  /**
   * Ends every sign-in of the agent, then shows the (now empty) list. Used in: this file (confirm button).
   */
  const signOutEverywhere = async () => {
    setStep('working')
    try {
      const { revoked } = await dispatch(revokeAgentSessions(agentId)).unwrap()
      successToast(t('team.sessions.ended', { count: revoked, name }))
      setSessions([])
    } catch (error) {
      errorToast(getErrorMessage(error))
    } finally {
      setStep('idle')
    }
  }

  const list = Array.isArray(sessions) ? sessions : []

  return (
    <section className="team-sessions" aria-labelledby="team-sessions-title">
      <h4 id="team-sessions-title">
        <MonitorSmartphone size={15} /> {t('team.sessions.title')}
        {Array.isArray(sessions) && <span className="muted"> ({list.length})</span>}
      </h4>

      {sessions === null && (
        <p className="text-sm muted" role="status">
          <ButtonSpinner /> {t('team.sessions.loading')}
        </p>
      )}
      {sessions === 'failed' && (
        <p className="text-sm" role="alert">
          <span className="field-error">{t('team.sessions.loadFailed')}</span>{' '}
          <button type="button" className="btn btn-ghost btn-sm" onClick={load}>
            {t('common.tryAgain')}
          </button>
        </p>
      )}
      {Array.isArray(sessions) && list.length === 0 && <p className="text-sm muted">{t('team.sessions.empty')}</p>}

      {list.length > 0 && (
        <ul className="team-session-list">
          {list.map((session) => (
            <li key={session.id}>
              <strong>{deviceLabel(session.userAgent)}</strong>
              <span className="muted text-sm">
                {session.ip || t('team.sessions.unknownIp')} · {t('team.sessions.signedInAt', { time: formatDateTime(new Date(session.createdAt).getTime()) })} · {t('team.sessions.lastSeen', { time: relativeTime(new Date(session.lastSeenAt).getTime()) })}
              </span>
            </li>
          ))}
        </ul>
      )}

      {list.length > 0 &&
        (step === 'idle' ? (
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setStep('confirm')}>
            {t('team.sessions.signOutAll')}
          </button>
        ) : (
          <div className="team-session-confirm" role="alertdialog" aria-label={t('team.sessions.signOutAll')}>
            <span className="text-sm">{t('team.sessions.confirm', { count: list.length, name })}</span>
            <button type="button" className="btn btn-danger btn-sm" onClick={signOutEverywhere} disabled={step === 'working'}>
              {step === 'working' ? <ButtonSpinner /> : t('team.sessions.confirmYes')}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStep('idle')} disabled={step === 'working'}>
              {t('common.cancel')}
            </button>
          </div>
        ))}
    </section>
  )
}
`)

// ---------- details modal ----------
f = 'src/pages/admin/team/AgentDetailsModal.jsx'
edit(f, `import { fetchAgent } from 'store/thunks/teamThunk'
import { lastSignIn } from './agentFormat'
import AgentStatusBadge from './AgentStatusBadge'`, `import { fetchAgent } from 'store/thunks/teamThunk'
import { lastSignIn } from './agentFormat'
import AgentSessions from './AgentSessions'
import AgentStatusBadge from './AgentStatusBadge'
import InvitationBadge from './InvitationBadge'`)
edit(f, `    { icon: ShieldCheck, label: t('team.details.role'), value: t('team.details.roleValue') },`, `    { icon: ShieldCheck, label: t('team.details.role'), value: t('team.details.roleValue') },
    { icon: Send, label: t('team.invitation'), value: <InvitationBadge invitation={agent.invitation} /> },`)
edit(f, `import { CalendarDays, Clock, LogIn, Mail, Phone, ShieldCheck } from 'lucide-react'`, `import { CalendarDays, Clock, LogIn, Mail, Phone, Send, ShieldCheck } from 'lucide-react'`)
edit(f, `        {!active && (
          <p className="text-sm muted">{t('team.details.deactivatedNote')}</p>
        )}
`, `        {!active && (
          <p className="text-sm muted">{t('team.details.deactivatedNote')}</p>
        )}

        {/* Section: where the agent is signed in, and "sign out everywhere" (a pending agent has never signed in) */}
        {agent.status !== 'pending_verification' && <AgentSessions agentId={agent.id} name={agent.name} />}
`)

// ---------- Team page ----------
f = 'src/pages/admin/team/Team.jsx'
edit(f, `import { CircleAlert, Eye, Pencil, Search, Trash2, UserCheck, UserCog, UserPlus, UserX } from 'lucide-react'`, `import { CircleAlert, Eye, Mail, Pencil, Search, Trash2, UserCheck, UserCog, UserPlus, UserX } from 'lucide-react'`)
edit(f, `import { deactivateAgent, deleteAgent, fetchAgents, reactivateAgent } from 'store/thunks/teamThunk'`, `import { deactivateAgent, deleteAgent, fetchAgent, fetchAgents, reactivateAgent, sendAgentSetupCode } from 'store/thunks/teamThunk'`)
edit(f, `import AgentStatusBadge from './AgentStatusBadge'`, `import AgentStatusBadge from './AgentStatusBadge'
import InvitationBadge from './InvitationBadge'`)
edit(f, `  /**
   * Opens the permanent-delete dialog`, `  /**
   * Emails a pending agent a new invitation link (the old link stops working) and refreshes the row. The server allows one a minute.
   * Used in: this file (rowAction).
   */
  const resendInvitation = async (agent) => {
    try {
      const sent = await dispatch(sendAgentSetupCode(agent.id)).unwrap()
      successToast(t('team.form.inviteResent', { email: sent.email }))
      replaceAgent(await dispatch(fetchAgent(agent.id)).unwrap())
    } catch (error) {
      errorToast(getErrorMessage(error))
    }
  }

  /**
   * Opens the permanent-delete dialog`)
edit(f, `    else if (type === 'reactivate') reactivate(agent)`, `    else if (type === 'reactivate') reactivate(agent)
    else if (type === 'resend') resendInvitation(agent)`)
edit(f, `                  <th>{t('roles.agent')}</th>
                  <th className="hide-xs">{t('common.email')}</th>
                  <th>{t('contactPanel.status')}</th>
                  <th>{t('availability.column')}</th>
                  <th className="hide-sm">{t('team.created')}</th>`, `                  <th>{t('roles.agent')}</th>
                  <th className="hide-xs">{t('common.email')}</th>
                  <th className="hide-sm">{t('team.phone')}</th>
                  <th>{t('contactPanel.status')}</th>
                  <th className="hide-sm">{t('team.invitation')}</th>
                  <th className="hide-sm">{t('availability.column')}</th>
                  <th className="hide-sm">{t('team.lastLogin')}</th>
                  <th className="hide-sm">{t('team.created')}</th>`)
edit(f, `                          <div>
                            <strong>{agent.name}</strong>
                            <span>{lastSignIn(agent.lastLoginAt)}</span>
                          </div>`, `                          <div>
                            <strong>{agent.name}</strong>
                          </div>`)
edit(f, `                      <td>
                        <AgentStatusBadge status={agent.status} />
                      </td>
                      <td>
                        <PresenceBadge agentId={agent.id} />
                      </td>
                      <td className="hide-sm muted nowrap">{formatDate(agent.createdAt)}</td>`, `                      <td className="hide-sm nowrap">{agent.phone || <span className="muted">-</span>}</td>
                      <td>
                        <AgentStatusBadge status={agent.status} />
                      </td>
                      <td className="hide-sm">
                        <InvitationBadge invitation={agent.invitation} />
                      </td>
                      <td className="hide-sm">
                        <PresenceBadge agentId={agent.id} />
                      </td>
                      <td className="hide-sm muted nowrap">{lastSignIn(agent.lastLoginAt)}</td>
                      <td className="hide-sm muted nowrap">{formatDate(agent.createdAt)}</td>`)
// the row actions: Resend for pending, Activate for inactive, Deactivate for active and pending
edit(f, `                          {active ? (
                            <button type="button" className="icon-btn team-danger" title={t('team.deactivate')}`, `                          {agent.status === 'pending_verification' && (
                            <button type="button" className="icon-btn" title={t('team.resendInvitation')} aria-label={t('team.resendInvitationName', { name: agent.name })} onClick={rowAction('resend', agent)}>
                              <Mail size={16} />
                            </button>
                          )}
                          {active ? (
                            <button type="button" className="icon-btn team-danger" title={t('team.deactivate')}`)

// ---------- locale ----------
f = 'src/locales/en.json'
edit(f, `    "reactivate": "Reactivate",
    "reactivateName": "Reactivate {{name}}",`, `    "reactivate": "Activate",
    "reactivateName": "Activate {{name}}",
    "phone": "Phone",
    "invitation": "Invitation",
    "lastLogin": "Last login",
    "resendInvitation": "Resend invitation",
    "resendInvitationName": "Resend invitation to {{name}}",
    "invitationEnds": "The link works until {{time}}",
    "invitationStatus": {
      "accepted": "Accepted",
      "pending": "Pending",
      "expired": "Expired",
      "cancelled": "Cancelled"
    },
    "sessions": {
      "title": "Live sign-ins",
      "loading": "Loading sign-ins…",
      "loadFailed": "Could not load the sign-ins.",
      "empty": "Not signed in anywhere right now.",
      "unknownIp": "Unknown address",
      "signedInAt": "signed in {{time}}",
      "lastSeen": "last active {{time}}",
      "signOutAll": "Sign out everywhere",
      "confirm": "End all {{count}} sign-ins of {{name}}? They are signed out right away and can sign in again with their password.",
      "confirmYes": "Yes, sign out",
      "ended": "{{name}} was signed out everywhere ({{count}} sign-ins ended)."
    },`)
