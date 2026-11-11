// "Team inbox" section: clickable steps with a matching sample visual, and cards for presence, insights and campaigns.
// Styled by ./agentSection.css. Rendered by pages/home/Home.jsx and pages/features/Features.jsx (anchor #team-inbox).
import { useState } from 'react'
import { Clock, Inbox, Lock, StickyNote, Zap } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import Avatar from 'components/shared/Avatar/Avatar'
import { INBOX_CARDS, INBOX_STEPS } from 'utils/constants/constants'
import './agentSection.css'

// Sample conversations shown for the "One shared inbox" step (message: `home.inbox.sample.chats`). Invented names, for
// the demo only.
const SAMPLE_CHATS = [
  { name: 'Priya', channel: 'messenger', status: 'open', tone: 'badge-blue' },
  { name: 'Arjun', channel: 'website', status: 'pending', tone: 'badge-amber' },
  { name: 'Kavya', channel: 'website', status: 'resolved', tone: 'badge-green' },
]

// Shortcuts of the sample saved replies shown for the "quick replies" step (texts: `home.inbox.sample.replies`).
const SAMPLE_REPLIES = ['/shipping', '/refund']
// The placeholder shown literally inside the sample replies. Used in: this file (StepVisual).
const FIRST_NAME = { first: '{{contact_first_name}}' }

/**
 * Renders the sample visual for the selected INBOX_STEPS step (texts under `home.inbox.sample`): 'inbox' (conversation list), 'reply' (reply box with
 * the quick-reply picker), 'notes' (private note and tags), otherwise the auto-resolve setting.
 * Used in: this file (AgentSection, right-hand visual card)
 */
function StepVisual({ step }) {
  const { t } = useTranslation()
  if (step === 'inbox') {
    const texts = t('home.inbox.sample.chats', { returnObjects: true })
    return (
      <div className="agent-visual-list">
        {SAMPLE_CHATS.map((chat, index) => (
          <div key={chat.name} className="agent-source">
            <Avatar name={chat.name} size="sm" />
            <div>
              <strong>{chat.name}</strong>
              <span>
                {t(`channels.${chat.channel}`)} · {texts[index]}
              </span>
            </div>
            <span className={`badge ${chat.tone}`}>{t(`status.${chat.status}`)}</span>
          </div>
        ))}
      </div>
    )
  }

  if (step === 'reply') {
    const texts = t('home.inbox.sample.replies', { returnObjects: true, ...FIRST_NAME })
    return (
      <div className="agent-visual-list">
        <div className="agent-source">
          <Zap size={18} />
          <div>
            <strong>{t('home.inbox.sample.typeSlash')}</strong>
            <span>{t('home.inbox.sample.pickReply')}</span>
          </div>
        </div>
        {SAMPLE_REPLIES.map((shortcut, index) => (
          <div key={shortcut} className="agent-source">
            <span className="badge badge-violet">{shortcut}</span>
            <div>
              <span>{texts[index]}</span>
            </div>
          </div>
        ))}
      </div>
    )
  }

  if (step === 'notes') {
    return (
      <div className="agent-visual-notes">
        <div className="agent-contact">
          <Avatar name="Nisha" />
          <div>
            <strong>Nisha</strong>
            <span>{t('home.inbox.sample.earlier')}</span>
          </div>
        </div>
        {t('home.inbox.sample.notes', { returnObjects: true }).map((note) => (
          <div key={note} className="agent-note">
            <StickyNote size={16} />
            <span>{note}</span>
            <em>
              <Lock size={11} /> {t('contactPanel.notes')}
            </em>
          </div>
        ))}
        <div className="agent-note">
          <Inbox size={16} />
          <span>
            <span className="badge badge-blue tag-dot">#vip</span> <span className="badge badge-amber">{t('priority.urgent')}</span>
          </span>
          <em>{t('home.inbox.sample.tagUrgency')}</em>
        </div>
      </div>
    )
  }

  return (
    <div className="agent-visual-suggest">
      <span className="badge badge-violet">
        <Clock size={12} /> {t('thread.autoResolve')}
      </span>
      <strong>{t('home.inbox.sample.resolveTitle')}</strong>
      <p>{t('home.inbox.sample.resolveMessage')}</p>
      <span className="text-sm muted">{t('home.inbox.sample.resolveHint')}</span>
    </div>
  )
}

/**
 * Team inbox section: step tabs (INBOX_STEPS) that switch the StepVisual, plus INBOX_CARDS.
 * Used in: pages/home/Home.jsx, pages/features/Features.jsx
 */
export default function AgentSection() {
  const { t } = useTranslation()
  // id of the selected step tab; controls which StepVisual is shown
  const [step, setStep] = useState(INBOX_STEPS[0])

  return (
    <section className="section" id="team-inbox">
      <div className="container">
        {/* Section: heading */}
        <div className="section-heading">
          <span className="eyebrow">
            <Inbox size={14} /> {t('footer.teamInbox')}
          </span>
          <h2 className="display-2">{t('home.inbox.title')}</h2>
          <p className="lead">{t('home.inbox.lead')}</p>
        </div>

        {/* Section: step tabs on the left, visual for the selected step on the right */}
        <div className="agent-steps">
          <div className="agent-step-list" role="tablist">
            {INBOX_STEPS.map((item, index) => (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={step === item}
                className={step === item ? 'agent-step is-active' : 'agent-step'}
                onClick={() => setStep(item)}
              >
                <span className="agent-step-num">{String(index + 1).padStart(2, '0')}</span>
                <span>
                  <strong>{t(`home.inbox.steps.${item}.title`)}</strong>
                  <span>{t(`home.inbox.steps.${item}.text`)}</span>
                </span>
              </button>
            ))}
          </div>
          <div className="agent-visual card">
            <StepVisual key={step} step={step} />
          </div>
        </div>

        {/* Section: feature cards */}
        <div className="feature-cards">
          {INBOX_CARDS.map((card) => (
            <article key={card} className="feature-card card">
              <span className="feature-card-tag">{t(`home.inbox.cards.${card}.tag`)}</span>
              <h3>{t(`home.inbox.cards.${card}.title`)}</h3>
              <p>{t(`home.inbox.cards.${card}.text`)}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
