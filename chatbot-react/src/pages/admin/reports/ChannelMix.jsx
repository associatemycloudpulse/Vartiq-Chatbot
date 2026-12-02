// "Where conversations come from" for the Insights page: a donut split into the channels (part of a whole), a legend that
// carries each channel's name, number and share (so no colour has to be read alone), and a cross-highlight between the two. The donut's middle shows the total.
// Every channel keeps one colour (insightFormat.js), a channel without a colour is shown as "Other". The exact numbers per
// channel are also in the "By channel" table under it.
// Styled by ./reports.css (.mix-*). Rendered by pages/admin/reports/Reports.jsx.
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { channelParts } from './insightFormat'
import { cap } from 'helpers/classNames'

/**
 * Donut for `channels` ([{ key, label, conversations }] from the server).
 * Used in: pages/admin/reports/Reports.jsx ("Where conversations come from" card).
 */
export default function ChannelMix({ channels }) {
  const { t } = useTranslation()
  // The part under the pointer (or the legend row), so the other parts fade back.
  const [hot, setHot] = useState(null)
  const parts = channelParts(channels)
  if (parts.length === 0) return <p className="muted textSm insightEmpty">{t('reports.noChannels')}</p>

  const slotClass = (part) => (part.slot ? `isSlot${cap(part.slot)}` : 'isOther')
  const total = parts.reduce((sum, part) => sum + part.value, 0)
  // Where each segment starts (percent of the ring): the sum of the parts before it.
  const offsets = parts.map((_, index) => parts.slice(0, index).reduce((sum, part) => sum + (part.value / total) * 100, 0))

  return (
    <div className="mix">
      <div className="mixDonut" onPointerLeave={() => setHot(null)}>
        <svg
          viewBox="0 0 120 120"
          role="img"
          aria-label={t('reports.byChannelAria', { list: parts.map((part) => `${part.label} ${part.value} (${part.percent}%)`).join(', ') })}
        >
          {/* One ring segment per channel; pathLength 100 makes the dash lengths plain percentages. */}
          {parts.map((part, index) => (
            <circle
              key={part.key}
              className={`mixSeg ${slotClass(part)}${hot && hot !== part.key ? ' isFaded' : ''}`}
              cx="60"
              cy="60"
              r="46"
              pathLength="100"
              strokeDasharray={`${Math.max(0, (part.value / total) * 100 - (parts.length > 1 ? 0.8 : 0))} 100`}
              strokeDashoffset={-offsets[index]}
              onPointerEnter={() => setHot(part.key)}
            >
              <title>{`${part.label}: ${part.value} (${part.percent}%)`}</title>
            </circle>
          ))}
        </svg>
        <div className="mixDonutTotal" aria-hidden="true">
          <strong>{total.toLocaleString()}</strong>
          <span>{t('reports.newConversationsWord', { count: total })}</span>
        </div>
      </div>
      <ul className="mixLegend">
        {parts.map((part) => (
          <li
            key={part.key}
            className={hot && hot !== part.key ? 'isFaded' : ''}
            onPointerEnter={() => setHot(part.key)}
            onPointerLeave={() => setHot(null)}
          >
            <i className={`mixSwatch ${slotClass(part)}`} aria-hidden="true" />
            <span className="mixName">{part.label}</span>
            <strong>{part.value.toLocaleString()}</strong>
            <span className="mixShare">{part.percent}%</span>
          </li>
        ))}
      </ul>
      <p className="muted textSm mixTotal">{t('reports.inRange', { count: total, total: total.toLocaleString() })}</p>
    </div>
  )
}
