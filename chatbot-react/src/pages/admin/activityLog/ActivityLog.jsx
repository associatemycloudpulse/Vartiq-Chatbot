// Activity log page (admin only): the audit trail of important admin and security actions, newest first. It is read-only:
// nothing here can add, change or delete an entry. The server filters and sends it a page at a time; "Load more" asks for
// the next page. Styled by ./activityLog.css (+ shared table / toolbar styles).
// Rendered at urls.activityLog ('/admin/activity-log') inside AdminLayout, behind AdminOnly (the API refuses other roles too).
import { useCallback, useEffect, useState } from 'react'
import { CircleAlert, Clock, Globe, KeyRound, MessagesSquare, Plug, ScrollText, ShieldAlert, UserCheck, UserCog, UserRound, Presentation } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import Loader from 'components/shared/Loader/Loader'
import { useLatestRequest } from 'helpers/asyncAction'
import { formatClock, formatDate, formatDateTime, relativeTime } from 'helpers/formatTime'
import { isAbortError } from 'services/errorHandler'
import { fetchAuditLog } from 'store/thunks/auditThunk'
import { errorToast } from 'utils/toastMessage'
import { actionKey, categoryOf, groupByDay, metaParts, softBreaks } from './auditFormat'
import './activityLog.css'

// Wait after the last change of a filter before asking the server. Used in: this file (filter effect).
const FILTER_DELAY_MS = 300

// How often the log quietly reads its newest page, in milliseconds. Used in: this file (auto refresh effect).
const AUTO_REFRESH_MS = 30000

const NO_FILTERS = { action: '', actor: '', target: '', from: '', to: '' }

// Badge colour per group of actions. Used in: this file (rows).
const CATEGORY_BADGE = {
  auth: 'badgeAmber',
  workspace: 'badgeRed',
  channel: 'badgeViolet',
  agent: 'badgeBlue',
  conversation: 'badgeBlue',
  demo_request: 'badgeGreen',
  demo_account: 'badgeGreen',
}

// Icon and tint per group of actions: the tint picks the colour of the icon tile (see activityLog.css). Used in: this file (rows).
const CATEGORY_LOOK = {
  auth: { Icon: KeyRound, tone: 'toneAmber' },
  workspace: { Icon: ShieldAlert, tone: 'toneRed' },
  channel: { Icon: Plug, tone: 'toneViolet' },
  agent: { Icon: UserCog, tone: 'toneBlue' },
  conversation: { Icon: MessagesSquare, tone: 'toneBlue' },
  demo_request: { Icon: Presentation, tone: 'toneGreen' },
  demo_account: { Icon: UserCheck, tone: 'toneGreen' },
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
  // The group chip picked above the list ('' = all). It narrows the entries already loaded; the filters above ask the server.
  const [category, setCategory] = useState('')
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

  // The loaded entries, how many each group has (for the chips) and the numbers of the summary cards.
  const entries = page?.status === 'ready' ? page.entries : []
  const counts = entries.reduce((total, entry) => ({ ...total, [categoryOf(entry.action)]: (total[categoryOf(entry.action)] ?? 0) + 1 }), {})
  const shownEntries = category ? entries.filter((entry) => categoryOf(entry.action) === category) : entries
  const days = groupByDay(shownEntries)
  const dayAgo = Date.now() - 24 * 60 * 60 * 1000
  const stats = [
    { id: 'total', Icon: ScrollText, tone: 'toneBlue', value: entries.length },
    { id: 'recent', Icon: Clock, tone: 'toneGreen', value: entries.filter((entry) => new Date(entry.createdAt).getTime() >= dayAgo).length },
    { id: 'security', Icon: ShieldAlert, tone: 'toneAmber', value: (counts.auth ?? 0) + (counts.workspace ?? 0) },
    { id: 'demo', Icon: Presentation, tone: 'toneViolet', value: (counts.demo_request ?? 0) + (counts.demo_account ?? 0) },
  ]

  /** "Today", "Yesterday" or the date, for the heading of one day of entries. */
  const dayTitle = (day) => {
    const daysAgo = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(`${day}T00:00:00`)) / 86400000)
    if (daysAgo <= 0) return t('thread.today')
    if (daysAgo === 1) return t('thread.yesterday')
    return formatDate(`${day}T00:00:00`)
  }

  /** One fact of an entry as text: a list, yes / no, "none", a date or plain / translated text. */
  const factText = (name, value) => {
    if (Array.isArray(value)) return value.map((item) => fact('values', item)).join(', ')
    if (typeof value === 'boolean') return t(value ? 'audit.yes' : 'audit.no')
    if (value === null) return t('audit.none')
    if (DATE_FACTS.includes(name)) return formatDateTime(Date.parse(value))
    return fact('values', value)
  }

  return (
    <div className="page">
      <div className="pageHeader">
        <div>
          <h1>{t('admin.nav.activityLog')}</h1>
          <p>{t('audit.subtitle')}</p>
        </div>
      </div>

      {entries.length > 0 && (
        <div className="auditStats">
          {stats.map(({ id, Icon, tone, value }) => (
            <div key={id} className="auditStat">
              <span className={`auditIcon ${tone}`} aria-hidden="true">
                <Icon size={18} />
              </span>
              <div>
                <strong>{value}</strong>
                <span>{t(`audit.stats.${id}`)}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="card tableCard">
        <div className="auditToolbar">
          <label className="auditField">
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
          <label className="auditField">
            <span>{t('audit.actor')}</span>
            <input className="input" value={filters.actor} onChange={update('actor')} placeholder={t('audit.actorPlaceholder')} maxLength={100} />
          </label>
          <label className="auditField">
            <span>{t('audit.target')}</span>
            <input className="input" value={filters.target} onChange={update('target')} placeholder={t('audit.targetPlaceholder')} maxLength={100} />
          </label>
          <div className="auditDates">
            <label className="auditField">
              <span>{t('audit.from')}</span>
              <input className="input" type="date" value={filters.from} max={filters.to || undefined} onChange={update('from')} />
            </label>
            <label className="auditField">
              <span>{t('audit.to')}</span>
              <input className="input" type="date" value={filters.to} min={filters.from || undefined} onChange={update('to')} />
            </label>
          </div>
          {Object.values(filters).some(Boolean) && (
            <button type="button" className="btn btnSm btnOutline auditReset" onClick={() => setFilters(NO_FILTERS)}>
              {t('audit.reset')}
            </button>
          )}
        </div>

        {entries.length > 0 && (
          <div className="auditChips" role="group" aria-label={t('audit.groups')}>
            <button type="button" className={category === '' ? 'auditChip isActive' : 'auditChip'} aria-pressed={category === ''} onClick={() => setCategory('')}>
              {t('audit.allGroups')} <span>{entries.length}</span>
            </button>
            {Object.keys(counts).map((name) => (
              <button
                key={name}
                type="button"
                className={category === name ? 'auditChip isActive' : 'auditChip'}
                aria-pressed={category === name}
                onClick={() => setCategory(category === name ? '' : name)}
              >
                {t(`audit.categories.${name}`, { defaultValue: name })} <span>{counts[name]}</span>
              </button>
            ))}
          </div>
        )}

        {loading ? (
          <div className="lazyLoader">
            <Loader label={t('audit.loading')} />
          </div>
        ) : page.status === 'failed' ? (
          <div className="emptyState" role="alert">
            <CircleAlert />
            <strong>{t('audit.loadFailed')}</strong>
            <span className="textSm">{t(page.error)}</span>
            <button type="button" className="btn btnOutline btnSm" onClick={() => setRefresh((count) => count + 1)}>
              {t('common.tryAgain')}
            </button>
          </div>
        ) : page.entries.length === 0 ? (
          <div className="emptyState">
            <ScrollText />
            <strong>{filtered ? t('audit.noMatch') : t('audit.empty')}</strong>
            <span className="muted textSm">{filtered ? t('audit.noMatchHint') : t('audit.emptyHint')}</span>
          </div>
        ) : (
          <div className="auditTable" role="table" aria-label={t('admin.nav.activityLog')}>
            <div className="auditRow auditHead" role="row">
              <span role="columnheader">{t('audit.columns.event')}</span>
              <span role="columnheader">{t('audit.columns.who')}</span>
              <span role="columnheader">{t('audit.columns.target')}</span>
              <span role="columnheader">{t('audit.columns.details')}</span>
              <span role="columnheader">{t('audit.columns.ip')}</span>
              <span role="columnheader">{t('audit.columns.time')}</span>
            </div>
            {days.map(({ day, entries: dayEntries }) => (
              <div key={day} role="rowgroup" aria-label={dayTitle(day)}>
                <div className="auditDayBand" role="row">
                  <span role="cell">
                    {dayTitle(day)} <span>{t('audit.eventCount', { count: dayEntries.length })}</span>
                  </span>
                </div>
                {dayEntries.map((entry) => {
                  const group = categoryOf(entry.action)
                  const { Icon, tone } = CATEGORY_LOOK[group] ?? { Icon: ScrollText, tone: 'toneGray' }
                  const facts = metaParts(entry.meta)
                  const actor = PSEUDO_ACTORS.includes(entry.actorLabel) ? t(`audit.actors.${entry.actorLabel}`) : entry.actorLabel || t('audit.actors.system')
                  return (
                    <div key={entry.id} className="auditRow auditEntry" role="row">
                      <div className="auditCell auditCellEvent" role="cell">
                        <span className={`auditIcon ${tone}`} aria-hidden="true">
                          <Icon size={18} />
                        </span>
                        <div>
                          <strong className="auditTitle">{t(actionKey(entry.action), { defaultValue: entry.action })}</strong>
                          <span className={`badge ${CATEGORY_BADGE[group] ?? ''}`}>{t(`audit.categories.${group}`, { defaultValue: group })}</span>
                        </div>
                      </div>
                      <div className="auditCell auditCellWho" role="cell" data-label={t('audit.columns.who')}>
                        <span className="auditActor">
                          <UserRound size={14} aria-hidden="true" />
                          {softBreaks(actor)}
                        </span>
                      </div>
                      <div className="auditCell auditCellTarget" role="cell" data-label={t('audit.columns.target')}>
                        <span className="auditTargetValue">
                          <span className="auditTargetType">{t(`audit.targets.${entry.targetType}`, { defaultValue: entry.targetType })}</span>
                          <span className="auditTargetLabel">{softBreaks(entry.targetLabel) || '—'}</span>
                        </span>
                      </div>
                      <div className="auditCell auditCellFacts" role="cell" data-label={t('audit.columns.details')}>
                        {facts.length === 0 ? (
                          <span className="auditNone">—</span>
                        ) : (
                          <dl className="auditFacts">
                            {facts.map(({ key: name, value }) => (
                              <div key={name} className="auditFact">
                                <dt>{t(`audit.meta.${name}`, { defaultValue: name })}</dt>
                                <dd>{factText(name, value)}</dd>
                              </div>
                            ))}
                          </dl>
                        )}
                      </div>
                      <div className="auditCell auditCellIp" role="cell" data-label={t('audit.columns.ip')}>
                        {entry.ip ? (
                          <span className="auditIp">
                            <Globe size={12} aria-hidden="true" />
                            {entry.ip}
                          </span>
                        ) : (
                          <span className="auditNone">—</span>
                        )}
                      </div>
                      <time className="auditCell auditCellTime" role="cell" dateTime={new Date(entry.createdAt).toISOString()} title={formatDateTime(entry.createdAt)}>
                        <strong>{formatClock(entry.createdAt)}</strong>
                        <span>{relativeTime(new Date(entry.createdAt).getTime())}</span>
                      </time>
                    </div>
                  )
                })}
              </div>
            ))}
            {shownEntries.length === 0 && (
              <div className="emptyState">
                <ScrollText />
                <strong>{t('audit.noMatch')}</strong>
                <span className="muted textSm">{t('audit.noGroupHint')}</span>
              </div>
            )}
          </div>
        )}
        {!loading && page.status === 'ready' && page.nextCursor && (
          <button type="button" className="btn btnOutline btnSm auditLoadMore" disabled={loadingMore} onClick={loadMore}>
            {loadingMore ? t('common.loading') : t('audit.loadMore')}
          </button>
        )}
      </div>
    </div>
  )
}
