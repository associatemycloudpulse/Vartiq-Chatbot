// CustomerState: the loading / error placeholder every customer page shows until its sample data has arrived.
// Imported by pages/customer/*.
import { useTranslation } from 'react-i18next'
import Loader from 'components/shared/Loader/Loader'

/**
 * Props: `error` (text or ''), `onRetry()`. Shows the error with a "Try again" button, else the loader.
 * Used in: CustomerDashboard.jsx, CustomerInbox.jsx, CustomerInsights.jsx.
 */
export default function CustomerState({ error, onRetry }) {
  const { t } = useTranslation()
  if (!error) return <Loader label={t('common.loading')} />
  return (
    <div className="page empty-state" role="alert">
      <strong>{t('customer.loadFailed')}</strong>
      <span className="text-sm">{error}</span>
      <button type="button" className="btn btn-primary" onClick={onRetry}>
        {t('common.tryAgain')}
      </button>
    </div>
  )
}
