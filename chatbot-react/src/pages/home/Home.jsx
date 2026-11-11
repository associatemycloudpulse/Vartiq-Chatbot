// Home (landing) page: stacks the hero, team inbox, omnichannel, help center, industries,
// data-ownership and CTA sections. No own CSS file; each section imports its own CSS.
// Rendered by routes/index.jsx at urls.home ('/') inside PublicLayout.
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import IndustryShowcase from 'components/industries/IndustryShowcase'
import CtaBanner from 'components/shared/CtaBanner/CtaBanner'
import AgentSection from './agentSection/AgentSection'
import Hero from './hero/Hero'
import HelpCenterSection from './helpCenterSection/HelpCenterSection'
import Omnichannel from './omnichannel/Omnichannel'
import OpenSource from './openSource/OpenSource'

/**
 * Home page: the marketing landing page made of the section components in this folder.
 * Used in: routes/index.jsx (lazy-loaded route for urls.home)
 */
export default function Home() {
  const { t } = useTranslation()
  // Industry currently shown in IndustryShowcase (components/industries/IndustryShowcase)
  const [industry, setIndustry] = useState('ecommerce')



  return (
    <>
      <Hero />
      <AgentSection />
      <Omnichannel />
      <HelpCenterSection />

      {/* Section: "Solutions" industry picker with a sample conversation */}
      <section className="section">
        <div className="container">
          <div className="section-heading">
            <span className="eyebrow">{t('nav.solutions')}</span>
            <h2 className="display-2">{t('home.industries.title')}</h2>
            <p className="lead">{t('home.industries.lead')}</p>
          </div>
          <IndustryShowcase activeId={industry} onChange={setIndustry} />
        </div>
      </section>

      <OpenSource />
      <CtaBanner />
    </>
  )
}
