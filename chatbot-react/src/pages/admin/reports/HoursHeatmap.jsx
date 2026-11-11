// "When do customers write?" grid for the Insights page: weekday (Monday to Sunday) by hour of the day, one cell per slot, one
// blue ramp from empty to busiest (more is darker on a light page, brighter on a dark one). Hover or touch a cell for its count;
// the busiest slots are also listed in words and in a table view, so nothing depends on colour or on the pointer.
// Styled by ./reports.css (.heat-*). Rendered by pages/admin/reports/Reports.jsx.
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { busiestSlots, heatLevel, hourLabel, weekRows } from './insightFormat'

// Hour labels under the grid: every third hour. Used in: this file.
const LABELED_HOURS = [0, 3, 6, 9, 12, 15, 18, 21]

/**
 * Heatmap for `hours` (7 rows, Sunday first, of 24 counts, as the server sends them).
 * Used in: pages/admin/reports/Reports.jsx ("When customers write" card).
 */
export default function HoursHeatmap({ hours }) {
  const { t } = useTranslation()
  const wrapRef = useRef(null)
  // The cell under the pointer: { label, hour, count, left, top } (position inside the wrapper), or null.
  const [tip, setTip] = useState(null)

  const rows = weekRows(hours)
  const max = Math.max(0, ...hours.flat())
  const slots = busiestSlots(hours)
  const top = slots[0]

  /**
   * Shows the readout above a cell. Used in: this file (cell onPointerEnter).
   */
  const showTip = (event, row, hour, count) => {
    const wrap = wrapRef.current.getBoundingClientRect()
    const cell = event.currentTarget.getBoundingClientRect()
    setTip({ label: row.label, hour, count, left: cell.left - wrap.left + cell.width / 2, top: cell.top - wrap.top })
  }

  return (
    <div className="heat">
      <p className="heat-summary">
        {top ? (
          <>
            {t('reports.busiest')}{' '}
            <strong>
              {top.label} {hourLabel(top.hour)}
            </strong>{' '}
            ({t('reports.newConversations', { count: top.count })}).
          </>
        ) : (
          t('reports.noneStarted')
        )}
      </p>

      <div
        className="heat-plot"
        ref={wrapRef}
        role="img"
        aria-label={
          top
            ? t('reports.heatAria', { day: top.label, hour: hourLabel(top.hour), count: top.count })
            : t('reports.heatAriaNone')
        }
        onPointerLeave={() => setTip(null)}
      >
        {rows.map((row) => (
          <div className="heat-row" key={row.day}>
            <span className="heat-day">{row.label}</span>
            <div className="heat-cells">
              {row.counts.map((count, hour) => (
                <span
                  key={hour}
                  className={`heat-cell is-level-${heatLevel(count, max)}`}
                  onPointerEnter={(event) => showTip(event, row, hour, count)}
                />
              ))}
            </div>
          </div>
        ))}
        <div className="heat-row heat-axis" aria-hidden="true">
          <span className="heat-day" />
          <div className="heat-hours">
            {LABELED_HOURS.map((hour) => (
              <span key={hour} style={{ gridColumn: `${hour + 1} / span 3` }}>
                {hourLabel(hour)}
              </span>
            ))}
          </div>
        </div>
        {tip && (
          <div className="heat-tooltip" style={{ left: tip.left, top: tip.top }} aria-hidden="true">
            <strong>{tip.count}</strong> {t('reports.newConversationsWord', { count: tip.count })}
            <span>
              {tip.label} {hourLabel(tip.hour)}
            </span>
          </div>
        )}
      </div>

      {/* Scale: the same five steps as the cells */}
      <div className="heat-scale" aria-hidden="true">
        <span>{t('reports.fewer')}</span>
        {[0, 1, 2, 3, 4].map((level) => (
          <i key={level} className={`heat-cell is-level-${level}`} />
        ))}
        <span>{t('reports.more')}</span>
      </div>

      <details className="trend-table">
        <summary>{t('reports.viewTable')}</summary>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('reports.day')}</th>
                <th>{t('reports.hour')}</th>
                <th className="is-number">{t('reports.newConversationsTitle')}</th>
              </tr>
            </thead>
            <tbody>
              {slots.length === 0 ? (
                <tr>
                  <td colSpan={3}>{t('reports.noneStarted')}</td>
                </tr>
              ) : (
                slots.map((slot) => (
                  <tr key={`${slot.day}-${slot.hour}`}>
                    <td>{slot.label}</td>
                    <td>{hourLabel(slot.hour)}</td>
                    <td className="is-number">{slot.count}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
