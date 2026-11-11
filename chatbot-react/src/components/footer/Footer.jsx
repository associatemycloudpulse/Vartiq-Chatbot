// Footer: the public website footer (brand blurb, link columns, copyright and legal links).
// Styled by `components/footer/footer.css`. Rendered by `layouts/PublicLayout.jsx`.
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import Logo from 'components/shared/Logo/Logo'
import { FOOTER_LINKS } from 'utils/constants/constants'
import './footer.css'

// Current year, computed once, shown in the copyright line. Used in: this file (footer-bottom)
const YEAR = new Date().getFullYear()

/**
 * Site footer. Link columns come from `FOOTER_LINKS` in `utils/constants/constants`. Takes no props.
 * Used in: `layouts/PublicLayout.jsx`
 */
export default function Footer() {
  const { t } = useTranslation()
  return (
    <footer className="site-footer">
      <div className="container">
        {/* Section: brand column + link columns */}
        <div className="footer-top">
          <div className="footer-brand">
            <Logo />
            <p>{t('footer.blurb')}</p>
          </div>

          {FOOTER_LINKS.map((group) => (
            <div key={group.title} className="footer-col">
              <h3>{t(group.title)}</h3>
              <ul>
                {group.links.map((link) => (
                  <li key={link.label}>
                    <Link to={link.to}>{t(link.label)}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {/* Section: copyright and legal links */}
        <div className="footer-bottom">
          <p>{t('footer.copyright', { year: YEAR })}</p>
          <div>
            <Link to="/privacy-policy">{t('footer.privacy')}</Link>
            <Link to="/terms-of-service">{t('footer.termsShort')}</Link>
            <Link to="/help-center">{t('footer.help')}</Link>
          </div>
        </div>
      </div>
    </footer>
  )
}
