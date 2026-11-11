// Legal page: renders Privacy policy or Terms of service: the texts are `legal.<page>` in locales/en.json and
// the revision date is LEGAL_UPDATED (utils/constants/constants).
// Styled by ./legal.css. Rendered by routes/index.jsx at urls.privacyPolicy and urls.termsOfService inside PublicLayout.
import { Trans, useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { formatDate } from 'helpers/formatTime'
import { urls } from 'routes/url'
import { LEGAL_UPDATED } from 'utils/constants/constants'
import './legal.css'

/**
 * Shows one legal document (title, last updated date and numbered sections).
 * `page` is 'privacy-policy' or 'terms-of-service' and picks the texts under `legal.<page>`.
 * Used in: routes/index.jsx (privacy policy and terms of service routes)
 */
export default function Legal({ page }) {
  const { t } = useTranslation()
  const content = t(`legal.${page}`, { returnObjects: true })

  return (
    <section className="section">
      <div className="container legal">
        <span className="eyebrow">{t('footer.legal')}</span>
        <h1 className="display-2">{content.title}</h1>
        <p className="muted">{t('legal.updated', { date: formatDate(new Date(`${LEGAL_UPDATED[page]}T00:00:00`)) })}</p>
        <div className="legal-body">
          {content.sections.map((section, index) => (
            <section key={section.heading}>
              <h2>
                {index + 1}. {section.heading}
              </h2>
              <p>{section.text}</p>
            </section>
          ))}
        </div>
        <p className="muted">
          <Trans i18nKey="legal.questions" components={{ link: <Link to={urls.contactUs} className="link" /> }} />
        </p>
      </div>
    </section>
  )
}
