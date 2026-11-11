// Pieces of the admin dashboard that read the Insights numbers or the "needs attention" list: a KPI card with its small trend line,
// the channel share list and the waiting-customers table. All numbers come from the server's answers (GET reports/overview and
// GET conversations/overview); nothing here is invented, and a missing number shows a dash or a short note.
// Styled by ./dashboard.css. Rendered by pages/admin/dashboard/Dashboard.jsx.
import { ArrowDown, ArrowRight, ArrowUp, Minus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import Avatar from 'components/shared/Avatar/Avatar'
import { timeAgo } from 'helpers/formatTime'
import { channelParts } from 'pages/admin/reports/insightFormat'
import Sparkline from 'pages/admin/reports/Sparkline'

const DELTA_ICONS = { up: ArrowUp, down: ArrowDown, flat: Minus }

/**
 * One headline number of the last 7 days with its shape (small line) and how it moved against the 7 days before.
 * `delta` is the object from insightFormat.deltaView (or null when there is nothing to compare with).
 * Used in: pages/admin/dashboard/Dashboard.jsx (Insights row).
 */
export function InsightKpi({ label, value, detail, delta, spark }) {
  const { t } = useTranslation()
  const Icon = delta ? DELTA_ICONS[delta.direction] : null
  return (
    <div className="dash-kpi">
      <span className="dash-kpi-label">{label}</span>
      <div className="dash-kpi-main">
        <strong>{value}</strong>
        {spark && <Sparkline values={spark} />}
      </div>
      <div className="dash-kpi-foot">
        {delta ? (
          <span className={`dash-delta is-${delta.tone}`}>
            <Icon size={12} aria-hidden="true" /> {delta.text}
          </span>
        ) : (
          <span className="dash-delta is-none">{t('reports.noEarlier')}</span>
        )}
        {detail && <small>{detail}</small>}
      </div>
    </div>
  )
}

/**
 * Where the conversations of the last 7 days came from: one row per channel with its share as a bar, the percent and the count.
 * Channel colours are the Insights ones (insightFormat.channelParts), so a channel looks the same on both pages.
 * Used in: pages/admin/dashboard/Dashboard.jsx (Channels card).
 */
export function ChannelShare({ channels }) {
  const { t } = useTranslation()
  const parts = channelParts(channels ?? [])
  if (parts.length === 0) return <p className="dash-note">{t('reports.noChannels')}</p>
  return (
    <ul className="share-list">
      {parts.map((part) => (
        <li key={part.key}>
          <div className="share-row">
            <span className="share-name">
              <i className={`share-dot ${part.slot ? `is-slot-${part.slot}` : 'is-other'}`} aria-hidden="true" />
              {part.label}
            </span>
            <span className="share-value">
              <strong>{part.percent}%</strong> <small>({part.value.toLocaleString()})</small>
            </span>
          </div>
          <div className="share-track" aria-hidden="true">
            <span className={`share-fill ${part.slot ? `is-slot-${part.slot}` : 'is-other'}`} style={{ width: `${part.percent}%` }} />
          </div>
        </li>
      ))}
    </ul>
  )
}

/**
 * Open conversations whose customer has waited longest: who, which channel, how long, and the customer's last words. A row opens
 * that conversation in the inbox (`onOpen(conversation)`).
 * Used in: pages/admin/dashboard/Dashboard.jsx (Needs attention card).
 */
export function AttentionTable({ items, onOpen }) {
  const { t } = useTranslation()
  return (
    <div className="dash-table-box">
      <table className="dash-table attention-table">
        <thead>
          <tr>
            <th scope="col">{t('dashboard.attentionCols.customer')}</th>
            <th scope="col">{t('dashboard.attentionCols.channel')}</th>
            <th scope="col">{t('dashboard.attentionCols.waiting')}</th>
            <th scope="col" className="hide-sm">
              {t('dashboard.attentionCols.message')}
            </th>
            <th scope="col">
              <span className="sr-only">{t('dashboard.attentionCols.open')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((conversation) => {
            const waitingSince = new Date(conversation.lastPublicMessage?.createdAt ?? 0).getTime()
            return (
              <tr key={conversation.id}>
                <th scope="row">
                  <span className="team-who">
                    <Avatar name={conversation.contact.name} size="sm" />
                    <span className="attention-who">
                      <strong>{conversation.contact.name}</strong>
                      {conversation.contact.company && <span>{conversation.contact.company}</span>}
                    </span>
                  </span>
                </th>
                <td>
                  <span className="attention-channel">{t(`channels.${conversation.inbox?.toLowerCase()}`, { defaultValue: conversation.inbox })}</span>
                </td>
                <td className="attention-wait">{timeAgo(waitingSince)}</td>
                <td className="hide-sm attention-snippet" title={conversation.lastPublicMessage?.text ?? ''}>
                  {conversation.lastPublicMessage?.text || '—'}
                </td>
                <td className="is-number">
                  <button type="button" className="attention-open" onClick={() => onOpen(conversation)} aria-label={t('dashboard.attentionOpenFor', { name: conversation.contact.name })}>
                    {t('dashboard.attentionCols.open')} <ArrowRight size={14} aria-hidden="true" />
                  </button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
