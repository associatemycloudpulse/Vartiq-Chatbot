// Pricing page: billing toggle, plan cards, plan comparison table, FAQ accordion and CTA banner.
// Styled by ./pricing.css. Rendered by routes/index.jsx at urls.pricing ('/pricing') inside PublicLayout.
import { useState } from 'react'
import { Check, Minus } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import Accordion from 'components/shared/Accordion/Accordion'
import CtaBanner from 'components/shared/CtaBanner/CtaBanner'
import { urls } from 'routes/url'
import { PLAN_COMPARISON, PLANS } from 'utils/constants/constants'
import './pricing.css'

/**
 * Renders one comparison table cell: a check icon for true, a dash for false, otherwise the value (a word such as
 * 'unlimited' is `pricing.values.<word>`; a number is shown as it is).
 * Used in: this file (Compare plans table body)
 */
function ComparisonValue({ value }) {
  const { t } = useTranslation()
  if (value === true) return <Check size={18} className="cmpYes" aria-label={t('pricing.included')} />
  if (value === false) return <Minus size={18} className="cmpNo" aria-label={t('pricing.notIncluded')} />
  return <span>{t(`pricing.values.${value}`, { defaultValue: value })}</span>
}

/**
 * Pricing page: lists PLANS with monthly/yearly prices, compares them and answers pricing FAQs.
 * Used in: routes/index.jsx (lazy-loaded route for urls.pricing)
 */
export default function Pricing() {
  const { t } = useTranslation()
  // 'monthly' or 'yearly'; picks which price (plan.price[billing]) each plan card shows
  const [billing, setBilling] = useState('yearly')

  return (
    <>
      {/* Section: page hero with Monthly / Yearly billing toggle */}
      <section className="pageHero pixelBg">
        <div className="container">
          <span className="eyebrow">{t('nav.pricing')}</span>
          <h1 className="display1">{t('pricing.title')}</h1>
          <p className="lead">{t('pricing.lead')}</p>
          <div className="segmented" role="group" aria-label={t('pricing.billingPeriod')}>
            <button
              type="button"
              className={billing === 'monthly' ? 'isActive' : ''}
              onClick={() => setBilling('monthly')}
            >
              {t('pricing.monthly')}
            </button>
            <button type="button" className={billing === 'yearly' ? 'isActive' : ''} onClick={() => setBilling('yearly')}>
              {t('pricing.yearly')} <span className="badge badgeGreen">{t('pricing.save')}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Section: plan cards (Enterprise links to contact us, others to sign up) */}
      <section className="sectionTight pricingPlansSection">
        <div className="container pricingPlans">
          {PLANS.map((plan) => (
            <article key={plan.id} className={plan.highlighted ? 'plan card isHighlighted' : 'plan card'}>
              {plan.highlighted && <span className="planRibbon">{t('pricing.popular')}</span>}
              <h2>{t(`pricing.plans.${plan.id}.name`)}</h2>
              <p className="muted textSm">{t(`pricing.plans.${plan.id}.description`)}</p>
              <div className="planPrice">
                {plan.price ? (
                  <>
                    <strong>${plan.price[billing]}</strong>
                    <span>{plan.price[billing] === 0 ? t('pricing.forever') : t('pricing.perAgent')}</span>
                  </>
                ) : (
                  <strong>{t('pricing.custom')}</strong>
                )}
              </div>
              <Link
                to={urls.contactUs}
                className={plan.highlighted ? 'btn btnPrimary btnBlock' : 'btn btnOutline btnBlock'}
              >
                {t(`pricing.plans.${plan.id}.cta`)}
              </Link>
              <ul className="checkList planFeatures">
                {t(`pricing.plans.${plan.id}.features`, { returnObjects: true }).map((feature) => (
                  <li key={feature}>
                    <Check /> {feature}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>

      {/* Section: Compare plans table from PLAN_COMPARISON */}
      <section className="section">
        <div className="container">
          <div className="sectionHeading">
            <h2 className="display2">{t('pricing.compare.title')}</h2>
          </div>
          <div className="card tableWrap">
            <table className="cmpTable">
              <thead>
                <tr>
                  <th>{t('footer.features')}</th>
                  {PLANS.map((plan) => (
                    <th key={plan.id}>{t(`pricing.plans.${plan.id}.name`)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {PLAN_COMPARISON.map((row) => (
                  <tr key={row.id}>
                    <td>{t(`pricing.compare.${row.id}`)}</td>
                    {row.values.map((value, index) => (
                      <td key={PLANS[index].id}>
                        <ComparisonValue value={value} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Section: pricing FAQs in an Accordion */}
      <section className="section sectionMuted">
        <div className="container pricingFaq">
          <div className="sectionHeading isLeft">
            <h2 className="display2">{t('pricing.faqTitle')}</h2>
            <p className="lead">
              <Trans i18nKey="pricing.faqLead" components={{ link: <Link to={urls.contactUs} className="link" /> }} />
            </p>
          </div>
          <Accordion items={t('pricing.faqs', { returnObjects: true })} />
        </div>
      </section>

      <CtaBanner />
    </>
  )
}
