// Admin dashboard (start page after login): a live overview of the inbox.
// A welcome row, six queue cards (open, unattended, unassigned, pending, new today, resolved today; the last two say how they compare
// with yesterday so far), four Insights cards for the last 7 days (new conversations, first reply, resolved, rating, each against the 7
// days before), a 7-day new-vs-resolved chart beside the channel share, the conversations waiting longest for a reply, and one
// Team table (availability, workload and results per teammate) that can be searched by name and sorted by a column. While the first
// numbers load, grey placeholder cards of the same shape are shown. The numbers come from the server's overview
// (GET conversations/overview), which counts every conversation, and AdminLayout reads it again after each live push.
// Clicking a card or a row opens the inbox.
// Styled by ./dashboard.css and layouts/dashboardLayout.css (.page, .table). Rendered by routes/index.jsx at /dashboard
// inside AdminLayout (admins only; agents start in the inbox).
import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, BellRing, ChevronDown, ChevronUp, CircleCheck, Download, Hourglass, Inbox, MessageSquarePlus, MessagesSquare, Minus, Search, UserX } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import { Link, useNavigate } from 'react-router-dom'
import Avatar from 'components/shared/Avatar/Avatar'
import { formatDuration } from 'helpers/formatTime'
import { deltaView } from 'pages/admin/reports/insightFormat'
import TrendChart from 'pages/admin/reports/TrendChart'
import useInsights, { presetRange } from 'pages/admin/reports/useInsights'
import PresenceBadge from 'pages/admin/team/PresenceBadge'
import { urls } from 'routes/url'
import { pinConversation, setActiveConversation, setAssigneeTab, setStatusFilter } from 'store/slices/conversationSlice'
import { fetchConversations, fetchOverview } from 'store/thunks/conversationThunk'
import { downloadInsightsCsv } from 'store/thunks/reportThunk'
import { fetchTeam } from 'store/thunks/teamThunk'
import { errorToast } from 'utils/toastMessage'
import { AttentionTable, ChannelShare, InsightKpi } from './DashboardWidgets'
import { filterRows, nextSort, sortRows, trendOf } from './dashboardTable'
import 'pages/admin/reports/reports.css'
import './dashboard.css'
import { cap } from 'helpers/classNames'


// Icon of each KPI card, by tile id. Used in: this file (KPI cards).
const TILE_ICONS = { open: MessagesSquare, unattended: BellRing, unassigned: UserX, pending: Hourglass, created: MessageSquarePlus, resolved: CircleCheck }

/**
 * Grey placeholders in the shape of the page (welcome row, six cards, chart, two boxes) shown while the first numbers load, so the
 * page does not jump when they arrive. Announced to screen readers as one loading status.
 * Used in: this file (Dashboard, until the overview arrives).
 */
function DashboardSkeleton({ label }) {
  return (
    <div className="page dashboardOverview" role="status" aria-busy="true" aria-label={label}>
      <div className="dashHead">
        <div className="skelStack">
          <span className="skel skelText isShort" />
          <span className="skel skelTitle" />
          <span className="skel skelText" />
        </div>
        <span className="skel skelButton" />
      </div>
      <div className="kpiGrid">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="kpiCard isSkeleton">
            <span className="skel skelText isShort" />
            <span className="skel skelNumber" />
            <span className="skel skelText" />
          </div>
        ))}
      </div>
      <div className="dashInsights">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="dashKpi">
            <span className="skel skelText isShort" />
            <span className="skel skelNumber" />
            <span className="skel skelText" />
          </div>
        ))}
      </div>
      <div className="dashCard dashChart">
        <div className="dashCardHead">
          <span className="skel skelText isShort" />
        </div>
        <div className="dashChartBody">
          <span className="skel skelChart" />
        </div>
      </div>
      <div className="dashLower">
        <div className="dashCard">
          <div className="dashCardHead">
            <span className="skel skelText isShort" />
          </div>
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="skelRow">
              <span className="skel skelAvatar" />
              <span className="skel skelText" />
            </div>
          ))}
        </div>
        <div className="dashCard">
          <div className="dashCardHead">
            <span className="skel skelText isShort" />
          </div>
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="skelRow">
              <span className="skel skelAvatar" />
              <span className="skel skelText" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

/**
 * The "+3 vs yesterday" line of a card: an arrow, the change and what it is measured against. `goodWhenUp` colours a rise green and
 * a fall amber (resolved chats); without it the line stays neutral (more new chats is neither good nor bad). The percent and the
 * "same time of day" note are in the tooltip.
 * Used in: this file (KPI cards).
 */
function TrendLine({ trend, goodWhenUp }) {
  const { t } = useTranslation()
  const Arrow = trend.direction === 'up' ? ArrowUp : trend.direction === 'down' ? ArrowDown : Minus
  const tone = !goodWhenUp || trend.direction === 'flat' ? 'isNeutral' : trend.direction === 'up' ? 'isGood' : 'isBad'
  const text = trend.direction === 'flat' ? t('dashboard.trend.same') : t(`dashboard.trend.${trend.direction}`, { value: Math.abs(trend.delta) })
  const percent = trend.percent == null ? '' : ` (${trend.percent > 0 ? '+' : ''}${trend.percent}%)`
  return (
    <span className={`kpiTrend ${tone}`} title={`${t('dashboard.trend.hint')}${percent}`}>
      <Arrow size={13} aria-hidden="true" /> {text}
    </span>
  )
}

/**
 * One row per teammate: their open / unattended counts (the server's per-assignee numbers) and their results (closed today,
 * average first reply, rating of the last 7 days). A number the server did not send stays null, and the table shows a dash.
 * Used in: this file (Team card).
 */
function buildRows(team, workload, performance) {
  const counts = new Map(workload.map((row) => [row.assigneeId, row]))
  const results = new Map(performance.map((row) => [row.assigneeId, row]))
  return team.map((member) => ({
    id: member.id,
    name: member.name,
    role: member.role,
    open: counts.get(member.id)?.open ?? 0,
    unattended: counts.get(member.id)?.unattended ?? 0,
    closedToday: results.get(member.id)?.closedToday ?? null,
    avgReplySeconds: results.get(member.id)?.avgReplySeconds ?? null,
    csat: results.get(member.id)?.csat ?? null,
  }))
}

/**
 * Admin start page. Takes no props.
 * Used in: routes/index.jsx
 */
export default function Dashboard() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const navigate = useNavigate()
  const user = useSelector((store) => store.auth.user)
  const overview = useSelector((store) => store.conversation.overview)
  // Live availability and the most open chats each agent may hold (the server's team push).
  const presence = useSelector((store) => store.teamPresence.byId)
  // 'failed' when the first inbox load did not reach the server (then the overview never arrives by itself).
  const loadStatus = useSelector((store) => store.conversation.status)
  const [team, setTeam] = useState([])
  // Team table: the typed name filter and the column it is sorted by ({ key, dir } or null for the server's order).
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState(null)
  // The last 7 days for the chart: the same numbers as Insights, refreshed the same way (every 30 s and after a live push).
  const [chartRange] = useState(() => presetRange(7))
  const insights = useInsights({ range: chartRange, days: 7, live: true })
  const [exporting, setExporting] = useState(false)
  const firstName = user?.name?.split(' ')[0] ?? ''
  // Today as "Friday, 6 November" in the browser's language, above the welcome line.
  const [today] = useState(() => new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }))

  useEffect(() => {
    let active = true
    const request = dispatch(fetchTeam())
    request
      .unwrap()
      .then((members) => {
        if (active) setTeam(members)
      })
      .catch(() => {})
    return () => {
      active = false
      request.abort()
    }
  }, [dispatch])

  /**
   * Downloads the last 7 days as a CSV (the same file as Insights, "Export CSV"); one download at a time.
   * Used in: this file (Channels card).
   */
  const exportCsv = async () => {
    if (exporting) return
    setExporting(true)
    try {
      await dispatch(downloadInsightsCsv(chartRange)).unwrap()
    } catch (message) {
      errorToast(message)
    } finally {
      setExporting(false)
    }
  }

  /**
   * Opens the inbox with the given status filter and assignee tab (and optionally one conversation, which is kept
   * even when it is not on the first page of the list).
   * Used in: this file (KPI cards, "Needs attention" rows, header button).
   */
  const openInbox = ({ statusFilter = 'open', tab = 'all', conversation } = {}) => {
    dispatch(setStatusFilter(statusFilter))
    dispatch(setAssigneeTab(tab))
    if (conversation) {
      dispatch(pinConversation(conversation))
      dispatch(setActiveConversation(conversation.id))
    }
    navigate(urls.inbox)
  }

  // The overview arrives from the server a moment after the page opens (layouts/AdminLayout.jsx); the cards below read it.
  if (!overview && loadStatus === 'failed') {
    return (
      <div className="page emptyState">
        <strong>{t('dashboard.loadFailed')}</strong>
        <span className="textSm">{t('dashboard.loadFailedHint')}</span>
        <button
          type="button"
          className="btn btnPrimary"
          onClick={() => {
            dispatch(fetchConversations())
            dispatch(fetchOverview())
          }}
        >
          {t('common.tryAgain')}
        </button>
      </div>
    )
  }
  if (!overview) return <DashboardSkeleton label={t('dashboard.loading')} />

  const rows = buildRows(team, overview.workload ?? [], overview.performance ?? [])
  const visibleRows = sortRows(filterRows(rows, query), sort)
  const trend = overview.trend
  // Last 7 days from Insights, each card against the 7 days before. Null until Insights answers (or when it cannot).
  const report = insights.report
  const previous = report?.previous
  const resolutionRate = report?.totals.conversations ? Math.round((report.totals.resolved / report.totals.conversations) * 100) : null

  // Card words: dashboard.tiles.<id>.label / .detail in locales/en.json. `tone` is the dot / number colour: Unattended and
  // Unassigned turn to the warning colour only above 0.
  const tiles = [
    { id: 'open', value: overview.open, tone: 'accent', target: { statusFilter: 'open' } },
    { id: 'unattended', value: overview.unattended, tone: overview.unattended > 0 ? 'warn' : 'neutral', target: { statusFilter: 'open' } },
    { id: 'unassigned', value: overview.unassigned, tone: overview.unassigned > 0 ? 'warn' : 'neutral', target: { statusFilter: 'open', tab: 'unassigned' } },
    { id: 'pending', value: overview.pending, tone: 'neutral', target: { statusFilter: 'pending' } },
    // New today: chats started since midnight, against the same stretch of yesterday. Opens the inbox on every status.
    { id: 'created', value: trend?.created.today ?? 0, tone: 'accent', trend: trend && trendOf(trend.created.today, trend.created.yesterday), target: { statusFilter: 'all' } },
    // Resolved since midnight, with the all-time total in the detail line; opens the inbox on the resolved conversations.
    { id: 'resolved', value: overview.resolvedToday ?? 0, tone: 'ok', values: { total: overview.resolved ?? 0 }, trend: trend && trendOf(trend.resolved.today, trend.resolved.yesterday), goodWhenUp: true, target: { statusFilter: 'resolved' } },
  ]

  /**
   * A column header of the Team table that sorts by `key` when clicked (a name A to Z first, a number biggest first), with the
   * direction shown by an arrow and announced through aria-sort.
   * Used in: this file (Team table header).
   */
  const sortHead = (key, label, isNumber = false) => {
    const active = sort?.key === key
    const Arrow = !active ? ArrowUpDown : sort.dir === 'asc' ? ChevronUp : ChevronDown
    return (
      <th scope="col" className={isNumber ? 'isNumber' : undefined} aria-sort={!active ? 'none' : sort.dir === 'asc' ? 'ascending' : 'descending'}>
        <button type="button" className={active ? 'thSort isActive' : 'thSort'} onClick={() => setSort(nextSort(sort, key))}>
          {label}
          <Arrow size={12} aria-hidden="true" />
        </button>
      </th>
    )
  }

  return (
    <div className="page dashboardOverview">
      <div className="dashHead">
        <div>
          <span className="dashDate">
            {today}
            <span className="dashLive">
              <i aria-hidden="true" /> {t('reports.live')}
            </span>
          </span>
          <h2>{firstName ? t('dashboard.welcome', { name: firstName }) : t('dashboard.welcomeNoName')}</h2>
          <p>{t('dashboard.subtitle')}</p>
        </div>
        <button type="button" className="dashPrimary" onClick={() => openInbox()}>
          <Inbox size={16} aria-hidden="true" /> {t('dashboard.openInbox')}
        </button>
      </div>

      {/* Section: live KPI cards; each opens the inbox with the matching filter */}
      <div className="kpiGrid">
        {tiles.map((tile) => {
          const Icon = TILE_ICONS[tile.id]
          return (
            <button key={tile.id} type="button" className={`kpiCard is${cap(tile.tone)}`} onClick={() => openInbox(tile.target)}>
              <span className="kpiTop">
                <span className="kpiLabel">{t(`dashboard.tiles.${tile.id}.label`)}</span>
                <span className="kpiIcon" aria-hidden="true">
                  <Icon size={18} />
                </span>
              </span>
              <strong>{tile.value}</strong>
              {tile.trend && <TrendLine trend={tile.trend} goodWhenUp={tile.goodWhenUp} />}
              <small>{t(`dashboard.tiles.${tile.id}.detail`, tile.values)}</small>
            </button>
          )
        })}
      </div>

      {/* Section: new vs resolved per day for the last 7 days (the Insights numbers) */}
      {report && (
        <div className="dashInsights" title={t('reports.comparedWith', { range: `${previous.from} – ${previous.to}` })}>
          <InsightKpi
            label={t('dashboard.kpi.new')}
            value={report.totals.conversations.toLocaleString()}
            detail={t('dashboard.kpi.newDetail', { count: report.totals.open })}
            delta={deltaView({ current: report.totals.conversations, previous: previous.conversations, neutral: true })}
            spark={report.daily.map((day) => day.created)}
          />
          <InsightKpi
            label={t('reports.medianFirstReply')}
            value={formatDuration(report.firstReply.median)}
            detail={report.firstReply.count ? t('dashboard.kpi.replied', { count: report.firstReply.count }) : t('reports.noReplies')}
            delta={deltaView({ current: report.firstReply.median, previous: previous.firstReplyMedian, lowerIsBetter: true })}
            spark={report.daily.map((day) => day.firstReplyMedian)}
          />
          <InsightKpi
            label={t('dashboard.kpi.resolved')}
            value={report.totals.resolvedInRange.toLocaleString()}
            detail={resolutionRate == null ? undefined : t('dashboard.kpi.resolvedDetail', { rate: resolutionRate })}
            delta={deltaView({ current: report.totals.resolvedInRange, previous: previous.resolvedInRange })}
            spark={report.daily.map((day) => day.resolved)}
          />
          <InsightKpi
            label={t('rating.customer')}
            value={report.rating.average == null ? '—' : `${report.rating.average} / 5`}
            detail={report.rating.count ? t('dashboard.kpi.ratings', { count: report.rating.count }) : t('reports.noRatings')}
            delta={deltaView({ current: report.rating.average, previous: previous.ratingAverage, unit: 'points' })}
          />
        </div>
      )}

      {/* Section: new vs resolved per day, and where the conversations came from (the Insights numbers of the last 7 days) */}
      <div className="dashSplit">
        <section className="dashCard dashChart">
          <div className="dashCardHead">
            <h2>{t('dashboard.last7.title')}</h2>
            <span>{t('dashboard.last7.hint')}</span>
          </div>
          <div className="insights dashChartBody">
            {report ? (
              <TrendChart days={report.daily} ariaLabel={t('reports.newVsResolvedAria')} />
            ) : insights.loading ? (
              <span className="skel skelChart" role="status" aria-label={t('common.loading')} />
            ) : (
              <p className="dashNote">{t('dashboard.last7.unavailable')}</p>
            )}
          </div>
        </section>

        <section className="dashCard dashChannels">
          <div className="dashCardHead">
            <h2>{t('dashboard.channels.title')}</h2>
            <span>{t('dashboard.channels.hint')}</span>
          </div>
          <div className="insights dashChannelsBody">
            {report ? <ChannelShare channels={report.channels} /> : insights.loading ? <span className="skel skelChart" role="status" aria-label={t('common.loading')} /> : <p className="dashNote">{t('dashboard.last7.unavailable')}</p>}
          </div>
          <div className="dashCardFoot">
            <button type="button" className="dashGhost" onClick={exportCsv} disabled={exporting}>
              <Download size={14} aria-hidden="true" /> {t('reports.export')}
            </button>
            <Link to={urls.reports} className="dashSolid">
              {t('dashboard.detailedReport')}
            </Link>
          </div>
        </section>
      </div>

      <div className="dashLower isStacked">
        {/* Section: open conversations whose customer has waited longest for a reply */}
        <section className="dashCard dashAttention">
          <div className="dashCardHead">
            <h2>{t('dashboard.attention')}</h2>
            <span>{t('dashboard.longestFirst')}</span>
          </div>
          {overview.attention.length === 0 ? (
            <div className="dashEmpty">
              <CircleCheck size={28} aria-hidden="true" />
              <p>{t('dashboard.caughtUp')}</p>
            </div>
          ) : (
            <AttentionTable items={overview.attention} onOpen={(conversation) => openInbox({ conversation })} />
          )}
        </section>

        {/* Section: one Team table: availability, workload and results per teammate */}
        <section className="dashCard dashTeam">
          <div className="dashCardHead">
            <h2>{t('dashboard.team.title')}</h2>
            <span title={t('dashboard.teamCards.hint')}>{t('dashboard.team.subtitle')}</span>
            {rows.length > 1 && (
              <label className="dashSearch">
                <Search size={14} aria-hidden="true" />
                <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('dashboard.team.search')} aria-label={t('dashboard.team.search')} maxLength={80} />
              </label>
            )}
          </div>
          {rows.length === 0 ? (
            <p className="dashNote">{t('dashboard.noTeammates')}</p>
          ) : (
            <div className="dashTableBox">
              <table className="dashTable">
                <thead>
                  <tr>
                    {sortHead('name', t('dashboard.teammate'))}
                    <th scope="col">{t('dashboard.team.status')}</th>
                    <th scope="col" className="isNumber">{t('dashboard.teamCards.active')}</th>
                    {sortHead('open', t('dashboard.tiles.open.label'), true)}
                    {sortHead('unattended', t('dashboard.tiles.unattended.label'), true)}
                    {sortHead('closedToday', t('dashboard.teamCards.closedToday'), true)}
                    {sortHead('avgReplySeconds', t('dashboard.teamCards.avgReply'), true)}
                    {sortHead('csat', t('dashboard.teamCards.csat'), true)}
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((member) => {
                    const limit = presence[member.id]?.limit
                    return (
                      <tr key={member.id}>
                        <th scope="row">
                          <span className="teamWho">
                            <Avatar name={member.name} size="sm" />
                            <span>
                              {member.name}
                              {member.id === user?.id && <span className="muted"> {t('dashboard.youMark')}</span>}
                            </span>
                            <span className={member.role === 'admin' ? 'roleChip' : 'roleChip isOk'}>
                              {t(`roles.${member.role}`, { defaultValue: member.role })}
                            </span>
                          </span>
                        </th>
                        <td>
                          <PresenceBadge agentId={member.id} />
                        </td>
                        <td className="isNumber">{member.role === 'agent' ? `${member.open}${limit != null ? ` / ${limit}` : ''}` : '—'}</td>
                        <td className="isNumber">{member.open}</td>
                        <td className={member.unattended > 0 ? 'isNumber isWarn' : 'isNumber'}>{member.unattended}</td>
                        <td className="isNumber">{member.closedToday ?? '—'}</td>
                        <td className="isNumber">{formatDuration(member.avgReplySeconds)}</td>
                        <td className="isNumber">{member.csat == null ? '—' : member.csat.toFixed(2)}</td>
                      </tr>
                    )
                  })}
                  {visibleRows.length === 0 && (
                    <tr>
                      <td colSpan={8} className="dashNote">
                        {t('dashboard.team.noMatch', { search: query.trim() })}
                      </td>
                    </tr>
                  )}
                  {!query.trim() && (
                  <tr>
                    <th scope="row" className="muted">{t('inbox.tabs.unassigned')}</th>
                    <td />
                    <td className="isNumber">—</td>
                    <td className="isNumber">{overview.unassigned}</td>
                    <td className={overview.unassignedUnattended > 0 ? 'isNumber isWarn' : 'isNumber'}>{overview.unassignedUnattended}</td>
                    <td className="isNumber">—</td>
                    <td className="isNumber">—</td>
                    <td className="isNumber">—</td>
                  </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
