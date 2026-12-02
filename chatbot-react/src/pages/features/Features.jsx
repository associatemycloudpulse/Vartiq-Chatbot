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
      <section className="pageHero pixelBg">
        <div className="container">
          <span className="eyebrow">
            <Sparkles size={14} /> {t('nav.product')}
          </span>
          <h1 className="display1">{t('features.title')}</h1>
          <p className="lead">{t('features.lead')}</p>
          <div className="btnRow isCenter">
            <Link to={urls.contactUs} className="btn btnPrimary btnLg">
              {t('cta.startTrial')}
            </Link>
            <Link to={urls.contactUs} className="btn btnOutline btnLg">
              {t('nav.requestDemo')}
            </Link>
          </div>
        </div>
      </section>

      {/* Section: shared inbox copy, bullet list and product preview */}
      <section className="sectionTight">
        <div className="container">
          <div className="split featuresInbox">
            <div className="splitCopy">
              <span className="eyebrow">
                <Inbox size={14} /> {t('features.grid.inbox.title')}
              </span>
              <h2 className="display2">{t('features.inboxTitle')}</h2>
              <p className="lead">{t('features.inboxLead')}</p>
            </div>
            {/* Bullet points: features.inboxPoints in locales/en.json */}
            <ul className="checkList">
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
      <section className="section sectionMuted">
        <div className="container">
          <div className="sectionHeading">
            <span className="eyebrow">
              <MessagesSquare size={14} /> {t('features.more')}
            </span>
            <h2 className="display2">{t('features.moreTitle')}</h2>
          </div>
          <div className="featuresGrid">
            {FEATURE_GRID.map((feature) => {
              const Icon = ICONS[feature.icon]
              return (
                <article key={feature.id} id={`feature-${feature.id}`} className="featureCard card">
                  <span className="featureCardIcon">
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
