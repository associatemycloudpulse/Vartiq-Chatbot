// Home hero: headline and CTAs with an animated sample chat, and a product tour. It shows no numbers, ratings or status cards:
// only things that are true of the product are on the page.
// Styled by ./hero.css. Rendered by pages/home/Home.jsx (route urls.home '/').
import { useEffect, useState } from 'react'
import { ArrowRight, ArrowUp, Check, Play } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import ProductPreview from 'components/productPreview/ProductPreview'
import { urls } from 'routes/url'
import './hero.css'
import { cap } from 'helpers/classNames'


// Channels the hero chat sample cycles through (order matters for useChannelCycle; label: `home.hero.channels.<id>`)
const CHANNELS = ['website', 'messenger']

// Sample conversation shown in the hero chat for each channel id (the replies are written by a teammate): who sends
// each line; the lines themselves are `home.hero.scripts.<channel>` in locales/en.json.
// Company names are invented examples, not real brands
const SCRIPTS = {
  website: { company: 'Zentrova Store', from: ['customer', 'bot', 'customer'] },
  messenger: { company: 'Mirelle Atelier', from: ['customer', 'bot', 'customer'] },
}

// How long each channel's conversation stays on screen before switching (ms)
const CYCLE_MS = 6500

/**
 * Custom hook: returns the current channel id and moves to the next channel every CYCLE_MS.
 * Does not cycle when the user prefers reduced motion, and pauses while the tab is hidden.
 * Used in: this file (HeroStage)
 */
function useChannelCycle() {
  const [index, setIndex] = useState(0)

  // Start the channel timer on mount and clear it on unmount
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') setIndex((current) => (current + 1) % CHANNELS.length)
    }, CYCLE_MS)
    return () => clearInterval(timer)
  }, [])

  return CHANNELS[index]
}

/**
 * Decorative animated sample next to the headline: channel chips and a chat that replays SCRIPTS for the current channel.
 * Used in: this file (Hero, right side of the hero section)
 */
function HeroStage() {
  const { t } = useTranslation()
  const channel = useChannelCycle()
  const script = SCRIPTS[channel]
  const lines = t(`home.hero.scripts.${channel}`, { returnObjects: true })

  return (
    <div className="heroStage" aria-hidden="true">
      {/* Section: soft glow behind the chat card */}
      <div className="heroGlow" />

      {/* Section: channel chips (active one highlighted) */}
      {CHANNELS.map((id) => (
        <span key={id} className={`heroChip is${cap(id)}${id === channel ? ' isActive' : ''}`}>
          <i /> {t(`home.hero.channels.${id}`)}
        </span>
      ))}

      {/* Section: chat window; the key on the body restarts the message animation when the channel changes */}
      <div className="heroChat">
        <div className="heroChatHead">
          <span className="heroChatAvatar">{script.company[0]}</span>
          <div>
            <strong>{script.company}</strong>
            <span>{t('widget.supportTeam')}</span>
          </div>
          <span className="heroLive">
            <i /> {t('reports.live')}
          </span>
        </div>

        <div className="heroChatBody" key={channel}>
          {script.from.map((from, index) => (
            <p key={index} className={`heroMsg is${cap(from)}`} style={{ '--i': index }}>
              {lines[index]}
            </p>
          ))}
          <span className="heroTyping" style={{ '--i': script.from.length }}>
            <i />
            <i />
            <i />
          </span>
        </div>

        <div className="heroChatInput">
          <span>{t('home.hero.typeReply')}</span>
          <span className="heroChatSend">
            <ArrowUp size={16} />
          </span>
        </div>
      </div>
    </div>
  )
}

/**
 * Hero block at the top of the home page, followed by the ProductPreview tour.
 * Used in: pages/home/Home.jsx
 */
export default function Hero() {
  const { t } = useTranslation()
  return (
    <>
      {/* Section: headline, CTA buttons and the animated HeroStage */}
      <section className="hero">
        <div className="heroGridFloor" aria-hidden="true" />
        <div className="container heroInner">
          <div className="heroCopy">
            <Link to={`${urls.features}#team-inbox`} className="heroAnnounce">
              <span className="heroAnnounceTag">{t('reports.new')}</span>
              {t('home.hero.announce')}
              <ArrowRight size={16} />
            </Link>

            <h1 className="heroTitle">
              <Trans i18nKey="home.hero.title" components={{ em: <span className="textGradient" /> }} />
            </h1>
            <p className="heroLead">{t('home.hero.lead')}</p>

            <div className="btnRow">
              <Link to={urls.contactUs} className="btn btnPrimary btnLg">
                {t('home.hero.startTrial')} <ArrowRight size={18} />
              </Link>
              <Link to={urls.contactUs} className="btn btnGlass btnLg heroDemoBtn">
                <span className="heroPlay">
                  <Play size={12} fill="currentColor" />
                </span>
                {t('home.hero.bookDemo')}
              </Link>
            </div>

            {/* Section: small reassurance line under the buttons */}
            <p className="heroTrustNote">
              <Check size={14} /> {t('home.hero.noCard')}
            </p>

          </div>

          <HeroStage />
        </div>
      </section>

      {/* Section: product tour using ProductPreview (components/productPreview), inside a browser-style frame */}
      <section className="sectionTight heroProduct">
        <div className="container">
          <div className="sectionHeading">
            <span className="eyebrow">{t('home.hero.tour')}</span>
            <h2 className="display2">{t('home.hero.tourTitle')}</h2>
            <p className="lead">{t('home.hero.tourLead')}</p>
          </div>
          <div className="heroBrowser">
            <div className="heroBrowserBar" aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
            <ProductPreview />
          </div>
        </div>
      </section>
    </>
  )
}