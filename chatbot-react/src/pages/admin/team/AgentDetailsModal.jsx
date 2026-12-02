// Agent details modal (View): profile, account status and activity for one human agent, with Edit / Deactivate.
// Shows the table row at once and loads a fresh copy from the server (GET team/agents/:id) in the background.
// Styled by ./team.css (.teamDetails*) inside components/shared/Modal/Modal.
// Rendered by pages/admin/team/Team.jsx (row click or the row's View button).
import { useEffect, useState } from 'react'
import { CalendarDays, Clock, LogIn, Mail, Phone, Send, ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import Avatar from 'components/shared/Avatar/Avatar'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import Modal from 'components/shared/Modal/Modal'
import { formatDateTime } from 'helpers/formatTime'
import { fetchAgent } from 'store/thunks/teamThunk'
import { lastSignIn } from './agentFormat'
import AgentSessions from './AgentSessions'
import AgentStatusBadge from './AgentStatusBadge'
import InvitationBadge from './InvitationBadge'
import PresenceBadge from './PresenceBadge'

/**
 * Details for `agent` (the row's data). `onLoaded(agent)` receives the fresh copy so the table can update;
 * `onEdit` / `onDeactivate` / `onReactivate` hand the agent back to the page to open the matching dialog.
 * Used in: pages/admin/team/Team.jsx.
 */
export default function AgentDetailsModal({ agent: initial, onClose, onLoaded, onEdit, onDeactivate, onReactivate }) {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Agent shown: the row first, then the server's copy.
  const [agent, setAgent] = useState(initial)
  // 'loading' while fetching, 'ready' once fresh, 'failed' with `error` when the request failed.
  const [state, setState] = useState('loading')
  const [error, setError] = useState('')
  // Bumped by "Try again" to run the request again.
  const [attempt, setAttempt] = useState(0)
  const agentId = initial.id

  useEffect(() => {
    let active = true
    const request = dispatch(fetchAgent(agentId))
    request
      .unwrap()
      .then((fresh) => {
        if (!active) return
        setAgent(fresh)
        setState('ready')
        onLoaded(fresh)
      })
      .catch((message) => {
        if (!active) return
        setError(message)
        setState('failed')
      })
    return () => {
      active = false
      request.abort()
    }
  }, [dispatch, agentId, attempt, onLoaded])

  /**
   * Runs the details request again after a failure. Used in: this file ("Try again" button).
   */
  const retry = () => {
    setState('loading')
    setError('')
    setAttempt((current) => current + 1)
  }

  // 'active' here = not deactivated: a pending (invited) agent can still be edited or deactivated.
  const active = agent.status !== 'inactive'
  const details = [
    { icon: Mail, label: t('common.email'), value: <a href={`mailto:${agent.email}`} className="link">{agent.email}</a> },
    { icon: Phone, label: t('contacts.phone'), value: agent.phone || <span className="muted">{t('team.details.notAdded')}</span> },
    { icon: ShieldCheck, label: t('team.details.role'), value: t('team.details.roleValue') },
    { icon: Send, label: t('team.invitation'), value: <InvitationBadge invitation={agent.invitation} /> },
    { icon: LogIn, label: t('team.details.lastSignIn'), value: lastSignIn(agent.lastLoginAt) },
    { icon: CalendarDays, label: t('team.created'), value: formatDateTime(agent.createdAt) },
    { icon: Clock, label: t('team.details.updated'), value: formatDateTime(agent.updatedAt) },
  ]

  return (
    <Modal title={t('team.details.title')} onClose={onClose}>
      <div className="teamDetails">
        {/* Section: avatar, name and status */}
        <div className="teamDetailsHead">
          <Avatar name={agent.name} size="lg" />
          <div>
            <h3>{agent.name}</h3>
            <AgentStatusBadge status={agent.status} /> <PresenceBadge agentId={agent.id} />
          </div>
        </div>

        {/* Section: loading / error line for the fresh copy */}
        {state === 'loading' && (
          <p className="teamDetailsSync textSm muted" role="status">
            <ButtonSpinner /> {t('team.details.loading')}
          </p>
        )}
        {state === 'failed' && (
          <p className="teamDetailsSync" role="alert">
            <span className="fieldError">{t('team.details.loadFailed', { error: t(error) })}</span>
            <button type="button" className="btn btnGhost btnSm" onClick={retry}>
              {t('common.tryAgain')}
            </button>
          </p>
        )}

        {/* Section: contact details and account activity */}
        <dl className="teamDetailsList">
          {details.map(({ icon: Icon, label, value }) => (
            <div key={label}>
              <dt>
                <Icon size={15} /> {label}
              </dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>

        {!active && (
          <p className="textSm muted">{t('team.details.deactivatedNote')}</p>
        )}

        {/* Section: where the agent is signed in, and "sign out everywhere" (a pending agent has never signed in) */}
        {agent.status !== 'pending_verification' && <AgentSessions agentId={agent.id} name={agent.name} />}

        <div className="btnRow isEnd teamDetailsActions">
          {active ? (
            <button type="button" className="btn btnDanger" onClick={() => onDeactivate(agent)}>
              {t('team.deactivate')}
            </button>
          ) : (
            <button type="button" className="btn btnPrimary" onClick={() => onReactivate(agent)}>
              {t('team.reactivate')}
            </button>
          )}
          <button type="button" className="btn btnOutline" onClick={() => onEdit(agent)}>
            {t('common.edit')}
          </button>
          <button type="button" className="btn btnPrimary" onClick={onClose}>
            {t('common.close')}
          </button>
        </div>
      </div>
    </Modal>
  )
}
