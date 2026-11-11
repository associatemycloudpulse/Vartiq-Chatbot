// Customer start page: the dashboard's cards, the conversations that wait longest and a sample team, all sample data read from
// /v1/customer/overview. The cards look like the real dashboard's but are not clickable controls: nothing here changes anything.
// Styled by pages/admin/dashboard/dashboard.css (the same card styles). Rendered by routes/index.jsx at urls.customerDashboard.
import { CircleCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import Avatar from 'components/shared/Avatar/Avatar'
import { urls } from 'routes/url'
import { fetchCustomerOverview } from 'store/thunks/customerThunk'
import 'pages/admin/dashboard/dashboard.css'
import CustomerState from './CustomerState'
import useCustomerData from './useCustomerData'

/**
 * "12 min" / "1 h 5 min" for a wait in minutes. Used in: this file (attention rows).
 */
const waited = (minutes) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`)

/**
 * "1:34" for seconds, or a dash. Used in: this file (team table).
 */
const duration = (seconds) => (seconds == null ? '—' : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`)

/**
 * The customer dashboard page. Takes no props.
 * Used in: routes/index.jsx.
 */
export default function CustomerDashboard() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { data, error, reload } = useCustomerData(fetchCustomerOverview, undefined)
  if (!data) return <CustomerState error={error} onRetry={reload} />

  const { tiles } = data
  const cards = [
    { id: 'open', value: tiles.open, tone: 'accent' },
    { id: 'unattended', value: tiles.unattended, tone: tiles.unattended > 0 ? 'warn' : 'neutral' },
    { id: 'unassigned', value: tiles.unassigned, tone: tiles.unassigned > 0 ? 'warn' : 'neutral' },
    { id: 'pending', value: tiles.pending, tone: 'neutral' },
    { id: 'resolved', value: tiles.resolvedToday, tone: 'ok', values: { total: tiles.resolvedTotal } },
  ]

  return (
    <div className="page dashboard-overview">
      <div className="dash-head">
        <div>
          <h2>{t('customer.welcome', { workspace: data.workspace.name })}</h2>
          <p>{t('customer.subtitle')}</p>
        </div>
        <Link to={urls.customerInbox} className="dash-primary">
          {t('customer.seeInbox')}
        </Link>
      </div>

      {/* Section: the cards (display only) */}
      <div className="kpi-grid">
        {cards.map((card) => (
          <div key={card.id} className={`kpi-card is-${card.tone}`}>
            <span className="kpi-label">
              <span className="kpi-dot" aria-hidden="true" /> {t(`dashboard.tiles.${card.id}.label`)}
            </span>
            <strong>{card.value}</strong>
            <small>{t(`dashboard.tiles.${card.id}.detail`, card.values)}</small>
          </div>
        ))}
      </div>

      <div className="dash-lower">
        {/* Section: who has waited longest */}
        <section className="dash-card dash-attention">
          <div className="dash-card-head">
            <h2>{t('dashboard.attention')}</h2>
            <span>{t('dashboard.longestFirst')}</span>
          </div>
          {data.attention.length === 0 ? (
            <div className="dash-empty">
              <CircleCheck size={28} aria-hidden="true" />
              <p>{t('dashboard.caughtUp')}</p>
            </div>
          ) : (
            <ul className="attention-list">
              {data.attention.map((conversation) => (
                <li key={conversation.id}>
                  <button type="button" onClick={() => navigate(`${urls.customerInbox}?open=${conversation.id}`)}>
                    <Avatar name={conversation.name} size="sm" />
                    <span className="attention-who">
                      <strong>{conversation.name}</strong>
                      <span>{conversation.company}</span>
                    </span>
                    <span className="attention-channel">{conversation.inbox}</span>
                    <span className="attention-wait">{waited(conversation.waitingMinutes)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Section: a sample team */}
        <section className="dash-card dash-team">
          <div className="dash-card-head">
            <h2>{t('dashboard.team.title')}</h2>
            <span>{t('customer.sampleTeam')}</span>
          </div>
          <div className="dash-table-box">
            <table className="dash-table">
              <thead>
                <tr>
                  <th scope="col">{t('dashboard.teammate')}</th>
                  <th scope="col">{t('dashboard.team.status')}</th>
                  <th scope="col" className="is-number">{t('dashboard.tiles.open.label')}</th>
                  <th scope="col" className="is-number">{t('dashboard.teamCards.closedToday')}</th>
                  <th scope="col" className="is-number">{t('dashboard.teamCards.avgReply')}</th>
                  <th scope="col" className="is-number">{t('dashboard.teamCards.csat')}</th>
                </tr>
              </thead>
              <tbody>
                {data.team.map((member) => (
                  <tr key={member.name}>
                    <th scope="row">
                      <span className="team-who">
                        <Avatar name={member.name} size="sm" />
                        <span>{member.name}</span>
                      </span>
                    </th>
                    <td>{t(`customer.status.${member.status}`)}</td>
                    <td className="is-number">{member.open}</td>
                    <td className="is-number">{member.closedToday}</td>
                    <td className="is-number">{duration(member.avgReplySeconds)}</td>
                    <td className="is-number">{member.csat == null ? '—' : member.csat.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  )
}
