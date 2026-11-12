// ShowcasePanel: the dark right-hand panel of the auth pages – a sample chat that plays one message at a time and three
// points that change with the portal (staff or customer). It shows no customer quote: no real customer has agreed to be quoted here.
// Styled by `layouts/authLayout.css` (.auth-aside and the .auth-preview / .auth-points rules).
import { CircleCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import Avatar from 'components/shared/Avatar/Avatar'
import { ROLE_COPY } from 'utils/constants/authContent'

/**
 * Decorative panel (hidden from screen readers). Prop: `role` ('staff' | 'customer') picks the three points.
 * The chat lines and the green "Resolved" line fade in one after another (CSS animation, `--step` sets the order);
 * with "reduce motion" turned on everything is simply shown.
 * Used in: layouts/AuthLayout.jsx.
 */
export default function ShowcasePanel({ role }) {
  const { t } = useTranslation()

  return (
    <aside className="auth-aside" aria-hidden="true">
      <div className="auth-aside-inner">
        {/* Section: sample chat that ends with the green "Resolved" line */}
        <div className="auth-preview card">
          <div className="auth-preview-row is-contact showcase-step" style={{ '--step': 0 }}>
            <Avatar name="Priya" size="sm" />
            <p>{t('auth.showcase.question')}</p>
          </div>
          <div className="auth-preview-row is-team showcase-step" style={{ '--step': 1 }}>
            <p>{t('auth.showcase.answer')}</p>
            <Avatar name="Ravi" size="sm" />
          </div>
          <div className="auth-preview-status showcase-step" style={{ '--step': 2 }}>
            <CircleCheck size={16} /> {t('auth.showcase.resolved')}
          </div>
        </div>

        {/* Section: points for the open role. Every role's list sits in one grid cell (only the open one is visible) so
            the panel height does not change with the role; re-keyed so the points fade in again when the role changes. */}
        <div className="auth-points-stack" key={role}>
          {Object.entries(ROLE_COPY).map(([key, { bullets }]) => (
            <ul key={key} className={`auth-points${key === role ? ' is-active' : ''}`}>
              {bullets.map(({ icon: Icon, text }) => (
                <li key={text}>
                  <Icon size={18} /> {t(text)}
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>
    </aside>
  )
}
