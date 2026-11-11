// Help center marketing section: step tabs on the left and a sample help center portal on the right.
// Styled by ./helpCenterSection.css. Rendered by pages/home/Home.jsx and pages/features/Features.jsx.
import { useState } from 'react'
import { ArrowRight, BookOpen, Eye, Search, ThumbsUp } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { urls } from 'routes/url'
import { HELP_CENTER_STEPS } from 'utils/constants/constants'
import { ARTICLE_CATEGORIES } from 'utils/constants/mockData'
import './helpCenterSection.css'

// View counts of the sample articles listed for the 'search' step (titles: `home.hc.sample.results`). Invented, for the demo only.
const SAMPLE_VIEWS = [128, 342]

/**
 * Help center section: HELP_CENTER_STEPS tabs that change the sample portal preview
 * ('search' lists matching articles, 'feedback' shows an article's views and votes, other steps show the category grid).
 * Used in: pages/home/Home.jsx, pages/features/Features.jsx
 */
export default function HelpCenterSection() {
  const { t } = useTranslation()
  // id of the selected step tab; controls the portal preview
  const [active, setActive] = useState(HELP_CENTER_STEPS[0])

  return (
    <section className="section" id="help-center">
      <div className="container">
        <div className="hc-grid">
          {/* Section: heading, step tabs and link to the public help center */}
          <div>
            <div className="section-heading is-left">
              <span className="eyebrow">
                <BookOpen size={14} /> {t('nav.helpCenter')}
              </span>
              <h2 className="display-2">{t('home.hc.title')}</h2>
              <p className="lead">{t('home.hc.lead')}</p>
            </div>

            <div className="hc-steps" role="tablist">
              {HELP_CENTER_STEPS.map((step, index) => (
                <button
                  key={step}
                  type="button"
                  role="tab"
                  aria-selected={active === step}
                  className={active === step ? 'hc-step is-active' : 'hc-step'}
                  onClick={() => setActive(step)}
                >
                  <span>{String(index + 1).padStart(2, '0')}</span>
                  <div>
                    <strong>{t(`home.hc.steps.${step}.title`)}</strong>
                    {active === step && <p>{t(`home.hc.steps.${step}.text`)}</p>}
                  </div>
                </button>
              ))}
            </div>
            <Link to={urls.helpCenter} className="btn btn-outline hc-cta">
              {t('home.hc.visit')} <ArrowRight size={16} />
            </Link>
          </div>

          {/* Section: sample help center portal preview */}
          <div className="hc-portal card">
            <div className="hc-portal-bar">
              <BookOpen size={12} /> /help-center
            </div>
            <div className="hc-portal-hero">
              <div className="hc-portal-brand">
                <strong>{t('nav.helpCenter')}</strong>
              </div>
              <h3>{t('hc.title')}</h3>
              <div className="hc-portal-search">
                <Search size={16} />
                {active === 'search' ? t('home.hc.sample.query') : t('home.hc.sample.searchPlaceholder')}
              </div>
            </div>

            {active === 'search' ? (
              <div className="hc-portal-answer">
                <span className="badge badge-blue">{t('hcAdmin.cat.articles', { count: SAMPLE_VIEWS.length })}</span>
                {t('home.hc.sample.results', { returnObjects: true }).map((title, index) => (
                  <p key={title}>
                    <b>{title}</b>{' '}
                    <span className="text-sm muted">
                      <Eye size={12} /> {SAMPLE_VIEWS[index]}
                    </span>
                  </p>
                ))}
              </div>
            ) : active === 'feedback' ? (
              <div className="hc-portal-answer">
                <span className="badge badge-green">
                  <ThumbsUp size={12} /> {t('home.hc.sample.helpful')}
                </span>
                <p>
                  <b>{t('home.hc.sample.results.1')}</b>
                </p>
                <span className="text-sm muted">
                  <Eye size={12} /> {t('home.hc.sample.helpfulStats')}
                </span>
              </div>
            ) : (
              <div className="hc-portal-grid">
                {ARTICLE_CATEGORIES.map((category, index) => (
                  <div key={category.id}>
                    <strong>{t(`home.hc.sample.categories.${category.id}`, { defaultValue: category.name })}</strong>
                    <span>{t('hcAdmin.cat.articles', { count: [8, 14, 11, 6][index] })}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
