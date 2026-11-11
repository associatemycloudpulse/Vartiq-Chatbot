// Live sign-ins of one agent for the admin (agent details): where and when each device signed in, and "Sign out everywhere".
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
 * Sessions of the agent `agentId`. `name` is used in the confirmation and the success message.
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
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => {
              setSessions(null)
              load()
            }}>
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
