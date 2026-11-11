// ProductPreview: interactive mock of the dashboard (Conversations / Insights / Contacts / Help center tabs) built from sample data.
// The sample records come from utils/constants/mockData.js; their texts in the current language are `preview.*` in
// locales/en.json (a sample message without a translation shows as written in mockData).
// Styled by `components/productPreview/productPreview.css`. Rendered by `pages/home/hero/Hero.jsx` and `pages/features/Features.jsx`.
import { useState } from 'react'
import { BookOpen, ChartColumn, Inbox, Lock, Search, Users } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import Avatar from 'components/shared/Avatar/Avatar'
import { relativeTime, timeAgo } from 'helpers/formatTime'
import { ARTICLE_CATEGORIES, CONTACTS, CONVERSATIONS } from 'utils/constants/mockData'
import './productPreview.css'

// Tab buttons (id, label translation key, icon) shown at the top of the preview. Used in: this file (ProductPreview tab bar)
const TABS = [
  { id: 'conversations', label: 'inbox.title', icon: Inbox },
  { id: 'insights', label: 'admin.nav.insights', icon: ChartColumn },
  { id: 'contacts', label: 'admin.nav.contacts', icon: Users },
  { id: 'help', label: 'nav.helpCenter', icon: BookOpen },
]

/**
 * A sample message's text in the current language (`preview.messages.<conversation>.<message>`), else as written.
 * Used in: this file (ConversationsPanel)
 */
const messageText = (t, conversation, message) =>
  t(`preview.messages.${conversation.id}.${message.id}`, { defaultValue: message.text })

/**
 * Looks up a mock contact by id from `CONTACTS` (`utils/constants/mockData`).
 * Used in: this file (ConversationsPanel – active contact and each list row)
 */
const contactFor = (id) => CONTACTS.find((contact) => contact.id === id)

/**
 * "Conversations" tab: conversation list, the first conversation's thread with a private note, and a contact card.
 * Used in: this file (PANELS.conversations, rendered by ProductPreview)
 */
function ConversationsPanel() {
  const { t } = useTranslation()
  // First mock conversation is shown as the open thread.
  const active = CONVERSATIONS[0]
  const contact = contactFor(active.contactId)

  return (
    <div className="pp-conversations">
      {/* Section: conversation list (first 5) */}
      <div className="pp-list">
        <div className="pp-list-head">
          <strong>{t('inbox.title')}</strong>
          <span className="badge badge-blue">{t('status.open')}</span>
        </div>
        {CONVERSATIONS.slice(0, 5).map((conversation, index) => {
          const person = contactFor(conversation.contactId)
          return (
            <div key={conversation.id} className={index === 0 ? 'pp-list-item is-active' : 'pp-list-item'}>
              <Avatar name={person.name} size="sm" />
              <div>
                <span className="pp-meta">
                  {t(`channels.${conversation.inbox.toLowerCase()}`)} · {timeAgo(conversation.messages.at(-1).createdAt)}
                </span>
                <strong>{person.name}</strong>
                <p>{messageText(t, conversation, conversation.messages.at(-1))}</p>
              </div>
            </div>
          )
        })}
      </div>

      {/* Section: open conversation thread */}
      <div className="pp-thread">
        <div className="pp-thread-head">
          <Avatar name={contact.name} size="sm" />
          <div>
            <strong>{contact.name}</strong>
            <span>#{active.id.slice(2)} · {t(`channels.${active.inbox.toLowerCase()}`)}</span>
          </div>
          <span className="pp-resolve">{t('thread.resolve')}</span>
        </div>
        <div className="pp-messages">
          {active.messages.map((message) => (
            <div key={message.id} className={message.sender === 'contact' ? 'pp-msg' : 'pp-msg is-out'}>
              {messageText(t, active, message)}
            </div>
          ))}
          <div className="pp-draft">
            <Lock size={14} />
            <span>
              <Trans i18nKey="preview.note" components={{ b: <b /> }} />
            </span>
          </div>
        </div>
      </div>

      {/* Section: contact details card */}
      <div className="pp-contact">
        <Avatar name={contact.name} />
        <strong>{contact.name}</strong>
        <span>{contact.company}</span>
        <dl>
          <dt>{t('common.email')}</dt>
          <dd>{contact.email}</dd>
          <dt>{t('contacts.location')}</dt>
          <dd>{contact.city}</dd>
        </dl>
      </div>
    </div>
  )
}

// Sample numbers for the Insights tab (labels: `preview.stats.<id>`). Invented, for the demo only (the real Insights page
// reads your own conversations).
const INSIGHT_STATS = [
  ['week', '124'],
  ['firstReply', '2m 10s'],
  ['rating', '4.7 / 5'],
]
// [teammate, resolved count, median first reply]
const INSIGHT_TEAM = [
  ['Sneha', 32, '1m 40s'],
  ['Rohan', 27, '2m 05s'],
  ['Meera', 19, '3m 20s'],
]

/**
 * "Insights" tab: sample volume, reply-time and rating numbers, and a list of teammates with their results.
 * Used in: this file (PANELS.insights, rendered by ProductPreview)
 */
function InsightsPanel() {
  const { t } = useTranslation()
  return (
    <div className="pp-agent">
      <span className="text-sm muted">{t('preview.sampleData')}</span>
      {/* Section: headline numbers */}
      <div className="pp-agent-stats">
        {INSIGHT_STATS.map(([id, value]) => (
          <div key={id}>
            <span>{t(`preview.stats.${id}`)}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      {/* Section: per-teammate results */}
      <div className="pp-agent-faqs">
        {INSIGHT_TEAM.map(([name, resolved, reply]) => (
          <div key={name} className="pp-faq">
            <div>
              <strong>{name}</strong>
              <p>{t('preview.resolved', { count: resolved })}</p>
            </div>
            <span className="badge badge-blue">{t('preview.firstReply', { time: reply })}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * "Contacts" tab: table of the first 6 mock contacts with company, city and last-seen time (`relativeTime`).
 * Used in: this file (PANELS.contacts, rendered by ProductPreview)
 */
function ContactsPanel() {
  const { t } = useTranslation()
  return (
    <div className="pp-contacts">
      <table className="table">
        <thead>
          <tr>
            <th>{t('common.name')}</th>
            <th>{t('contacts.company')}</th>
            <th>{t('contacts.location')}</th>
            <th>{t('preview.lastSeen')}</th>
          </tr>
        </thead>
        <tbody>
          {CONTACTS.slice(0, 6).map((contact) => (
            <tr key={contact.id}>
              <td>
                <div className="cell-user">
                  <Avatar name={contact.name} size="sm" />
                  <div>
                    <strong>{contact.name}</strong>
                    <span>{contact.email}</span>
                  </div>
                </div>
              </td>
              <td>{contact.company}</td>
              <td>{contact.city}</td>
              <td>{relativeTime(contact.lastActivity)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * "Help center" tab: fake search box and a grid of `ARTICLE_CATEGORIES`.
 * Used in: this file (PANELS.help, rendered by ProductPreview)
 */
function HelpPanel() {
  const { t } = useTranslation()
  return (
    <div className="pp-help">
      {/* Section: help center hero with search box */}
      <div className="pp-help-hero">
        <strong>{t('hc.title')}</strong>
        <div className="pp-help-search">
          <Search size={16} /> {t('home.hc.sample.searchPlaceholder')}
        </div>
      </div>
      {/* Section: article category grid */}
      <div className="pp-help-grid">
        {ARTICLE_CATEGORIES.map((category) => (
          <div key={category.id}>
            <strong>{t(`home.hc.sample.categories.${category.id}`, { defaultValue: category.name })}</strong>
            <span>{t(`home.hc.sample.categoryText.${category.id}`, { defaultValue: category.description })}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// Maps a tab id to the panel component to render. Used in: this file (ProductPreview picks `PANELS[tab]`)
const PANELS = {
  conversations: ConversationsPanel,
  insights: InsightsPanel,
  contacts: ContactsPanel,
  help: HelpPanel,
}

/**
 * Product preview with tab buttons; clicking a tab swaps the panel shown in the mock window. Takes no props.
 * Used in: `pages/home/hero/Hero.jsx`, `pages/features/Features.jsx`
 */
export default function ProductPreview() {
  const { t } = useTranslation()
  // Id of the active tab (starts on Conversations).
  const [tab, setTab] = useState('conversations')
  // Panel component for the active tab.
  const Panel = PANELS[tab]

  return (
    <div className="product-preview">
      {/* Section: tab bar (click sets the active tab) */}
      <div className="pp-tabs" role="tablist">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? 'is-active' : ''}
            onClick={() => setTab(id)}
          >
            <span className="pp-tab-icon">
              <Icon size={18} />
            </span>
            {t(label)}
          </button>
        ))}
      </div>
      {/* Section: mock app window showing the active panel */}
      <div className="pp-window">
        <Panel />
      </div>
    </div>
  )
}
