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
    <section className="sectionTight">
      <div className="container">
        <div className="ctaBanner">
          <div>
            <h2 className="display2">{title ?? t('cta.title')}</h2>
            <p>{text ?? t('cta.text')}</p>
          </div>
          {/* Section: action buttons */}
          <div className="ctaBannerActions">
            <Link to={urls.contactUs} className="btn btnPrimary btnLg">
              {t('cta.startTrial')} <ArrowRight size={18} />
            </Link>
            <Link to={urls.contactUs} className="btn btnGlass btnLg">
              {t('nav.requestDemo')}
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}
