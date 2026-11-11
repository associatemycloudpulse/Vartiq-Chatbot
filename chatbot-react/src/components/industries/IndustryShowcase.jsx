// IndustryShowcase: tabbed "by industry" section – tabs on top, then copy + a sample chat for the selected industry.
// Styled by `components/industries/industryShowcase.css`. Rendered by `pages/home/Home.jsx` and `pages/solutions/Solutions.jsx`.
import { ArrowRight, Check, CircleCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import Avatar from 'components/shared/Avatar/Avatar'
import { urls } from 'routes/url'
import { INDUSTRIES } from 'utils/constants/constants'
import './industryShowcase.css'

/**
 * Industry tabs + detail card. The shape comes from `INDUSTRIES` in `utils/constants/constants`, the texts from
 * `industries.<id>` in locales/en.json.
 * Props: `activeId` – id of the selected industry (falls back to the first one); `onChange(id)` – called when a tab is clicked.
 * Used in: `pages/home/Home.jsx` (onChange=setIndustry), `pages/solutions/Solutions.jsx` (onChange=selectIndustry)
 */
export default function IndustryShowcase({ activeId, onChange }) {
  const { t } = useTranslation()
  // Currently selected industry object (first industry if `activeId` doesn't match).
  const industry = INDUSTRIES.find((item) => item.id === activeId) ?? INDUSTRIES[0]
  // Customer name shown in the sample chat header, and the texts of the selected industry.
  const contactName = industry.contact
  const copy = t(`industries.${industry.id}`, { returnObjects: true })

  return (
    <div className="industry">
      {/* Section: industry tabs (click calls `onChange`) */}
      <div className="industry-tabs" role="tablist">
        {INDUSTRIES.map((item, index) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={item.id === industry.id}
            className={item.id === industry.id ? 'is-active' : ''}
            onClick={() => onChange(item.id)}
          >
            <span>{String(index + 1).padStart(2, '0')}</span>
            {t(`industries.${item.id}.label`)}
          </button>
        ))}
      </div>

      <div className="industry-body card">
        {/* Section: industry description, bullet points and action links */}
        <div className="industry-copy">
          <span className="text-sm muted">
            {String(INDUSTRIES.indexOf(industry) + 1).padStart(2, '0')} / {copy.label}
          </span>
          <h3 className="display-3">{copy.title}</h3>
          <p className="muted">{copy.text}</p>
          <ul className="check-list">
            {copy.points.map((point) => (
              <li key={point}>
                <Check /> {point}
              </li>
            ))}
          </ul>
          <div className="industry-actions">
            <Link to={urls.contactUs} className="btn btn-primary">
              {t('home.hero.bookDemo')}
            </Link>
            <Link to={`${urls.solutions}?industry=${industry.id}`} className="btn btn-ghost">
              {t('industries.explore', { name: copy.label.toLocaleLowerCase() })} <ArrowRight size={16} />
            </Link>
          </div>
        </div>

        {/* Section: sample chat between a customer and the support team */}
        <div className="industry-chat">
          <div className="industry-chat-head">
            <Avatar name={contactName} size="sm" />
            <div>
              <strong>{contactName}</strong>
              <span>{t('industries.via', { channel: t(`channels.${industry.channel}`) })}</span>
            </div>
          </div>
          <div className="industry-chat-thread" key={industry.id}>
            {industry.chat.map((from, index) => (
              <div key={index} className={from === 'agent' ? 'industry-msg is-bot' : 'industry-msg'}>
                {from === 'agent' && <span className="industry-msg-author">{t('widget.supportTeam')}</span>}
                {copy.chat[index]}
              </div>
            ))}
          </div>
          <div className="industry-chat-status">
            <CircleCheck size={16} /> {t('industries.resolved')}
          </div>
        </div>
      </div>
    </div>
  )
}
