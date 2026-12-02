// Insights (Reports page): how the team is doing for a date range — volume, first-reply and resolution times, customer
// ratings, each compared with the period before, a daily new-vs-resolved trend, the first-reply time per day, when customers
// write (weekday x hour), where chats come from and breakdowns per teammate, channel, tag and urgency, with CSV export.
// Numbers come from GET reports/overview and stay fresh by themselves, with no refresh button (hooks in ./useInsights.js).
// Everything on the page follows the one range picked at the top.
// Styled by ./reports.css. Rendered by src/routes/index.jsx at urls.reports ('/admin/reports') inside AdminLayout.
import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, ChartColumn, Download, Minus, Star } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import Loader, { ButtonSpinner } from 'components/shared/Loader/Loader'
import { useAsyncAction } from 'helpers/asyncAction'
import { formatDuration, localDayKey } from 'helpers/formatTime'
import { downloadInsightsCsv } from 'store/thunks/reportThunk'
import { PRIORITIES } from 'utils/constants/constants'
import ChannelMix from './ChannelMix'
import HoursHeatmap from './HoursHeatmap'
import PeriodCards from './PeriodCards'
import Sparkline from './Sparkline'
import TrendChart from './TrendChart'
import VolumeBars from './VolumeBars'
import { channelName, dayCount, deltaView, hourLabel, rangeLabel, toMinutes, updatedLabel } from './insightFormat'
import useInsights, { presetRange } from './useInsights'
import './reports.css'
import { cap } from 'helpers/classNames'


// Date range presets (days, today included; the button reads dayCount(days)). Used in: this file (range picker).
const PRESETS = [
  { id: '7', days: 7 },
  { id: '30', days: 30 },
  { id: '90', days: 90 },
]

// The first-reply chart: one series (label: translation key), violet slot of the palette (reports.css), values in minutes.
// Used in: this file.
const FIRST_REPLY_SERIES = [{ key: 'median', label: 'reports.medianFirstReply', short: '', className: 'isSeries7' }]

// Up to this many days the daily volume is drawn as bars; a longer range would make them too thin, so it stays a line chart.
// Used in: this file (daily volume card).
const BAR_DAYS_MAX = 31

// Names a point of the by-hour chart (its `date` holds the hour 0-23): "9 AM". Used in: this file (by-hour chart).
const hourOf = (point) => hourLabel(Number(point.date))

/**
 * The current time (ms), refreshed every `ms`, so "updated 12s ago" keeps counting.
 * Used in: this file (Reports).
 */
function useNow(ms) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(timer)
  }, [ms])
  return now
}

/**
 * Percentage label with no decimals ("—" when unknown).
 * Used in: this file (resolution rate, rating response rate).
 */
const percent = (value) => (value == null ? '—' : `${Math.round(value)}%`)

// Arrow icon of a change; a flat change gets a dash. Used in: this file (StatTile).
const DELTA_ICONS = { up: ArrowUp, down: ArrowDown, flat: Minus }

/**
 * One KPI tile: label, value, how it changed against the previous period (arrow + sign + words, never colour alone), an
 * optional shape of the last days and a secondary line.
 * Used in: this file (KPI row).
 */
function StatTile({ label, value, detail, delta, versus, spark }) {
  const { t } = useTranslation()
  const Icon = delta ? DELTA_ICONS[delta.direction] : null
  return (
    <div className="card statCard insightStat">
      <span>{label}</span>
      <div className="insightStatMain">
        <strong>{value}</strong>
        {spark && <Sparkline values={spark} />}
      </div>
      {delta ? (
        <span className={`insightDelta is${cap(delta.tone)}`}>
          <Icon size={13} aria-hidden="true" /> {delta.text} <em>{t('reports.versus', { period: versus })}</em>
        </span>
      ) : (
        <span className="insightDelta isNone">{t('reports.noEarlier')}</span>
      )}
      {detail && <small>{detail}</small>}
    </div>
  )
}

/**
 * Horizontal bars for a list of labelled counts (the 1–5 rating distribution, the urgency mix): one colour, the value at each
 * bar's tip. `rows` = [{ key, label, count, title }].
 * Used in: this file ("Customer ratings" and "Urgency mix" cards).
 */
function CountBars({ rows }) {
  const max = Math.max(1, ...rows.map((row) => row.count))
  return (
    <ul className="ratingBars">
      {rows.map((row) => (
        <li key={row.key} title={row.title}>
          <span className="ratingBarsLabel">{row.label}</span>
          <span className="ratingBarsTrack">
            {row.count > 0 && <i style={{ width: `${(row.count / max) * 100}%` }} />}
            <b>{row.count}</b>
          </span>
        </li>
      ))}
    </ul>
  )
}

/**
 * Breakdown table (teammates, channels or tags): conversations, resolved, median first reply and average rating.
 * Used in: this file (breakdown cards).
 */
function BreakdownTable({ title, rows, nameLabel, emptyText }) {
  const { t } = useTranslation()
  return (
    <div className="card tableCard">
      <div className="reportCardHead">
        <h2>{title}</h2>
      </div>
      {rows.length === 0 ? (
        <p className="muted textSm insightEmpty">{emptyText}</p>
      ) : (
        <div className="tableWrap">
          <table className="table">
            <thead>
              <tr>
                <th>{nameLabel}</th>
                <th className="isNumber">{t('inbox.title')}</th>
                <th className="isNumber">{t('status.resolved')}</th>
                <th className="isNumber">{t('reports.firstReply')}</th>
                <th className="isNumber">{t('reports.rating')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}>
                  <td>{row.label}</td>
                  <td className="isNumber">{row.conversations}</td>
                  <td className="isNumber">{row.resolved}</td>
                  <td className="isNumber">{formatDuration(row.firstReplyMedian)}</td>
                  <td className="isNumber">{row.ratingAverage == null ? '—' : `${row.ratingAverage} / 5`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

/**
 * Reports page component.
 * Used in: routes/index.jsx (lazy-loaded route for urls.reports).
 */
export default function Reports() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Selected range: a preset id or 'custom', plus the inclusive days sent to the API.
  const [preset, setPreset] = useState('30')
  const [range, setRange] = useState(() => presetRange(30))
  // Runs the CSV export, one at a time.
  const [runExport, exporting] = useAsyncAction((work) => work())
  const now = useNow(5000)

  const days = PRESETS.find((item) => item.id === preset)?.days ?? null
  // Always live: the numbers refresh by themselves (every 30 s, on a live push of the inbox, when the tab returns).
  const { report, loading, failed, updatedAt } = useInsights({ range, days, live: true })

  // A preset always ends today, so after midnight the server answers for a new range: follow it.
  useEffect(() => {
    if (days && report && (report.range.from !== range.from || report.range.to !== range.to)) {
      setRange({ from: report.range.from, to: report.range.to })
    }
  }, [days, report, range])

  /**
   * Switches to a new range (only when it differs). The new numbers load by themselves (useInsights).
   * Used in: this file (choosePreset, changeCustom).
   */
  const applyRange = (next) => {
    if (next.from !== range.from || next.to !== range.to) setRange(next)
  }

  const choosePreset = (item) => {
    setPreset(item.id)
    applyRange(presetRange(item.days))
  }

  const changeCustom = (field) => (event) => {
    const value = event.target.value
    if (!value) return
    setPreset('custom')
    const next = { ...range, [field]: value }
    // Keep the range in order when one end jumps past the other.
    applyRange(next.from > next.to ? { from: value, to: value } : next)
  }

  const exportCsv = async () => {
    runExport(async () => {
      await dispatch(downloadInsightsCsv(range)).unwrap()
    })
  }

  const totals = report?.totals
  const previous = report?.previous
  const resolutionRate = totals?.conversations ? (totals.resolved / totals.conversations) * 100 : null
  const versus = report ? t('reports.previous', { days: dayCount(report.daily.length) }) : ''
  const priorityRows = report ? [...report.priorities].reverse().map((row) => {
    const meta = PRIORITIES.find((item) => item.id === row.priority)
    const label = meta ? t(meta.label) : row.priority
    return { key: row.priority, label, count: row.conversations, title: `${label}: ${row.conversations}` }
  }) : []
  const ratingRows = report ? [5, 4, 3, 2, 1].map((score) => ({
    key: score,
    label: (
      <>
        {score} <Star size={12} aria-hidden="true" />
      </>
    ),
    count: report.rating.distribution[score] ?? 0,
    title: `${t('reports.stars', { count: score })}: ${report.rating.distribution[score] ?? 0}`,
  })) : []
  const firstReplyHours = report ? report.hourly.map((slot) => ({ date: String(slot.hour), median: toMinutes(slot.firstReplyMedian) })) : []
  const firstReplyDays = report ? report.daily.map((day) => ({ date: day.date, median: toMinutes(day.firstReplyMedian) })) : []

  return (
    <div className="page insights">
      <div className="pageHeader">
        <div>
          <h1>{t('admin.nav.insights')}</h1>
          <p>{t('reports.subtitle')}</p>
        </div>
        {/* Live status: the numbers refresh by themselves; this shows how fresh they are */}
        <div className="insightLive">
          <span className="insightLiveToggle isOn" title={t('reports.liveOn')}>
            <i className="insightLiveDot" aria-hidden="true" /> {t('reports.live')}
          </span>
          <span className={failed ? 'insightUpdated isFailed' : 'insightUpdated'}>
            {failed ? t('reports.refreshFailed') : report ? t('reports.updated', { time: updatedLabel(updatedAt, now) }) : ''}
          </span>
        </div>
      </div>

      {/* Section: one row of range controls that scope everything below */}
      <div className="insightFilters">
        <div className="segmented" role="group" aria-label={t('reports.dateRange')}>
          {PRESETS.map((item) => (
            <button key={item.id} type="button" className={preset === item.id ? 'isActive' : ''} aria-pressed={preset === item.id} onClick={() => choosePreset(item)}>
              {dayCount(item.days)}
            </button>
          ))}
        </div>
        <label className="insightDate">
          <span>{t('reports.from')}</span>
          <input type="date" className="input" value={range.from} max={range.to} onChange={changeCustom('from')} />
        </label>
        <label className="insightDate">
          <span>{t('reports.to')}</span>
          <input type="date" className="input" value={range.to} min={range.from} max={localDayKey(0)} onChange={changeCustom('to')} />
        </label>
        <button type="button" className="btn btnOutline btnSm insightExport" onClick={exportCsv} disabled={exporting}>
          {exporting ? <ButtonSpinner /> : <Download size={14} />}
          <span>{t('reports.export')}</span>
        </button>
      </div>

      {!report && loading && (
        <div className="lazyLoader">
          <Loader label={t('reports.loading')} />
        </div>
      )}

      {report && (
        <div className={loading ? 'insightBody isRefreshing' : 'insightBody'} aria-busy={loading}>
          {totals.conversations === 0 ? (
            <div className="card cardPad">
              <div className="emptyState">
                <ChartColumn size={28} />
                <strong>{t('reports.emptyTitle')}</strong>
                <span className="textSm">{t('reports.emptyText')}</span>
              </div>
            </div>
          ) : (
            <>
              {/* Section: KPI row, each against the period just before (the tooltip names that period) */}
              <div className="statGrid" title={t('reports.comparedWith', { range: rangeLabel(previous) })}>
                <StatTile
                  label={t('inbox.title')}
                  value={totals.conversations.toLocaleString()}
                  detail={[
                    t('reports.countOpen', { count: totals.open }),
                    t('reports.countPending', { count: totals.pending }),
                    totals.snoozed && t('reports.countSnoozed', { count: totals.snoozed }),
                    t('reports.countUnassigned', { count: totals.unassigned }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  delta={deltaView({ current: totals.conversations, previous: previous.conversations, neutral: true })}
                  versus={versus}
                  spark={report.daily.map((day) => day.created)}
                />
                <StatTile
                  label={t('reports.medianFirstReply')}
                  value={formatDuration(report.firstReply.median)}
                  detail={
                    report.firstReply.count
                      ? t('reports.averageReplied', { average: formatDuration(report.firstReply.average), count: report.firstReply.count })
                      : t('reports.noReplies')
                  }
                  delta={deltaView({ current: report.firstReply.median, previous: previous.firstReplyMedian, lowerIsBetter: true })}
                  versus={versus}
                  spark={report.daily.map((day) => day.firstReplyMedian)}
                />
                <StatTile
                  label={t('reports.medianResolve')}
                  value={formatDuration(report.resolution.median)}
                  detail={t('reports.resolvedDetail', { rate: percent(resolutionRate), count: totals.resolvedInRange })}
                  delta={deltaView({ current: report.resolution.median, previous: previous.resolutionMedian, lowerIsBetter: true })}
                  versus={versus}
                  spark={report.daily.map((day) => day.resolved)}
                />
                <StatTile
                  label={t('rating.customer')}
                  value={report.rating.average == null ? '—' : `${report.rating.average} / 5`}
                  detail={
                    report.rating.count
                      ? t('reports.ratingsDetail', { count: report.rating.count, rate: percent(report.rating.responseRate) })
                      : t('reports.noRatings')
                  }
                  delta={deltaView({ current: report.rating.average, previous: previous.ratingAverage, unit: 'points' })}
                  versus={versus}
                />
              </div>

              {/* Section: daily trend */}
              <div className="card cardPad insightCard">
                <div className="reportCardHead">
                  <h2>{t('reports.newVsResolved')}</h2>
                </div>
                {report.daily.length <= BAR_DAYS_MAX ? (
                  <VolumeBars days={report.daily} ariaLabel={t('reports.newVsResolvedAria')} />
                ) : (
                  <TrendChart days={report.daily} ariaLabel={t('reports.newVsResolvedAria')} />
                )}
              </div>

              {/* Section: first reply per day and per hour of the day */}
              <div className="insightGrid">
                <div className="card cardPad insightCard">
                  <div className="reportCardHead">
                    <h2>{t('reports.firstReplyPerDay')}</h2>
                    <span className="muted textSm">{t('reports.firstReplyPerDayHint')}</span>
                  </div>
                  <TrendChart
                    days={firstReplyDays}
                    series={FIRST_REPLY_SERIES}
                    unit={t('units.minutes')}
                    area
                    format={(value) => t('reports.minutesValue', { value })}
                    ariaLabel={t('reports.firstReplyAria')}
                  />
                </div>
                <div className="card cardPad insightCard">
                  <div className="reportCardHead">
                    <h2>{t('reports.replyByHour')}</h2>
                    <span className="muted textSm">{t('reports.replyByHourHint')}</span>
                  </div>
                  <TrendChart
                    days={firstReplyHours}
                    series={FIRST_REPLY_SERIES}
                    unit={t('units.minutes')}
                    area
                    format={(value) => t('reports.minutesValue', { value })}
                    ariaLabel={t('reports.replyByHourAria')}
                    ariaKey="reports.hourTrendAria"
                    labelOf={hourOf}
                  />
                </div>
              </div>

              {/* Section: when customers write (parts of the day, then weekday x hour) */}
              <div className="card cardPad insightCard">
                <div className="reportCardHead">
                  <h2>{t('reports.whenWrite')}</h2>
                  <span className="muted textSm">{t('reports.whenWriteHint')}</span>
                </div>
                <PeriodCards hours={report.hours} />
                <HoursHeatmap hours={report.hours} />
              </div>

              {/* Section: ratings + urgency mix */}
              <div className="insightGrid">
                <div className="card cardPad insightCard">
                  <div className="reportCardHead">
                    <h2>{t('reports.ratings')}</h2>
                    <span className="muted textSm">{t('reports.total', { count: report.rating.count })}</span>
                  </div>
                  <CountBars rows={ratingRows} />
                </div>
                <div className="card cardPad insightCard">
                  <div className="reportCardHead">
                    <h2>{t('reports.urgencyMix')}</h2>
                  </div>
                  <CountBars rows={priorityRows} />
                </div>
              </div>

              {/* Section: channels (donut + table), teammates, tags */}
              <div className="insightGrid">
                <div className="card cardPad insightCard">
                  <div className="reportCardHead">
                    <h2>{t('reports.whereFrom')}</h2>
                  </div>
                  <ChannelMix channels={report.channels} />
                </div>
                <BreakdownTable
                  title={t('reports.byChannel')}
                  nameLabel={t('reports.channel')}
                  rows={report.channels.map((row) => ({ ...row, label: channelName(row) }))}
                  emptyText={t('reports.noChannels')}
                />
              </div>
              <BreakdownTable
                title={t('reports.byTeammate')}
                nameLabel={t('dashboard.teammate')}
                rows={report.teammates}
                emptyText={t('reports.noAssigned')}
              />
              <BreakdownTable
                title={t('reports.byTag')}
                nameLabel={t('reports.tag')}
                rows={report.tags.map((row) => ({ ...row, label: `#${row.label}` }))}
                emptyText={t('reports.noTags')}
              />
            </>
          )}
        </div>
      )}
    </div>
  )
}
