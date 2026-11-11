// CtaBanner: the call-to-action banner near the bottom of marketing pages ("Start your free trial" / "Request a demo").
// Styled by `components/shared/CtaBanner/ctaBanner.css`. Rendered by `pages/home/Home.jsx`, `pages/features/Features.jsx`,
// `pages/solutions/Solutions.jsx` and `pages/pricing/Pricing.jsx`.
import { ArrowRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { urls } from 'routes/url'
import './ctaBanner.css'

/**
 * CTA banner with sign-up and contact-us buttons. Props: `title` and `text` – optional heading/description (have defaults).
 * Used in: `pages/home/Home.jsx`, `pages/features/Features.jsx`, `pages/pricing/Pricing.jsx`,
 * `pages/solutions/Solutions.jsx` (custom title)
 */
export default function CtaBanner({ title, text }) {
  const { t } = useTranslation()
  return (
    <section className="section-tight">
      <div className="container">
        <div className="cta-banner">
          <div>
            <h2 className="display-2">{title ?? t('cta.title')}</h2>
            <p>{text ?? t('cta.text')}</p>
          </div>
          {/* Section: action buttons */}
          <div className="cta-banner-actions">
            <Link to={urls.contactUs} className="btn btn-primary btn-lg">
              {t('cta.startTrial')} <ArrowRight size={18} />
            </Link>
            <Link to={urls.contactUs} className="btn btn-glass btn-lg">
              {t('nav.requestDemo')}
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}
