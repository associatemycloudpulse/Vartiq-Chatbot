// Omnichannel section: accordion of channels (website widget, Messenger, and the ones on the roadmap) with a matching
// preview, plus workflow cards.
// Styled by ./omnichannel.css. Rendered by pages/home/Home.jsx and pages/features/Features.jsx.
import { useState } from 'react'
import { ChevronDown, Mail, MessageCircle, MessagesSquare } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { CHANNELS, WORKFLOW_CARDS } from 'utils/constants/constants'
import './omnichannel.css'

/**
 * Renders the sample preview for the open channel: 'widget' (website chat widget), 'messenger' (a Messenger message and
 * the team's reply); the channels still on the roadmap show a short note instead.
 * Used in: this file (Omnichannel, omni-visual panel)
 */
function ChannelVisual({ channel }) {
  const { t } = useTranslation()
  if (channel === 'widget') {
    return (
      <div className="channelWidget">
        <div className="channelWidgetHead">
          <strong>{t('widget.title')}</strong>
          <span>{t('home.omni.sample.askAnything')}</span>
        </div>
        <div className="channelWidgetBody">
          <div className="channelWidgetInput">{t('home.omni.sample.widgetInput')}</div>
        </div>
      </div>
    )
  }

  if (channel === 'messenger') {
    return (
      <div className="channelStack">
        <div className="channelCard">
          <span className="badge badgeBlue">Messenger</span>
          <p>{t('home.omni.sample.question')}</p>
        </div>
        <div className="channelCard isReply">
          <p>{t('home.omni.sample.answer')}</p>
          <span className="textXs muted">{t('home.omni.sample.replied')}</span>
        </div>
      </div>
    )
  }

  return (
    <div className="channelStack">
      <div className="channelCard">
        <span className="badge badgeAmber">{t('common.comingSoon')}</span>
        <p>{t('home.omni.sample.roadmap')}</p>
      </div>
    </div>
  )
}

// Icon for each channel row, keyed by CHANNELS[].id
const ICONS = { widget: MessageCircle, messenger: MessagesSquare, social: MessagesSquare, email: Mail }

/**
 * Omnichannel section: clicking a channel row opens its description and switches the ChannelVisual preview.
 * Used in: pages/home/Home.jsx, pages/features/Features.jsx
 */
export default function Omnichannel() {
  const { t } = useTranslation()
  // id of the open channel row (null = all closed); also drives which ChannelVisual is shown
  const [active, setActive] = useState(CHANNELS[0].id)

  return (
    <section className="section sectionMuted" id="omnichannel">
      <div className="container">
        {/* Section: heading */}
        <div className="sectionHeading">
          <span className="eyebrow">
            <MessagesSquare size={14} /> {t('home.omni.eyebrow')}
          </span>
          <h2 className="display2">{t('home.omni.title')}</h2>
          <p className="lead">{t('home.omni.lead')}</p>
        </div>

        {/* Section: channel accordion on the left, preview on the right */}
        <div className="omni">
          <div className="omniList">
            {CHANNELS.map((channel, index) => {
              const open = channel.id === active
              const Icon = ICONS[channel.id]
              return (
                <div key={channel.id} className={open ? 'omniItem isOpen' : 'omniItem'}>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setActive(open ? null : channel.id)}
                  >
                    <span className="omniNum">{String(index + 1).padStart(2, '0')}</span>
                    <Icon size={18} />
                    <strong>{t(`home.omni.channels.${channel.id}.title`)}</strong>
                    {channel.soon && <span className="badge badgeAmber">{t('common.comingSoon')}</span>}
                    <ChevronDown size={18} className="omniChevron" />
                  </button>
                  {open && <p>{t(`home.omni.channels.${channel.id}.text`)}</p>}
                </div>
              )
            })}
          </div>
          <div className="omniVisual">
            {active ? <ChannelVisual key={active} channel={active} /> : null}
          </div>
        </div>

        {/* Section: workflow feature cards */}
        <div className="featureCards">
          {WORKFLOW_CARDS.map((card) => (
            <article key={card.id} className="featureCard card">
              <span className="featureCardTag">
                {t(`home.omni.cards.${card.id}.tag`)}
                {card.soon && <span className="badge badgeAmber">{t('common.comingSoon')}</span>}
              </span>
              <h3>{t(`home.omni.cards.${card.id}.title`)}</h3>
              <p>{t(`home.omni.cards.${card.id}.text`)}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
