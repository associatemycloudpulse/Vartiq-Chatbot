// Customer profile: the account's name and email (read-only) and the password change. A demo account has no other settings.
// Styled by pages/admin/profile/profile.css. Rendered by routes/index.jsx at urls.customerProfile.
import { useTranslation } from 'react-i18next'
import { useSelector } from 'react-redux'
import PasswordSection from 'pages/admin/profile/PasswordSection'
import 'pages/admin/profile/profile.css'

/**
 * The customer's profile page. Takes no props.
 * Used in: routes/index.jsx.
 */
export default function CustomerProfile() {
  const { t } = useTranslation()
  const user = useSelector((store) => store.auth.user)

  return (
    <div className="page profile-page">
      <div className="page-header">
        <div>
          <h1>{t('customer.nav.profile')}</h1>
          <p>{t('customer.profileIntro')}</p>
        </div>
      </div>
      <div className="profile-panel-wrap">
        <section className="profile-panel" aria-labelledby="customer-account-title">
          <header className="profile-head">
            <div>
              <h2 id="customer-account-title">{t('customer.account')}</h2>
              <p>{t('customer.accountIntro')}</p>
            </div>
          </header>
          <dl className="team-details-list">
            <div>
              <dt>{t('common.name')}</dt>
              <dd>{user?.name}</dd>
            </div>
            <div>
              <dt>{t('common.email')}</dt>
              <dd>{user?.email}</dd>
            </div>
          </dl>
        </section>
        <PasswordSection />
      </div>
    </div>
  )
}
