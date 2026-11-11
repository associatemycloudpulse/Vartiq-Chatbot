// Activity log page (admin only): the audit trail of important admin and security actions, newest first. It is read-only:
// nothing here can add, change or delete an entry. The server filters and sends it a page at a time; "Load more" asks for
// the next page. Styled by ./activityLog.css (+ shared table / toolbar styles).
// Rendered at urls.activityLog ('/admin/activity-log') inside AdminLayout, behind AdminOnly (the API refuses other roles too).
import { useCallback, useEffect, useState } from 'react'
import { CircleAlert, ScrollText } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import Loader from 'components/shared/Loader/Loader'
import { useLatestRequest } from 'helpers/asyncAction'
import { formatDateTime } from 'helpers/formatTime'
import { isAbortError } from 'services/errorHandler'
import { fetchAuditLog } from 'store/thunks/auditThunk'
import { errorToast } from 'utils/toastMessage'
import { actionKey, categoryOf, metaParts } from './auditFormat'
import './activityLog.css'

// Wait after the last change of a filter before asking the server. Used in: this file (filter effect).
const FILTER_DELAY_MS = 300

// How often the log quietly reads its newest page, in milliseconds. Used in: this file (auto refresh effect).
const AUTO_REFRESH_MS = 30000

const NO_FILTERS = { action: '', actor: '', target: '', from: '', to: '' }

// Badge colour per group of actions. Used in: this file (rows).
const CATEGORY_BADGE = {
  auth: 'badge-amber',
  workspace: 'badge-red',
  channel: 'badge-violet',
  agent: 'badge-blue',
  conversation: 'badge-blue',
  demo_request: 'badge-green',
  demo_account: 'badge-green',
}

// Actors the server names itself (not an account): shown translated. Used in: this file (rows).
const PSEUDO_ACTORS = ['system', 'visitor']

// Facts whose value is an ISO date: shown as a date and time. Used in: this file (details).
const DATE_FACTS = ['accountExpiresAt']

/**
 * Activity log list with filters (action, who, what, from / to day) and "Load more".
 * Used in: routes/index.jsx (lazy-loaded route for urls.activityLog).
 */
export default function ActivityLog() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // What the person typed and picked; `applied` is the same a moment after the last change, and what the list was asked for.
  const [filters, setFilters] = useState(NO_FILTERS)
  const [applied, setApplied] = useState(NO_FILTERS)
  // "Try again" after a failed read adds one, so the same filters are read again.
  const [refresh, setRefresh] = useState(0)
  // The answer for one ask: { key, status: 'ready' | 'failed', entries, actions, nextCursor, error }. While its key is not the
  // current one the list is loading, so no state is set from inside the effect.
  const [page, setPage] = useState(null)
  const [loadingMore, setLoadingMore] = useState(false)
  // A newer filter, Refresh or Load more cancels the request still on its way, and leaving the page cancels the last one.
  const request = useLatestRequest()

  const key = JSON.stringify([applied, refresh])
  const loading = page?.key !== key
  // Days are read in this browser's time zone (minutes behind UTC, as the reports do).
  const [tzOffset] = useState(() => new Date().getTimezoneOffset())

  // Reads the first page whenever the applied filters change or Refresh is pressed.
  useEffect(() => {
    let current = true
    request(fetchAuditLog({ ...applied, tzOffset }))
      .unwrap()
      .then((answer) => {
        if (current) setPage({ key, status: 'ready', entries: answer.entries, actions: answer.actions ?? [], nextCursor: answer.hasMore ? answer.nextCursor : null })
      })
      .catch((message) => {
        if (isAbortError(message) || !current) return
        setPage({ key, status: 'failed', entries: [], actions: [], nextCursor: null, error: message })
      })
    return () => {
      current = false
    }
  }, [request, applied, key, tzOffset])

  // Keeps the log current without a button: every AUTO_REFRESH_MS, and when the tab is shown again, the newest page is read
  // quietly and the entries not listed yet are added at the top. The list is not replaced, so nothing flashes and the older
  // pages loaded below stay where they are. A failed quiet read is ignored; the next one tries again.
  useEffect(() => {
    const readNewest = () => {
      if (document.hidden) return
      dispatch(fetchAuditLog({ ...applied, tzOffset }))
        .unwrap()
        .then((answer) => {
          setPage((current) => {
            if (current?.status !== 'ready' || current.key !== key) return current
            const known = new Set(current.entries.map((entry) => entry.id))
            const added = answer.entries.filter((entry) => !known.has(entry.id))
            return added.length ? { ...current, entries: [...added, ...current.entries] } : current
          })
        })
        .catch(() => {})
    }
    const timer = setInterval(readNewest, AUTO_REFRESH_MS)
    document.addEventListener('visibilitychange', readNewest)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', readNewest)
    }
  }, [dispatch, applied, tzOffset, key])

  // Typing waits a moment after the last change before the list is asked for again.
  useEffect(() => {
    if (JSON.stringify(filters) === JSON.stringify(applied)) return undefined
    const timer = setTimeout(() => setApplied(filters), FILTER_DELAY_MS)
    return () => clearTimeout(timer)
  }, [filters, applied])

  /**
   * Adds the next page below the entries shown. Used in: this file (Load more button).
   */
  const loadMore = useCallback(async () => {
    setLoadingMore(true)
    try {
      const answer = await request(fetchAuditLog({ ...applied, tzOffset, before: page.nextCursor })).unwrap()
      setPage((current) => ({ ...current, entries: [...current.entries, ...answer.entries], nextCursor: answer.hasMore ? answer.nextCursor : null }))
    } catch (message) {
      if (!isAbortError(message)) errorToast(message)
    }
    setLoadingMore(false)
  }, [request, applied, tzOffset, page])

  const update = (field) => (event) => setFilters((current) => ({ ...current, [field]: event.target.value }))
  const filtered = Object.values(applied).some(Boolean)

  /** Text of a fact's name or value, translated when a translation exists and otherwise shown as it is. */
  const fact = (prefix, value) => (typeof value === 'string' ? t(`audit.${prefix}.${value}`, { defaultValue: value }) : value)

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>{t('admin.nav.activityLog')}</h1>
          <p>{t('audit.subtitle')}</p>
        </div>
      </div>

      <div className="card table-card">
        <div className="toolbar audit-toolbar">
          <label className="audit-field">
            <span>{t('audit.action')}</span>
            <select className="input" value={filters.action} onChange={update('action')}>
              <option value="">{t('audit.allActions')}</option>
              {(page?.actions ?? []).map((action) => (
                <option key={action} value={action}>
                  {t(actionKey(action), { defaultValue: action })}
                </option>
              ))}
            </select>
          </label>
          <label className="audit-field">
            <span>{t('audit.actor')}</span>
            <input className="input" value={filters.actor} onChange={update('actor')} placeholder={t('audit.actorPlaceholder')} maxLength={100} />
          </label>
          <label className="audit-field">
            <span>{t('audit.target')}</span>
            <input className="input" value={filters.target} onChange={update('target')} placeholder={t('audit.targetPlaceholder')} maxLength={100} />
          </label>
          <label className="audit-field">
            <span>{t('audit.from')}</span>
            <input className="input" type="date" value={filters.from} max={filters.to || undefined} onChange={update('from')} />
          </label>
          <label className="audit-field">
            <span>{t('audit.to')}</span>
            <input className="input" type="date" value={filters.to} min={filters.from || undefined} onChange={update('to')} />
          </label>
          {Object.values(filters).some(Boolean) && (
            <button type="button" className="btn btn-sm btn-outline" onClick={() => setFilters(NO_FILTERS)}>
              {t('audit.reset')}
            </button>
          )}
        </div>

        {loading ? (
          <div className="lazy-loader">
            <Loader label={t('audit.loading')} />
          </div>
        ) : page.status === 'failed' ? (
          <div className="empty-state" role="alert">
            <CircleAlert />
            <strong>{t('audit.loadFailed')}</strong>
            <span className="text-sm">{t(page.error)}</span>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setRefresh((count) => count + 1)}>
              {t('common.tryAgain')}
            </button>
          </div>
        ) : page.entries.length === 0 ? (
          <div className="empty-state">
            <ScrollText />
            <strong>{filtered ? t('audit.noMatch') : t('audit.empty')}</strong>
            <span className="muted text-sm">{filtered ? t('audit.noMatchHint') : t('audit.emptyHint')}</span>
          </div>
        ) : (
          <ul className="audit-list">
            {page.entries.map((entry) => {
              const category = categoryOf(entry.action)
              const facts = metaParts(entry.meta)
              return (
                <li key={entry.id} className="audit-item">
                  <div className="audit-main">
                    <span className={`badge ${CATEGORY_BADGE[category] ?? ''}`}>{t(`audit.categories.${category}`, { defaultValue: category })}</span>
                    <strong>{t(actionKey(entry.action), { defaultValue: entry.action })}</strong>
                    <span className="muted text-sm nowrap audit-time">{formatDateTime(entry.createdAt)}</span>
                  </div>
                  <div className="text-sm audit-who">
                    <span>
                      {PSEUDO_ACTORS.includes(entry.actorLabel) ? t(`audit.actors.${entry.actorLabel}`) : entry.actorLabel || t('audit.actors.system')}
                    </span>
                    <span className="muted">
                      {' → '}
                      {t(`audit.targets.${entry.targetType}`, { defaultValue: entry.targetType })}
                      {entry.targetLabel ? `: ${entry.targetLabel}` : ''}
                    </span>
                  </div>
                  {(facts.length > 0 || entry.ip) && (
                    <div className="audit-facts muted text-sm">
                      {facts.map(({ key: name, value }) => (
                        <span key={name} className="audit-fact">
                          {t(`audit.meta.${name}`, { defaultValue: name })}:{' '}
                          {Array.isArray(value)
                            ? value.map((item) => fact('values', item)).join(', ')
                            : typeof value === 'boolean'
                              ? t(value ? 'audit.yes' : 'audit.no')
                              : value === null
                                ? t('audit.none')
                                : DATE_FACTS.includes(name)
                                  ? formatDateTime(Date.parse(value))
                                  : fact('values', value)}
                        </span>
                      ))}
                      {entry.ip && <span className="audit-fact">IP: {entry.ip}</span>}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {!loading && page.status === 'ready' && page.nextCursor && (
          <button type="button" className="btn btn-outline btn-sm audit-load-more" disabled={loadingMore} onClick={loadMore}>
            {loadingMore ? t('common.loading') : t('audit.loadMore')}
          </button>
        )}
      </div>
    </div>
  )
}
