// Customer insights preview: sample numbers and bars for the last 7 days (new vs resolved, first reply, rating, channel mix),
// read from /v1/customer/insights. Display only.
// Styled by layouts/customerLayout.css (.customer-bars, .customer-share). Rendered by routes/index.jsx at urls.customerInsights.
import { useTranslation } from 'react-i18next'
import { fetchCustomerInsights } from 'store/thunks/customerThunk'
import CustomerState from './CustomerState'
import useCustomerData from './useCustomerData'

/**
 * The insights preview page. Takes no props.
 * Used in: routes/index.jsx.
 */
export default function CustomerInsights() {
  const { t } = useTranslation()
  const { data, error, reload } = useCustomerData(fetchCustomerInsights, undefined)
  if (!data) return <CustomerState error={error} onRetry={reload} />

  const tallest = Math.max(...data.days.flatMap((day) => [day.created, day.resolved]))
  const reply = `${Math.floor(data.firstReplySeconds / 60)}:${String(data.firstReplySeconds % 60).padStart(2, '0')}`

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>{t('customer.nav.insights')}</h1>
          <p>{t('customer.insightsIntro')}</p>
        </div>
      </div>

      <div className="stat-grid">
        <div className="card stat-card">
          <span>{t('customer.insights.firstReply')}</span>
          <strong>{reply}</strong>
        </div>
        <div className="card stat-card">
          <span>{t('customer.insights.resolution')}</span>
          <strong>{Math.round(data.resolutionRate * 100)}%</strong>
        </div>
        <div className="card stat-card">
          <span>{t('customer.insights.csat')}</span>
          <strong>{data.csat.toFixed(1)} / 5</strong>
        </div>
      </div>

      <section className="dash-card">
        <div className="dash-card-head">
          <h2>{t('customer.insights.newVsResolved')}</h2>
          <span>{t('customer.insights.legend')}</span>
        </div>
        <div className="customer-bars" role="img" aria-label={t('customer.insights.newVsResolved')}>
          {data.days.map((day) => (
            <div key={day.label} className="customer-bar">
              <div className="customer-bar-pair">
                <span style={{ height: `${(day.created / tallest) * 100}%` }} title={`${day.created}`} />
                <span style={{ height: `${(day.resolved / tallest) * 100}%` }} title={`${day.resolved}`} />
              </div>
              <small>{day.label}</small>
            </div>
          ))}
        </div>
      </section>

      <section className="dash-card">
        <div className="dash-card-head">
          <h2>{t('customer.insights.channels')}</h2>
        </div>
        <div className="customer-share">
          {data.channels.map((channel) => (
            <div key={channel.name} className="customer-share-row">
              <span>{channel.name}</span>
              <div className="customer-share-track">
                <span style={{ width: `${channel.share * 100}%` }} />
              </div>
              <strong>{Math.round(channel.share * 100)}%</strong>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
