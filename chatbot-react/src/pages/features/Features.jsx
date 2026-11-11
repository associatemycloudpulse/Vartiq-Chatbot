// Features (Product) page: hero, shared inbox section, reused home sections, feature grid and CTA banner.
// Styled by ./features.css. Rendered by routes/index.jsx at urls.features ('/features') inside PublicLayout.
import {
  BookOpen,
  BellRing,
  ChartColumn,
  Check,
  Clock,
  Inbox,
  Megaphone,
  MessagesSquare,
  ShieldCheck,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import CtaBanner from 'components/shared/CtaBanner/CtaBanner'
import ProductPreview from 'components/productPreview/ProductPreview'
import { urls } from 'routes/url'
import { FEATURE_GRID } from 'utils/constants/constants'
import AgentSection from 'pages/home/agentSection/AgentSection'
import Omnichannel from 'pages/home/omnichannel/Omnichannel'
import HelpCenterSection from 'pages/home/helpCenterSection/HelpCenterSection'
import './features.css'

// Maps the icon name stored in FEATURE_GRID to its lucide-react icon component
const ICONS = { Inbox, Zap, Clock, BookOpen, ChartColumn, Users, Megaphone, ShieldCheck, BellRing }


/**
 * Features page: product overview built from page-specific sections plus the AgentSection,
 * Omnichannel and HelpCenterSection blocks shared with the home page.
 * Used in: routes/index.jsx (lazy-loaded route for urls.features)
 */
export default function Features() {
  const { t } = useTranslation()
  return (
    <>
      {/* Section: page hero with sign up / demo buttons */}
      <section className="page-hero pixel-bg">
        <div className="container">
          <span className="eyebrow">
            <Sparkles size={14} /> {t('nav.product')}
          </span>
          <h1 className="display-1">{t('features.title')}</h1>
          <p className="lead">{t('features.lead')}</p>
          <div className="btn-row is-center">
            <Link to={urls.contactUs} className="btn btn-primary btn-lg">
              {t('cta.startTrial')}
            </Link>
            <Link to={urls.contactUs} className="btn btn-outline btn-lg">
              {t('nav.requestDemo')}
            </Link>
          </div>
        </div>
      </section>

      {/* Section: shared inbox copy, bullet list and product preview */}
      <section className="section-tight">
        <div className="container">
          <div className="split features-inbox">
            <div className="split-copy">
              <span className="eyebrow">
                <Inbox size={14} /> {t('features.grid.inbox.title')}
              </span>
              <h2 className="display-2">{t('features.inboxTitle')}</h2>
              <p className="lead">{t('features.inboxLead')}</p>
            </div>
            {/* Bullet points: features.inboxPoints in locales/en.json */}
            <ul className="check-list">
              {t('features.inboxPoints', { returnObjects: true }).map((point) => (
                <li key={point}>
                  <Check /> {point}
                </li>
              ))}
            </ul>
          </div>
          <ProductPreview />
        </div>
      </section>

      {/* Section: sections reused from pages/home */}
      <AgentSection />
      <Omnichannel />
      <HelpCenterSection />

      {/* Section: "And much more" feature grid from FEATURE_GRID */}
      <section className="section section-muted">
        <div className="container">
          <div className="section-heading">
            <span className="eyebrow">
              <MessagesSquare size={14} /> {t('features.more')}
            </span>
            <h2 className="display-2">{t('features.moreTitle')}</h2>
          </div>
          <div className="features-grid">
            {FEATURE_GRID.map((feature) => {
              const Icon = ICONS[feature.icon]
              return (
                <article key={feature.id} id={`feature-${feature.id}`} className="feature-card card">
                  <span className="feature-card-icon">
                    <Icon size={20} />
                  </span>
                  <h3>{t(`features.grid.${feature.id}.title`)}</h3>
                  <p>{t(`features.grid.${feature.id}.text`)}</p>
                </article>
              )
            })}
          </div>
        </div>
      </section>

      <CtaBanner />
    </>
  )
}
