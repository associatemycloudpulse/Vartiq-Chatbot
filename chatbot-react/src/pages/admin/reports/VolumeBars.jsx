// "New vs resolved per day" as grouped bars for the Insights page (plain HTML and CSS, no chart library): one pair of bars per
// day, a y axis with four steps, a few day labels, the numbers in a tooltip and in a table view underneath. Used for ranges of up
// to a month; longer ranges use the line chart (TrendChart.jsx), where bars would be too thin to read.
// Styled by ./reports.css (.vbars-*). Rendered by pages/admin/reports/Reports.jsx.
import { useTranslation } from 'react-i18next'
import { formatDayKey } from 'helpers/formatTime'
import { niceMax } from './insightFormat'

/**
 * Bars for `days` ([{ date: 'YYYY-MM-DD', created, resolved }] from the server). `ariaLabel` says what the chart shows.
 * Used in: pages/admin/reports/Reports.jsx.
 */
export default function VolumeBars({ days, ariaLabel }) {
  const { t } = useTranslation()
  const { max, step } = niceMax(Math.max(0, ...days.flatMap((day) => [day.created, day.resolved])))
  const ticks = Array.from({ length: max / step + 1 }, (_, index) => index * step)
  // Every day gets a label up to a week; a longer range labels about every fifth day so they never touch.
  const every = days.length <= 8 ? 1 : Math.ceil(days.length / 6)

  return (
    <div className="vbars">
      <div className="trend-legend">
        <span>
          <i className="is-series-1" aria-hidden="true" /> {t('reports.newConversationsTitle')}
        </span>
        <span>
          <i className="is-series-2" aria-hidden="true" /> {t('status.resolved')}
        </span>
      </div>
      <div className="vbars-plot" role="img" aria-label={t('reports.trendAria', { label: ariaLabel, days: days.length })}>
        <div className="vbars-axis" aria-hidden="true">
          {[...ticks].reverse().map((tick) => (
            <span key={tick}>{tick}</span>
          ))}
        </div>
        <div className="vbars-body">
          {days.map((day, index) => (
            <div
              key={day.date}
              className="vbars-col"
              title={`${formatDayKey(day.date)}: ${t('reports.newConversations', { count: day.created })} · ${day.resolved} ${t('status.resolved').toLocaleLowerCase()}`}
            >
              <div className="vbars-pair">
                <i className="vbar is-series-1" style={{ height: `${(day.created / max) * 100}%` }} />
                <i className="vbar is-series-2" style={{ height: `${(day.resolved / max) * 100}%` }} />
              </div>
              <span className="vbars-label">{index % every === 0 ? formatDayKey(day.date) : ''}</span>
            </div>
          ))}
        </div>
      </div>
      <details className="trend-table">
        <summary>{t('reports.viewTable')}</summary>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('reports.day')}</th>
                <th className="is-number">{t('reports.newConversationsTitle')}</th>
                <th className="is-number">{t('status.resolved')}</th>
              </tr>
            </thead>
            <tbody>
              {days.map((day) => (
                <tr key={day.date}>
                  <td>{formatDayKey(day.date)}</td>
                  <td className="is-number">{day.created}</td>
                  <td className="is-number">{day.resolved}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
