// Solutions page: industry picker with a live conversation showcase, use-case cards and CTA banner.
// Styled by ./solutions.css. Rendered by routes/index.jsx at urls.solutions ('/solutions') inside PublicLayout.
import { Headphones, LifeBuoy, Rocket, ShoppingBag, Store, Truck, Landmark } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import IndustryShowcase from 'components/industries/IndustryShowcase'
import CtaBanner from 'components/shared/CtaBanner/CtaBanner'
import { urls } from 'routes/url'
import { HERO_STATS, INDUSTRIES } from 'utils/constants/constants'
import './solutions.css'

// Icon for each industry tile, keyed by INDUSTRIES[].id
const INDUSTRY_ICONS = { ecommerce: ShoppingBag, local: Store, logistics: Truck, fintech: Landmark }
// Icon for each use-case card, matched to `solutions.useCases` by index
const USE_CASE_ICONS = [Headphones, Rocket, LifeBuoy]

/**
 * Solutions page: lets visitors pick an industry and see a matching sample conversation.
 * The selected industry lives in the `?industry=` URL query so it can be shared/bookmarked.
 * Used in: routes/index.jsx (lazy-loaded route for urls.solutions)
 */
export default function Solutions() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  // Selected industry id from the URL, defaulting to the first industry
  const industry = params.get('industry') ?? INDUSTRIES[0].id

  /**
   * Saves the chosen industry id in the URL query (replacing history, not adding a new entry).
   * Used in: this file (industry tile onClick and IndustryShowcase onChange in components/industries/IndustryShowcase)
   */
  const selectIndustry = (id) => setParams({ industry: id }, { replace: true })

  return (
    <>
      {/* Section: page hero with HERO_STATS numbers */}
      <section className="page-hero pixel-bg">
        <div className="container">
          <span className="eyebrow">{t('nav.solutions')}</span>
          <h1 className="display-1">{t('solutions.title')}</h1>
          <p className="lead">{t('solutions.lead')}</p>
          <div className="solutions-stats">
            {HERO_STATS.map((stat) => (
              <div key={stat.id}>
                <strong>{stat.value}</strong>
                <span>{t(`solutions.stats.${stat.id}`)}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section: industry tiles and the IndustryShowcase conversation demo */}
      <section className="section-tight">
        <div className="container">
          <div className="solutions-industries">
            {INDUSTRIES.map((item) => {
              const Icon = INDUSTRY_ICONS[item.id]
              return (
                <button
                  key={item.id}
                  type="button"
                  className={item.id === industry ? 'solution-tile card is-active' : 'solution-tile card'}
                  onClick={() => selectIndustry(item.id)}
                >
                  <Icon size={22} />
                  <strong>{t(`industries.${item.id}.label`)}</strong>
                  <span>{t(`industries.${item.id}.points.0`)}</span>
                </button>
              )
            })}
          </div>
          <IndustryShowcase activeId={industry} onChange={selectIndustry} />
        </div>
      </section>

      {/* Section: use-case cards from USE_CASES */}
      <section className="section section-muted">
        <div className="container">
          <div className="section-heading">
            <span className="eyebrow">{t('solutions.useCasesEyebrow')}</span>
            <h2 className="display-2">{t('solutions.useCasesTitle')}</h2>
          </div>
          <div className="feature-cards">
            {t('solutions.useCases', { returnObjects: true }).map((useCase, index) => {
              const Icon = USE_CASE_ICONS[index]
              return (
                <article key={useCase.title} className="feature-card card">
                  <span className="feature-card-icon">
                    <Icon size={20} />
                  </span>
                  <h3>{useCase.title}</h3>
                  <p>{useCase.text}</p>
                  <Link to={urls.contactUs} className="link text-sm">
                    {t('solutions.talkExpert')}
                  </Link>
                </article>
              )
            })}
          </div>
        </div>
      </section>

      <CtaBanner title={t('solutions.ctaTitle')} />
    </>
  )
}
