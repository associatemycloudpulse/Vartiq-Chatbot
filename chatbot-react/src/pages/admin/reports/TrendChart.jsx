// Line chart per day for the Insights page (inline SVG, no chart library). Used twice: new vs resolved conversations (two
// series) and the median first-reply time (one series, with a soft area under the line). 2px lines, ringed end dots, hairline
// grid, a crosshair + tooltip on hover / arrow keys, a legend for two or more series, end labels only when they do not collide,
// days without a value leave a gap instead of a false zero, and a table view underneath.
// Styled by ./reports.css (.trend-*). Rendered by pages/admin/reports/Reports.jsx.
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDayKey } from 'helpers/formatTime'

// New vs resolved, the default; `label` / `short` are translation keys (a series passed in may use plain text, which
// t() returns unchanged). Colours come from --viz-N in reports.css (validated for light and dark surfaces).
const DEFAULT_SERIES = [
  { key: 'created', label: 'reports.newConversationsTitle', short: 'reports.new', className: 'is-series-1' },
  { key: 'resolved', label: 'status.resolved', short: 'status.resolved', className: 'is-series-2' },
]
const HEIGHT = 240
const MARGIN = { top: 28, right: 92, bottom: 28, left: 40 }
// End labels closer than this (px) would overlap, so the legend carries identity alone. Used in: this file.
const LABEL_GAP = 14

/**
 * Smallest "nice" axis maximum (1, 2 or 5 × 10ⁿ steps, four of them) that covers `value`; steps stay whole numbers from 4 up
 * and use one decimal below that, so a chart of minutes under 4 does not get a ruler of zeros.
 * Used in: this file (y scale).
 */
function niceScale(value) {
  const raw = Math.max(value, 0.4) / 4
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * magnitude).find((candidate) => candidate >= raw)
  const rounded = step >= 1 ? Math.ceil(step) : Math.round(step * 10) / 10
  return { max: Math.round(rounded * 4 * 10) / 10, step: rounded }
}

/**
 * Width of the element, kept up to date with a ResizeObserver (falls back to 640 before the first measure).
 * Used in: this file (chart width).
 */
function useWidth(ref) {
  const [width, setWidth] = useState(640)
  useEffect(() => {
    const node = ref.current
    if (!node) return undefined
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.floor(entry.contentRect.width))))
    observer.observe(node)
    return () => observer.disconnect()
  }, [ref])
  return width
}

/**
 * Per-day chart for `days` ([{ date: 'YYYY-MM-DD', ...one number (or null) per series key }]).
 * Props: `series` – [{ key, label, short, className }] (default: new vs resolved); `format(value)` – a value as text for the
 * tooltip, table and end labels; `unit` – small note above the y axis ("minutes"); `area` – soft fill under a single series;
 * `ariaLabel` – what the chart shows; `ariaKey` – the translation key of the screen-reader sentence (day or hour wording); `labelOf(day)` – the x-axis / tooltip / table name of a point (default: the date, so the
 * chart can also run over the 24 hours of a day).
 * Used in: pages/admin/reports/Reports.jsx.
 */
export default function TrendChart({ days, series: seriesIn = DEFAULT_SERIES, format = (value) => String(value), unit, area = false, ariaLabel, ariaKey = 'reports.trendAria', labelOf = (day) => formatDayKey(day.date) }) {
  const { t } = useTranslation()
  const series = seriesIn.map((item) => ({ ...item, label: t(item.label), short: item.short && t(item.short) }))
  const wrapRef = useRef(null)
  const width = useWidth(wrapRef)
  // Index of the day under the pointer / keyboard focus (null = no crosshair).
  const [active, setActive] = useState(null)

  const plotWidth = width - MARGIN.left - MARGIN.right
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom
  const values = days.flatMap((day) => series.map((item) => day[item.key])).filter((value) => value != null)
  const { max, step } = niceScale(Math.max(0, ...values))
  const x = (index) => MARGIN.left + (days.length === 1 ? plotWidth / 2 : (index * plotWidth) / (days.length - 1))
  const y = (value) => MARGIN.top + plotHeight - (value / max) * plotHeight
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, index) => Math.round(index * step * 10) / 10)
  // Up to six evenly spaced day labels on the x axis.
  const xTicks = [...new Set(Array.from({ length: Math.min(6, days.length) }, (_, k) => Math.round((k * (days.length - 1)) / Math.max(1, Math.min(6, days.length) - 1))))]

  /**
   * The runs of consecutive days that have a value for `key`, as [[x, y], ...] lists: a day without a value ends the run, so
   * the line has a gap there instead of dropping to zero.
   * Used in: this file (lines, areas, lone dots).
   */
  const runs = (key) => {
    const result = []
    let current = []
    days.forEach((day, index) => {
      if (day[key] == null) {
        if (current.length) result.push(current)
        current = []
      } else {
        current.push([x(index), y(day[key])])
      }
    })
    if (current.length) result.push(current)
    return result
  }

  const last = days.length - 1
  const endValues = series.map((item) => days[last]?.[item.key])
  const endY = endValues.map((value) => (value == null ? null : y(value)))
  const showEndLabels = days.length > 0 && endY.every((value) => value != null) && (series.length === 1 || endY.slice(1).every((value, i) => Math.abs(value - endY[i]) >= LABEL_GAP))

  /** Snaps a pointer x position to the nearest day. Used in: this file (hit area onPointerMove). */
  const pickDay = (event) => {
    const box = event.currentTarget.getBoundingClientRect()
    const px = ((event.clientX - box.left) / box.width) * width
    const index = days.length === 1 ? 0 : Math.round(((px - MARGIN.left) / plotWidth) * (days.length - 1))
    setActive(Math.min(last, Math.max(0, index)))
  }

  /** ← / → move the crosshair, Home / End jump, Esc hides it. Used in: this file (chart onKeyDown). */
  const onKeyDown = (event) => {
    const moves = { ArrowLeft: -1, ArrowRight: 1 }
    if (event.key in moves) {
      event.preventDefault()
      setActive((current) => Math.min(last, Math.max(0, (current ?? last) + moves[event.key])))
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      setActive(event.key === 'Home' ? 0 : last)
    } else if (event.key === 'Escape') {
      setActive(null)
    }
  }

  const activeDay = active == null ? null : days[active]
  const tooltipLeft = active == null ? 0 : x(active)
  const flip = tooltipLeft > width * 0.6
  const shown = (value) => (value == null ? '—' : format(value))

  return (
    <div className="trend">
      {/* Legend: for two or more series (a single series is named by the card title); line keys mirror the marks */}
      {series.length > 1 && (
        <div className="trend-legend">
          {series.map((item) => (
            <span key={item.key}>
              <i className={item.className} aria-hidden="true" /> {item.label}
            </span>
          ))}
        </div>
      )}

      <div
        className="trend-plot"
        ref={wrapRef}
        tabIndex={0}
        role="img"
        aria-label={t(ariaKey, { label: ariaLabel ?? t('reports.perDay'), days: days.length })}
        onKeyDown={onKeyDown}
        onFocus={() => setActive((current) => current ?? last)}
        onBlur={() => setActive(null)}
      >
        <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} aria-hidden="true">
          {/* Hairline grid + y ticks */}
          {ticks.map((tick) => (
            <g key={tick}>
              <line className="trend-grid" x1={MARGIN.left} x2={MARGIN.left + plotWidth} y1={y(tick)} y2={y(tick)} />
              <text className="trend-tick" x={MARGIN.left - 8} y={y(tick)} dy="0.32em" textAnchor="end">
                {tick}
              </text>
            </g>
          ))}
          {unit && (
            <text className="trend-tick" x={MARGIN.left - 8} y={MARGIN.top - 16} textAnchor="end">
              {unit}
            </text>
          )}
          {/* X axis day labels */}
          {xTicks.map((index) => (
            <text key={index} className="trend-tick" x={x(index)} y={HEIGHT - 8} textAnchor={index === 0 && days.length > 1 ? 'start' : index === last && days.length > 1 ? 'end' : 'middle'}>
              {labelOf(days[index])}
            </text>
          ))}
          {/* Soft area under a single series */}
          {area &&
            series.length === 1 &&
            runs(series[0].key)
              .filter((run) => run.length > 1)
              .map((run, index) => (
                <polygon
                  key={index}
                  className={`trend-area ${series[0].className}`}
                  points={`${run[0][0]},${y(0)} ${run.map(([px, py]) => `${px},${py}`).join(' ')} ${run[run.length - 1][0]},${y(0)}`}
                />
              ))}
          {/* Crosshair */}
          {active != null && <line className="trend-crosshair" x1={x(active)} x2={x(active)} y1={MARGIN.top} y2={MARGIN.top + plotHeight} />}
          {/* Lines (a lone day with a value between gaps is drawn as a dot), then end dots and the active day's dots with a surface ring */}
          {series.map((item) =>
            runs(item.key).map((run, index) =>
              run.length > 1 ? (
                <polyline key={`${item.key}-${index}`} className={`trend-line ${item.className}`} points={run.map(([px, py]) => `${px},${py}`).join(' ')} />
              ) : (
                <circle key={`${item.key}-${index}`} className={`trend-dot ${item.className}`} cx={run[0][0]} cy={run[0][1]} r={4} />
              ),
            ),
          )}
          {series.map((item) =>
            [last, active]
              .filter((index, position, list) => index != null && index >= 0 && list.indexOf(index) === position && days[index]?.[item.key] != null)
              .map((index) => (
                <circle key={`${item.key}-dot-${index}`} className={`trend-dot ${item.className}`} cx={x(index)} cy={y(days[index][item.key])} r={4} />
              )),
          )}
          {/* Direct end labels, only when they have room */}
          {showEndLabels &&
            series.map((item, index) => (
              <text key={item.key} className="trend-end-label" x={x(last) + 10} y={endY[index]} dy="0.32em">
                {series.length > 1 ? `${item.short} ` : ''}
                {format(endValues[index])}
              </text>
            ))}
          {/* Hit area for the crosshair (bigger than the lines) */}
          <rect
            className="trend-hit"
            x={MARGIN.left - 12}
            y={MARGIN.top}
            width={plotWidth + 24}
            height={plotHeight}
            onPointerMove={pickDay}
            onPointerLeave={() => setActive(null)}
          />
        </svg>

        {activeDay && (
          <div className={flip ? 'trend-tooltip is-flipped' : 'trend-tooltip'} style={{ left: tooltipLeft, top: MARGIN.top }} aria-hidden="true">
            <span className="trend-tooltip-day">{labelOf(activeDay)}</span>
            {series.map((item) => (
              <span key={item.key} className="trend-tooltip-row">
                <i className={item.className} />
                <strong>{shown(activeDay[item.key])}</strong> {item.label.toLocaleLowerCase()}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Table view: every value without hovering */}
      <details className="trend-table">
        <summary>{t('reports.viewTable')}</summary>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('reports.day')}</th>
                {series.map((item) => (
                  <th key={item.key} className="is-number">
                    {item.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map((day) => (
                <tr key={day.date}>
                  <td>{labelOf(day)}</td>
                  {series.map((item) => (
                    <td key={item.key} className="is-number">
                      {shown(day[item.key])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
