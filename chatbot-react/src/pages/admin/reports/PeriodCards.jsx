// Four cards for the parts of the day (night, morning, afternoon, evening) for the Insights page: how many conversations
// started in each, its share of the range, and a "Busiest" mark on the biggest one. Counted from the same weekday x hour grid as
// the heatmap under it, so the numbers are always the real ones for the chosen range.
// Styled by ./reports.css (.period-*). Rendered by pages/admin/reports/Reports.jsx ("When customers write" card).
import { useTranslation } from 'react-i18next'
import { hourLabel, periodTotals } from './insightFormat'

/**
 * Cards for `hours` (7 rows of 24 counts, as the server sends them).
 * Used in: pages/admin/reports/Reports.jsx.
 */
export default function PeriodCards({ hours }) {
  const { t } = useTranslation()
  return (
    <ul className="period-cards">
      {periodTotals(hours).map((period) => (
        <li key={period.id} className={period.busiest ? 'period-card is-busiest' : 'period-card'}>
          <span className="period-name">
            {t(`reports.periods.${period.id}`)}
            <small>{`${hourLabel(period.from)} – ${hourLabel(period.to % 24)}`}</small>
          </span>
          <strong>{t('reports.newConversations', { count: period.count })}</strong>
          <span className="period-share">
            {period.percent}%{period.busiest && <b>{t('reports.busiestTag')}</b>}
          </span>
        </li>
      ))}
    </ul>
  )
}
