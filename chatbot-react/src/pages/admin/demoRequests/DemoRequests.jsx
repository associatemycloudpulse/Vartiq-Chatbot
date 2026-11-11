// Demo requests page: the "Request a demo" form submissions from the public Contact us page. Admins read each
// message, reply by email, mark it contacted, then approve it (the server creates a time-limited demo account and emails its
// setup code), reject it, or withdraw an approved demo; every step has an audit history. Nothing here grants access: the
// buttons only call the admin API, and the server decides. Styled by ./demoRequests.css (+ shared table styles).
// Rendered at urls.demoRequests ('/admin/demo-requests') inside AdminLayout.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Ban, CheckCircle2, CircleCheck, CircleX, Mail, MailQuestion, Search, Trash2, Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import Avatar from 'components/shared/Avatar/Avatar'
import { useConfirmation } from 'components/shared/ConfirmationModal/useConfirmation'
import Loader from 'components/shared/Loader/Loader'
import { useAsyncAction, useLatestRequest } from 'helpers/asyncAction'
import { formatDateTime } from 'helpers/formatTime'
import { isAbortError } from 'services/errorHandler'
import {
  approveDemoRequest,
  deleteDemoRequest,
  fetchDemoHistory,
  fetchDemoRequests,
  rejectDemoRequest,
  revokeDemoRequest,
  setDemoRequestStatus,
} from 'store/thunks/demoRequestThunk'
import { errorToast, successToast } from 'utils/toastMessage'
import './demoRequests.css'

// Filter tabs (label: translation key). Used in: this file (tab buttons).
const FILTERS = [
  { value: 'all', label: 'status.all' },
  { value: 'new', label: 'demo.new' },
  { value: 'contacted', label: 'demo.contacted' },
  { value: 'approved', label: 'demo.approved' },
  { value: 'rejected', label: 'demo.rejected' },
]

// Badge colour and label (translation key) per status; the open ones can still be decided. Used in: this file (rows).
const STATUS_BADGE = {
  new: ['badge-amber', 'demo.new'],
  contacted: ['badge-blue', 'demo.contacted'],
  approved: ['badge-green', 'demo.approved'],
  rejected: ['badge-red', 'demo.rejected'],
  expired: ['badge-violet', 'demo.expired'],
  revoked: ['badge-red', 'demo.revoked'],
}
const OPEN_STATUSES = ['new', 'contacted']

// Translation key of each audit entry (what the server recorded). Used in: this file (history list).
const AUDIT_LABEL = {
  'demo_request.created': 'demo.audit.created',
  'demo_request.duplicate_ignored': 'demo.audit.duplicateIgnored',
  'demo_request.status_changed': 'demo.audit.statusChanged',
  'demo_request.approved': 'demo.audit.approved',
  'demo_request.rejected': 'demo.audit.rejected',
  'demo_request.revoked': 'demo.audit.revoked',
  'demo_request.expired': 'demo.audit.expired',
  'demo_request.deleted': 'demo.audit.deleted',
  'demo_account.created': 'demo.audit.accountCreated',
  'demo_account.login': 'demo.audit.login',
  'demo_account.login_denied': 'demo.audit.loginDenied',
}

// Wait after the last keystroke in the search box before asking the server. Used in: this file (search effect).
const SEARCH_DELAY_MS = 250

// How often the list quietly refreshes itself. Used in: this file (polling effect).
const POLL_INTERVAL_MS = 10000

/**
 * Demo requests list with search, a New / Contacted filter and per-request actions. The server filters, searches and
 * sends the list a page at a time (newest first); "Load more" asks for the next page.
 * Used in: routes/index.jsx (lazy-loaded route for urls.demoRequests).
 */
export default function DemoRequests() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const [requests, setRequests] = useState([])
  // Every request and the unanswered ones, whatever the filters (from the first page), for the header.
  const [counts, setCounts] = useState({ all: 0, new: 0 })
  // `nextCursor` of the last page loaded (null = no more pages).
  const [nextCursor, setNextCursor] = useState(null)
  const nextCursorRef = useRef(null)
  nextCursorRef.current = nextCursor
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  // The search text the list was last loaded with (the box waits SEARCH_DELAY_MS before it is used).
  const [query, setQuery] = useState('')
  // Id of the request whose message is expanded (null = none).
  const [openId, setOpenId] = useState(null)
  // The rejection form of one request: { id, reason } (null = closed).
  const [rejecting, setRejecting] = useState(null)
  // The audit trail of the expanded request: { id, status: 'ready' | 'failed', entries }. A trail whose id is not the open
  // request's yet means it is still loading. historyTick asks for it again after an action.
  const [history, setHistory] = useState(null)
  const [historyTick, setHistoryTick] = useState(0)
  // The list request: a newer filter, search or Refresh cancels the one still on its way, and leaving the page cancels
  // the last one.
  const request = useLatestRequest()

  /**
   * Loads the first page for the current filter and search text, or with `before` (a `nextCursor`) the page after the
   * last one shown, added below it.
   * Used in: this file (filter / search effect, Load more).
   */
  const load = useCallback(
    async (before) => {
      if (before) setLoadingMore(true)
      else setLoading(true)
      try {
        const page = await request(fetchDemoRequests({ status: filter, q: query, ...(before && { before }) })).unwrap()
        setRequests((current) => (before ? [...current, ...page.requests] : page.requests))
        setNextCursor(page.hasMore ? page.nextCursor : null)
        if (page.counts) setCounts(page.counts)
      } catch (message) {
        if (isAbortError(message)) return
        errorToast(message)
      }
      setLoading(false)
      setLoadingMore(false)
    },
    [request, filter, query],
  )

  // A changed filter or search text loads its first page.
  useEffect(() => {
    load()
  }, [load])

  // Quietly re-reads the first page every POLL_INTERVAL_MS while the tab is visible, so new requests appear by themselves.
  // Rows already loaded beyond the first page stay; a pending load (first page or Load more) is never interrupted.
  const busyRef = useRef(true)
  busyRef.current = loading || loadingMore
  useEffect(() => {
    const timer = setInterval(async () => {
      if (document.hidden || busyRef.current) return
      try {
        const page = await request(fetchDemoRequests({ status: filter, q: query })).unwrap()
        setRequests((current) => {
          const fresh = new Set(page.requests.map((row) => row.id))
          const oldest = page.requests[page.requests.length - 1]?.createdAt
          const tail = page.hasMore && oldest ? current.filter((row) => !fresh.has(row.id) && row.createdAt < oldest) : []
          return [...page.requests, ...tail]
        })
        if (page.hasMore && !nextCursorRef.current) setNextCursor(page.nextCursor)
        if (!page.hasMore) setNextCursor(null)
        if (page.counts) setCounts(page.counts)
      } catch {
        // A failed background refresh is ignored; the next one tries again.
      }
    }, POLL_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [request, filter, query])

  // Typing waits a moment after the last keystroke before the list is asked for again.
  useEffect(() => {
    const term = search.trim()
    if (term === query) return undefined
    const timer = setTimeout(() => setQuery(term), SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [search, query])

  // Loads the audit trail of the expanded request; closing it or opening another cancels the request.
  useEffect(() => {
    if (!openId) return undefined
    const trail = dispatch(fetchDemoHistory(openId))
    trail
      .unwrap()
      .then(({ entries }) => setHistory({ id: openId, status: 'ready', entries }))
      .catch((message) => {
        if (!isAbortError(message)) setHistory({ id: openId, status: 'failed', entries: [] })
      })
    return () => trail.abort()
  }, [dispatch, openId, historyTick])

  /**
   * Runs one row action (`work(item)`), one at a time: `busyId` (the request's id) disables that row while it runs.
   * Used in: this file (toggleStatus, onDelete).
   */
  const [runRow, busyId] = useAsyncAction((item, work) => work(item), { key: (item) => item.id })
  // The approve / withdraw / delete dialogs (components/shared/ConfirmationModal).
  const { confirmDelete, confirmAction, dialog } = useConfirmation()

  /**
   * Puts the server's answer for one request in the list: it leaves the list when it no longer matches the open tab, as the
   * server would leave it out, and the "new" count follows. Then the audit trail is read again.
   * Used in: this file (toggleStatus, onApprove, onReject, onRevoke).
   */
  const applyUpdate = (item, updated) => {
    setRequests((current) =>
      filter !== 'all' && updated.status !== filter
        ? current.filter((row) => row.id !== updated.id)
        : current.map((row) => (row.id === updated.id ? updated : row)),
    )
    if ((item.status === 'new') !== (updated.status === 'new')) {
      setCounts((current) => ({ ...current, new: current.new + (updated.status === 'new' ? 1 : -1) }))
    }
    setHistoryTick((tick) => tick + 1)
  }

  /**
   * Switches one open request between new and contacted. Used in: this file (status button).
   */
  const toggleStatus = (item) =>
    runRow(item, async () => {
      const updated = await dispatch(
        setDemoRequestStatus({ id: item.id, status: item.status === 'new' ? 'contacted' : 'new' }),
      ).unwrap()
      applyUpdate(item, updated)
    })

  /**
   * Opens the approve dialog: once confirmed the server creates the demo account and emails its code.
   * Used in: this file (Approve button).
   */
  const onApprove = (item) =>
    confirmAction({
      title: t('demo.approveTitle'),
      recordType: t('demo.recordType'),
      recordName: `${item.name} (${item.company})`,
      message: t('demo.approveMessage', { email: item.email }),
      confirmLabel: t('demo.approve'),
      onConfirm: async () => applyUpdate(item, await dispatch(approveDemoRequest(item.id)).unwrap()),
      successMessage: t('demo.approvedToast', { email: item.email }),
    })

  /**
   * Rejects one request with the reason typed in its form. Used in: this file (Confirm rejection button).
   */
  const onReject = (item) =>
    runRow(item, async () => {
      const reason = rejecting?.id === item.id ? rejecting.reason.trim() : ''
      applyUpdate(item, await dispatch(rejectDemoRequest({ id: item.id, reason })).unwrap())
      setRejecting(null)
      successToast(t('demo.rejectedToast'))
    })

  /**
   * Opens the withdraw dialog for an approved demo: once confirmed the account stops working at once.
   * Used in: this file (Withdraw button).
   */
  const onRevoke = (item) =>
    confirmDelete({
      title: t('demo.revokeTitle'),
      recordType: t('demo.recordType'),
      recordName: `${item.name} (${item.email})`,
      consequences: [t('demo.revokeConsequence', { email: item.email })],
      irreversible: false,
      confirmLabel: t('demo.revoke'),
      onConfirm: async () => applyUpdate(item, await dispatch(revokeDemoRequest(item.id)).unwrap()),
      successMessage: t('demo.revokedToast'),
    })

  /**
   * Opens the delete dialog for one request. Used in: this file (delete button).
   */
  const onDelete = (item) =>
    confirmDelete({
      recordType: t('demo.recordType'),
      recordName: `${item.name} (${item.company})`,
      consequences: [t('demo.deleteConsequence')],
      confirmLabel: t('demo.deleteConfirm'),
      onConfirm: async () => {
        await dispatch(deleteDemoRequest(item.id)).unwrap()
        setRequests((current) => current.filter((row) => row.id !== item.id))
        setCounts((current) => ({ all: current.all - 1, new: current.new - (item.status === 'new' ? 1 : 0) }))
      },
      successMessage: t('demo.deleted'),
    })

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>{t('admin.nav.demoRequests')}</h1>
          <p>{t('demo.subtitle', { new: counts.new, total: counts.all })}</p>
        </div>
      </div>

      <div className="card table-card">
        <div className="toolbar">
          <div className="input-icon">
            <Search />
            <input
              className="input"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t('demo.searchPlaceholder')}
              aria-label={t('demo.searchLabel')}
            />
          </div>
          <div className="demo-filters" role="tablist">
            {FILTERS.map((item) => (
              <button
                key={item.value}
                type="button"
                role="tab"
                aria-selected={filter === item.value}
                className={filter === item.value ? 'btn btn-sm btn-primary' : 'btn btn-sm btn-outline'}
                onClick={() => setFilter(item.value)}
              >
                {t(item.label)}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="lazy-loader">
            <Loader label={t('demo.loading')} />
          </div>
        ) : requests.length === 0 ? (
          <div className="empty-state">
            <MailQuestion />
            <strong>{counts.all ? t('demo.noMatch') : t('demo.empty')}</strong>
            <span className="muted text-sm">{t('demo.emptyHint')}</span>
          </div>
        ) : (
          <ul className="demo-list">
            {requests.map((item) => {
              const open = openId === item.id
              const busy = busyId === item.id
              const decidable = OPEN_STATUSES.includes(item.status)
              const trail = history?.id === item.id ? history : null
              return (
                <li key={item.id} className={item.status === 'new' ? 'demo-item is-new' : 'demo-item'}>
                  <div className="demo-row">
                    <Avatar name={item.name} size="sm" />
                    <button type="button" className="demo-summary" onClick={() => setOpenId(open ? null : item.id)} aria-expanded={open}>
                      <strong>{item.name}</strong>
                      <span className="muted text-sm">
                        {item.company}
                        {item.teamSize ? ` · ${t('demo.people', { size: item.teamSize })}` : ''} · {item.email}
                      </span>
                    </button>
                    <span className="muted text-sm nowrap hide-xs">{formatDateTime(item.createdAt)}</span>
                    <span className={`badge ${STATUS_BADGE[item.status]?.[0] ?? ''}`}>{t(STATUS_BADGE[item.status]?.[1] ?? 'demo.new')}</span>
                  </div>

                  {open && (
                    <div className="demo-detail">
                      <p className="demo-message">{item.message}</p>
                      {item.reviewNote && <p className="muted text-sm">{t('demo.reviewNote', { note: item.reviewNote })}</p>}
                      {item.account && (
                        <p className="muted text-sm">
                          {item.account.status !== 'active'
                            ? t('demo.accountInactive')
                            : item.account.expired
                              ? t('demo.accountEnded', { date: formatDateTime(item.account.expiresAt) })
                              : t('demo.accountUntil', { date: formatDateTime(item.account.expiresAt) })}
                        </p>
                      )}
                      <div className="btn-row">
                        <a
                          className="btn btn-primary btn-sm"
                          href={`mailto:${item.email}?subject=${encodeURIComponent('Your Vartiq demo request')}`}
                        >
                          <Mail size={14} /> {t('demo.replyEmail')}
                        </a>
                        {decidable && (
                          <>
                            <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => toggleStatus(item)}>
                              {item.status === 'new' ? (
                                <>
                                  <CheckCircle2 size={14} /> {t('demo.markContacted')}
                                </>
                              ) : (
                                <>
                                  <Undo2 size={14} /> {t('demo.markNew')}
                                </>
                              )}
                            </button>
                            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => onApprove(item)}>
                              <CircleCheck size={14} /> {t('demo.approve')}
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              disabled={busy}
                              onClick={() => setRejecting(rejecting?.id === item.id ? null : { id: item.id, reason: '' })}
                            >
                              <CircleX size={14} /> {t('demo.reject')}
                            </button>
                          </>
                        )}
                        {item.status === 'approved' && (
                          <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => onRevoke(item)}>
                            <Ban size={14} /> {t('demo.revoke')}
                          </button>
                        )}
                        <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => onDelete(item)}>
                          <Trash2 size={14} /> {t('common.delete')}
                        </button>
                      </div>

                      {decidable && rejecting?.id === item.id && (
                        <div className="demo-reject">
                          <textarea
                            className="input"
                            rows={2}
                            maxLength={300}
                            value={rejecting.reason}
                            onChange={(event) => setRejecting({ id: item.id, reason: event.target.value })}
                            placeholder={t('demo.rejectReason')}
                            aria-label={t('demo.rejectReason')}
                          />
                          <div className="btn-row">
                            <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => onReject(item)}>
                              {t('demo.rejectConfirm')}
                            </button>
                            <button type="button" className="btn btn-outline btn-sm" onClick={() => setRejecting(null)}>
                              {t('demo.rejectCancel')}
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="demo-history">
                        <strong className="text-sm">{t('demo.history')}</strong>
                        {!trail ? (
                          <span className="muted text-sm">{t('demo.historyLoading')}</span>
                        ) : trail.status === 'failed' ? (
                          <span className="muted text-sm" role="alert">
                            {t('demo.historyFailed')}
                          </span>
                        ) : trail.entries.length === 0 ? (
                          <span className="muted text-sm">{t('demo.historyEmpty')}</span>
                        ) : (
                          <ul>
                            {trail.entries.map((entry) => (
                              <li key={entry.id} className="text-sm">
                                <span>{t(AUDIT_LABEL[entry.action] ?? 'demo.audit.created')}</span>
                                <span className="muted">
                                  {' · '}
                                  {entry.actorLabel} · {formatDateTime(entry.createdAt)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {!loading && nextCursor && (
          <button type="button" className="btn btn-outline btn-sm demo-load-more" disabled={loadingMore} onClick={() => load(nextCursor)}>
            {loadingMore ? t('common.loading') : t('demo.loadMore')}
          </button>
        )}
      </div>
      {dialog}
    </div>
  )
}
