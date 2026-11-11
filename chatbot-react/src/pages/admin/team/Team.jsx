// Team page (admin only): every human support agent in a searchable table with status filters, plus Create, View,
// Edit, Deactivate and Delete. Agents are the inbox teammates (role "agent").
// Styled by ./team.css (+ shared .page / .table / .toolbar / .stat-grid styles from dashboardLayout.css).
// Rendered by src/routes/index.jsx at urls.team ('/admin/team') inside AdminLayout, behind AdminOnly.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CircleAlert, Eye, Mail, Pencil, Search, Trash2, UserCheck, UserCog, UserPlus, UserX } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import Avatar from 'components/shared/Avatar/Avatar'
import { useConfirmation } from 'components/shared/ConfirmationModal/useConfirmation'
import Loader from 'components/shared/Loader/Loader'
import { formatDate } from 'helpers/formatTime'
import { getErrorMessage } from 'services/errorHandler'
import { deactivateAgent, deleteAgent, fetchAgent, fetchAgents, reactivateAgent, sendAgentSetupCode } from 'store/thunks/teamThunk'
import { errorToast, successToast } from 'utils/toastMessage'
import AgentDetailsModal from './AgentDetailsModal'
import AgentFormModal from './AgentFormModal'
import AgentStatusBadge from './AgentStatusBadge'
import InvitationBadge from './InvitationBadge'
import PresenceBadge from './PresenceBadge'
import { byName, lastSignIn, searchText } from './agentFormat'
import './team.css'

// How often the agent list reloads by itself, in milliseconds. Used in: this file (auto refresh effect).
const AUTO_REFRESH_MS = 30000

// Status filter options above the table (label: translation key). Used in: this file (segmented control, filtering).
const STATUS_FILTERS = [
  { id: 'all', label: 'status.all' },
  { id: 'active', label: 'team.active' },
  { id: 'pending_verification', label: 'team.pending' },
  { id: 'inactive', label: 'team.inactive' },
]

/**
 * Team page component. Keeps the agent list in component state (like the other team screens) and opens one dialog
 * at a time: `dialog` = { type: 'create' | 'view' | 'edit', agent? } or null. Deactivate and Delete use the shared confirmation
 * dialog (components/shared/ConfirmationModal).
 * Used in: routes/index.jsx (lazy-loaded route for urls.team).
 */
export default function Team() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Every agent from GET team/agents (active and inactive), sorted by name.
  const [agents, setAgents] = useState([])
  // 'loading' until the first response, then 'succeeded' or 'failed' (with `loadError`).
  const [status, setStatus] = useState('loading')
  const [loadError, setLoadError] = useState('')
  // Toolbar filters.
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  // Open dialog (see component doc).
  const [dialog, setDialog] = useState(null)
  // The deactivate / delete confirmation (it runs the request itself, one at a time, with its own spinner).
  const { confirmDelete, dialog: confirmDialog } = useConfirmation()
  // True once a list has been shown, so later load failures keep the table (toast) instead of the error state.
  const loadedRef = useRef(false)

  /**
   * Shows a freshly loaded agent list. Used in: this file (first load effect and loadAgents).
   */
  const showList = useCallback((list) => {
    setAgents([...list].sort(byName))
    setLoadError('')
    setStatus('succeeded')
    loadedRef.current = true
  }, [])

  /**
   * A load failure before anything was shown switches to the error state; a failure on refresh keeps the current
   * table and shows a toast instead. Used in: this file (first load effect and loadAgents).
   */
  const showLoadError = useCallback((message) => {
    setLoadError(message)
    if (loadedRef.current) errorToast(message)
    else setStatus('failed')
  }, [])

  /**
   * Reloads the agent list (GET team/agents). Used in: this file (Retry).
   */
  const loadAgents = () => dispatch(fetchAgents()).unwrap().then(showList, showLoadError)

  // First load; a response that arrives after leaving the page is ignored.
  useEffect(() => {
    let active = true
    const request = dispatch(fetchAgents())
    request
      .unwrap()
      .then(
        (list) => active && showList(list),
        (message) => active && showLoadError(message),
      )
    return () => {
      active = false
      request.abort()
    }
  }, [dispatch, showList, showLoadError])

  // Keeps the list current without a button: reloads every AUTO_REFRESH_MS and when the tab becomes visible again.
  // Background failures are ignored (the next attempt tries again); only the first load shows an error.
  useEffect(() => {
    const reload = () => {
      if (document.hidden) return
      dispatch(fetchAgents()).unwrap().then(showList, () => {})
    }
    const timer = setInterval(reload, AUTO_REFRESH_MS)
    document.addEventListener('visibilitychange', reload)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', reload)
    }
  }, [dispatch, showList])

  /**
   * Retries the first load after it failed. Used in: this file (error state "Try again").
   */
  const retry = () => {
    setStatus('loading')
    loadAgents()
  }

  /**
   * Puts an agent returned by the server into the list (replacing the old row, or adding a new one), kept sorted.
   * Stable so AgentDetailsModal can use it in an effect.
   * Used in: this file (after create / edit / deactivate) and AgentDetailsModal (fresh details).
   */
  const replaceAgent = useCallback((next) => {
    setAgents((current) => [...current.filter((agent) => agent.id !== next.id), next].sort(byName))
  }, [])

  /**
   * Opens the deactivate dialog; once confirmed the agent's row is updated.
   * Used in: this file (rowAction, AgentDetailsModal onDeactivate).
   */
  const askDeactivate = (agent) =>
    confirmDelete({
      title: t('team.deactivateTitle'),
      recordType: t('team.recordType'),
      recordName: agent.name,
      message: agent.email,
      consequences: [t('team.deactivate1'), t('team.deactivate2'), t('team.deactivate3')],
      irreversible: false,
      confirmLabel: t('team.deactivate'),
      onConfirm: async () => replaceAgent(await dispatch(deactivateAgent(agent.id)).unwrap()),
      successMessage: t('team.deactivated', { name: agent.name }),
    })

  /**
   * Switches a deactivated agent back on (no confirmation needed: nothing is lost) and updates the row. An agent who never set a password
   * comes back as pending, which the message says.
   * Used in: this file (rowAction, AgentDetailsModal onReactivate).
   */
  const reactivate = async (agent) => {
    try {
      const next = await dispatch(reactivateAgent(agent.id)).unwrap()
      replaceAgent(next)
      successToast(t(next.status === 'active' ? 'team.reactivated' : 'team.reactivatedPending', { name: agent.name }))
    } catch (error) {
      errorToast(getErrorMessage(error))
    }
  }

  /**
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
   * Opens the permanent-delete dialog (the agent's name has to be typed); once confirmed the row is dropped.
   * Used in: this file (rowAction).
   */
  const askDelete = (agent) =>
    confirmDelete({
      title: t('team.deleteTitle'),
      recordType: t('team.recordType'),
      recordName: agent.name,
      message: agent.email,
      consequences: [<Trans key="delete1" i18nKey="team.delete1" components={{ b: <strong /> }} />, t('team.delete2'), t('team.delete3'), t('team.delete4')],
      requireText: agent.name,
      confirmLabel: t('team.deleteAgent'),
      onConfirm: async () => {
        await dispatch(deleteAgent(agent.id)).unwrap()
        setAgents((current) => current.filter((row) => row.id !== agent.id))
      },
      successMessage: t('contacts.deleted', { name: agent.name }),
    })

  /**
   * Saves the agent returned by the form and closes it. Used in: this file (AgentFormModal onSaved).
   */
  const onSaved = (agent) => {
    replaceAgent(agent)
    setDialog(null)
  }

  const closeDialog = useCallback(() => setDialog(null), [])

  // Counts per status (stat cards and filter labels) and the rows matching the filters.
  const counts = useMemo(
    () => ({
      all: agents.length,
      active: agents.filter((agent) => agent.status === 'active').length,
      pending_verification: agents.filter((agent) => agent.status === 'pending_verification').length,
      inactive: agents.filter((agent) => agent.status === 'inactive').length,
      neverSignedIn: agents.filter((agent) => !agent.lastLoginAt).length,
    }),
    [agents],
  )
  const query = search.trim().toLowerCase()
  const visible = useMemo(
    () =>
      agents
        .filter((agent) => statusFilter === 'all' || agent.status === statusFilter)
        .filter((agent) => !query || searchText(agent).includes(query)),
    [agents, statusFilter, query],
  )
  const filtered = Boolean(query) || statusFilter !== 'all'

  /**
   * Row action buttons stop the click from also opening the details (the whole row opens them).
   * Used in: this file (View / Edit / Deactivate / Delete buttons).
   */
  const rowAction = (type, agent) => (event) => {
    event.stopPropagation()
    if (type === 'deactivate') askDeactivate(agent)
    else if (type === 'reactivate') reactivate(agent)
    else if (type === 'resend') resendInvitation(agent)
    else if (type === 'delete') askDelete(agent)
    else setDialog({ type, agent })
  }

  return (
    <div className="page">
      {/* Section: page header with Add agent */}
      <div className="page-header">
        <div>
          <h1>{t('admin.nav.team')}</h1>
          <p>{t('team.subtitle')}</p>
        </div>
        <div className="page-header-actions">
          <button type="button" className="btn btn-primary" onClick={() => setDialog({ type: 'create' })}>
            <UserPlus size={16} /> {t('team.add')}
          </button>
        </div>
      </div>

      {/* Section: summary cards */}
      {status === 'succeeded' && (
        <div className="stat-grid">
          <div className="card stat-card">
            <span>{t('team.total')}</span>
            <strong>{counts.all}</strong>
          </div>
          <div className="card stat-card">
            <span>{t('team.active')}</span>
            <strong>{counts.active}</strong>
          </div>
          <div className="card stat-card">
            <span>{t('team.inactive')}</span>
            <strong>{counts.inactive}</strong>
          </div>
          <div className="card stat-card">
            <span>{t('team.neverSignedIn')}</span>
            <strong>{counts.neverSignedIn}</strong>
          </div>
        </div>
      )}

      {/* Section: toolbar (search + status filter) and the agents table */}
      <div className="card table-card">
        <div className="toolbar">
          <div className="input-icon">
            <Search />
            <input
              className="input"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t('team.searchPlaceholder')}
              aria-label={t('team.searchLabel')}
            />
          </div>
          <div className="segmented team-filter" role="radiogroup" aria-label={t('inbox.filterStatus')}>
            {STATUS_FILTERS.map((filter) => (
              <button
                key={filter.id}
                type="button"
                role="radio"
                aria-checked={statusFilter === filter.id}
                className={statusFilter === filter.id ? 'is-active' : ''}
                onClick={() => setStatusFilter(filter.id)}
              >
                {t(filter.label)}
                {status === 'succeeded' && <span className="team-filter-count">{counts[filter.id]}</span>}
              </button>
            ))}
          </div>
        </div>

        {status === 'loading' ? (
          <div className="lazy-loader">
            <Loader label={t('team.loading')} />
          </div>
        ) : status === 'failed' ? (
          <div className="empty-state" role="alert">
            <CircleAlert />
            <strong>{t('team.loadFailed')}</strong>
            <span className="text-sm">{t(loadError)}</span>
            <button type="button" className="btn btn-outline btn-sm" onClick={retry}>
              {t('common.tryAgain')}
            </button>
          </div>
        ) : visible.length === 0 ? (
          <div className="empty-state">
            <UserCog />
            {filtered ? (
              <>
                <strong>{t('team.noMatch')}</strong>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => {
                    setSearch('')
                    setStatusFilter('all')
                  }}
                >
                  {t('team.clearFilters')}
                </button>
              </>
            ) : (
              <>
                <strong>{t('team.empty')}</strong>
                <span className="text-sm">{t('team.emptyText')}</span>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setDialog({ type: 'create' })}>
                  <UserPlus size={14} /> {t('team.add')}
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table team-table">
              <thead>
                <tr>
                  <th>{t('roles.agent')}</th>
                  <th className="hide-xs">{t('common.email')}</th>
                  <th className="hide-sm">{t('team.phone')}</th>
                  <th>{t('contactPanel.status')}</th>
                  <th className="hide-sm">{t('team.invitation')}</th>
                  <th className="hide-sm">{t('availability.column')}</th>
                  <th className="hide-sm">{t('team.lastLogin')}</th>
                  <th className="hide-sm">{t('team.created')}</th>
                  <th className="team-actions-col">
                    <span className="sr-only">{t('team.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((agent) => {
                  // Only a deactivated agent is dimmed; a pending (invited) one can still be edited, sent a new code or deactivated.
                  const active = agent.status !== 'inactive'
                  return (
                    <tr key={agent.id} className={active ? 'is-clickable' : 'is-clickable is-inactive'} onClick={() => setDialog({ type: 'view', agent })}>
                      <td>
                        <div className="cell-user">
                          <Avatar name={agent.name} size="sm" />
                          <div>
                            <strong>{agent.name}</strong>
                          </div>
                        </div>
                      </td>
                      <td className="hide-xs team-email">{agent.email}</td>
                      <td className="hide-sm nowrap">{agent.phone || <span className="muted">-</span>}</td>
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
                      <td className="hide-sm muted nowrap">{formatDate(agent.createdAt)}</td>
                      <td className="team-actions-col">
                        <div className="team-actions">
                          <button type="button" className="icon-btn" title={t('team.viewDetails')} aria-label={t('team.viewName', { name: agent.name })} onClick={rowAction('view', agent)}>
                            <Eye size={16} />
                          </button>
                          <button type="button" className="icon-btn" title={t('common.edit')} aria-label={t('team.editName', { name: agent.name })} onClick={rowAction('edit', agent)}>
                            <Pencil size={16} />
                          </button>
                          {agent.status === 'pending_verification' && (
                            <button type="button" className="icon-btn" title={t('team.resendInvitation')} aria-label={t('team.resendInvitationName', { name: agent.name })} onClick={rowAction('resend', agent)}>
                              <Mail size={16} />
                            </button>
                          )}
                          {active ? (
                            <button type="button" className="icon-btn team-danger" title={t('team.deactivate')} aria-label={t('team.deactivateName', { name: agent.name })} onClick={rowAction('deactivate', agent)}>
                              <UserX size={16} />
                            </button>
                          ) : (
                            <button type="button" className="icon-btn" title={t('team.reactivate')} aria-label={t('team.reactivateName', { name: agent.name })} onClick={rowAction('reactivate', agent)}>
                              <UserCheck size={16} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="icon-btn team-danger"
                            title={t('team.deletePermanently')}
                            aria-label={t('common.deleteName', { name: agent.name })}
                            onClick={rowAction('delete', agent)}
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Section: dialogs (one at a time) */}
      {dialog?.type === 'create' && <AgentFormModal onClose={closeDialog} onSaved={onSaved} />}
      {dialog?.type === 'edit' && <AgentFormModal agent={dialog.agent} onClose={closeDialog} onSaved={onSaved} />}
      {dialog?.type === 'view' && (
        <AgentDetailsModal
          agent={dialog.agent}
          onClose={closeDialog}
          onLoaded={replaceAgent}
          onEdit={(agent) => setDialog({ type: 'edit', agent })}
          onDeactivate={(agent) => {
            setDialog(null)
            askDeactivate(agent)
          }}
          onReactivate={(agent) => {
            setDialog(null)
            reactivate(agent)
          }}
        />
      )}
      {confirmDialog}
    </div>
  )
}
