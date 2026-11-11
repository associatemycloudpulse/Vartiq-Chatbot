// "Your data stays yours" section: security points and CTAs next to a sample start-up terminal.
// Styled by ./openSource.css. Rendered by pages/home/Home.jsx.
import { Check, Server, ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { urls } from 'routes/url'
import './openSource.css'


/**
 * Data ownership section with links to contact us and pricing.
 * Used in: pages/home/Home.jsx
 */
export default function OpenSource() {
  const { t } = useTranslation()
  return (
    <section className="section">
      <div className="container">
        <div className="own-data">
          {/* Section: copy, security list and CTA buttons */}
          <div className="own-data-copy">
            <span className="eyebrow">
              <ShieldCheck size={14} /> {t('home.data.eyebrow')}
            </span>
            <h2 className="display-2">{t('home.data.title')}</h2>
            <p className="lead">{t('home.data.lead')}</p>
            {/* Security bullet points: home.data.points in locales/en.json */}
            <ul className="check-list">
              {t('home.data.points', { returnObjects: true }).map((item) => (
                <li key={item}>
                  <Check /> {item}
                </li>
              ))}
            </ul>
            <div className="btn-row">
              <Link to={urls.contactUs} className="btn btn-primary">
                {t('home.data.talk')}
              </Link>
              <Link to={urls.pricing} className="btn btn-outline">
                {t('home.data.pricing')}
              </Link>
            </div>
          </div>

          {/* Section: decorative start-up terminal */}
          <div className="own-data-terminal" aria-hidden="true">
            <div className="own-data-terminal-bar">
              <i />
              <i />
              <i />
              <span>terminal</span>
            </div>
            <pre>
              <code>
                <span className="t-muted">$</span> npm start{'\n'}
                <span className="t-green">✔</span> MongoDB connected{'\n'}
                <span className="t-green">✔</span> Live chat socket ready{'\n'}
                <span className="t-green">✔</span> Auto-resolve running{'\n\n'}
                <span className="t-blue">→</span> Vartiq API listening on port 5000
              </code>
            </pre>
            <div className="own-data-stats">
              <div>
                <Server size={18} />
                <strong>{t('home.data.db')}</strong>
                <span>{t('home.data.dbNote')}</span>
              </div>
              <div>
                <ShieldCheck size={18} />
                <strong>{t('home.data.roles')}</strong>
                <span>{t('home.data.rolesNote')}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
