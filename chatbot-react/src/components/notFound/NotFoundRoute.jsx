// NotFoundRoute: the "404 – page not found" screen with links back to home and the help center.
// Styled only by global classes in `assets/css/style.css` (no own CSS file).
// Rendered by `routes/index.jsx` (catch-all "*" public route) and `pages/helpCenter/article/Article.jsx` (unknown article slug).
import { ArrowLeft, MessageCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { urls } from 'routes/url'

/**
 * Shows the 404 message with "Back to home" and "Visit help center" buttons. Takes no props.
 * Used in: `routes/index.jsx` (path="*" inside PublicLayout), `pages/helpCenter/article/Article.jsx` (article not found)
 */
export default function NotFoundRoute() {
  const { t } = useTranslation()
  return (
    <section className="section pixelBg">
      <div className="container sectionHeading">
        {/* Section: 404 badge, heading and message */}
        <span className="eyebrow">
          <MessageCircle size={14} /> {t('errors.notFoundBadge')}
        </span>
        <h1 className="display1">{t('errors.notFoundTitle')}</h1>
        <p className="lead">{t('errors.notFoundText')}</p>
        {/* Section: navigation buttons */}
        <div className="btnRow isCenter">
          <Link to={urls.home} className="btn btnPrimary btnLg">
            <ArrowLeft size={18} /> {t('errors.backHome')}
          </Link>
          <Link to={urls.helpCenter} className="btn btnOutline btnLg">
            {t('errors.visitHelp')}
          </Link>
        </div>
      </div>
    </section>
  )
}
