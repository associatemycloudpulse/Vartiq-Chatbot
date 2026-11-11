// Contact us / Request a demo page: perks list on the left, demo request form on the right.
// Styled by ./contactUs.css. Rendered by routes/index.jsx at urls.contactUs ('/contact-us') inside PublicLayout.
import { useEffect, useState } from 'react'
import { CalendarCheck, CircleCheck, Clock, Mail, MessageCircle, Users } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import { validateDemoRequest } from 'helpers/formValidation'
import { useIdempotencyKey } from 'helpers/idempotencyKey'
import { resetDemoRequest } from 'store/slices/homeSlice'
import { submitDemoRequest } from 'store/thunks/homeThunk'
import { CONTACT_EMAIL, TEAM_SIZES } from 'utils/constants/constants'
import { errorToast, successToast } from 'utils/toastMessage'
import './contactUs.css'

// Initial (blank) values for the demo request form
const EMPTY_FORM = { name: '', email: '', company: '', teamSize: TEAM_SIZES[1], message: '' }

// Benefit items shown in the left column list (contact-perks); title and text are `contact.perks.<id>` in locales/en.json
const PERKS = [
  { id: 'walkthrough', icon: CalendarCheck },
  { id: 'expert', icon: Users },
  { id: 'live', icon: Clock },
]

/**
 * Contact us page: shows the demo request form and a success panel after it is submitted.
 * Used in: routes/index.jsx (lazy-loaded route for urls.contactUs)
 */
export default function ContactUs() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Idempotency key for the submit below (helpers/idempotencyKey.js): a retried submit is not saved twice.
  const { withKey, renew } = useIdempotencyKey()
  // 'idle' | 'loading' | 'succeeded' | 'failed' status of the demo request (store/slices/homeSlice.js)
  const demoStatus = useSelector((store) => store.home.demoStatus)
  const [form, setForm] = useState(EMPTY_FORM)
  // Translation key of the problem under each field, set when a submit is blocked.
  const [errors, setErrors] = useState({})

  // On page load, reset demoStatus to 'idle' (resetDemoRequest in HomeSlice) so the form shows, not an old success panel
  useEffect(() => {
    dispatch(resetDemoRequest())
  }, [dispatch])

  /**
   * Returns an onChange handler that updates one form field.
   * Used in: this file (name, email, company, team size and message fields)
   */
  const update = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
  }

  /**
   * Dispatches the submitDemoRequest thunk (store/thunks/homeThunk.js), which POSTs to pathObj.DEMO_REQUEST
   * ('marketing/demo-request'). The fields are checked first (a blocked submit sends nothing); on success a toast is shown and the form is cleared;
   * on failure (including a rejected field) the server's message is shown in an error toast.
   * Used in: this file (Request a demo form onSubmit)
   */
  const onSubmit = async (event) => {
    event.preventDefault()
    if (demoStatus === 'loading') return
    const nextErrors = validateDemoRequest(form)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return
    try {
      await dispatch(submitDemoRequest(withKey(form))).unwrap()
      renew()
      successToast(t('contact.thanks'))
      setForm(EMPTY_FORM)
    } catch (message) {
      errorToast(message)
    }
  }

  return (
    <section className="section pixel-bg contact-page">
      <div className="container contact-grid">
        {/* Section: intro copy, perks list and sales email */}
        <div className="contact-copy">
          <span className="eyebrow">
            <MessageCircle size={14} /> {t('nav.requestDemo')}
          </span>
          <h1 className="display-1">{t('contact.title')}</h1>
          <p className="lead">{t('contact.lead')}</p>
          <ul className="contact-perks">
            {PERKS.map(({ id, icon: Icon }) => (
              <li key={id}>
                <span>
                  <Icon size={18} />
                </span>
                <div>
                  <strong>{t(`contact.perks.${id}.title`)}</strong>
                  <p>{t(`contact.perks.${id}.text`)}</p>
                </div>
              </li>
            ))}
          </ul>
          <p className="contact-email">
            <Mail size={16} /> {t('contact.preferEmail')} <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          </p>
        </div>

        {/* Section: success panel after submit, otherwise the demo request form */}
        <div className="card contact-card">
          {demoStatus === 'succeeded' ? (
            <div className="contact-success">
              <CircleCheck size={44} />
              <h2 className="display-3">{t('contact.received')}</h2>
              <p className="muted">{t('contact.receivedText')}</p>
              <button type="button" className="btn btn-outline" onClick={() => dispatch(resetDemoRequest())}>
                {t('contact.another')}
              </button>
            </div>
          ) : (
            <form className="form" onSubmit={onSubmit} noValidate>
              <div className="form-row">
                <label className="form-field">
                  <span className="form-label">{t('common.fullName')}</span>
                  <input
                    className={errors.name ? 'input has-error' : 'input'}
                    value={form.name}
                    onChange={update('name')}
                    placeholder={t('contacts.namePlaceholder')}
                    aria-invalid={Boolean(errors.name)}
                  />
                  {errors.name && <span className="field-error">{t(errors.name)}</span>}
                </label>
                <label className="form-field">
                  <span className="form-label">{t('contact.workEmail')}</span>
                  <input
                    type="email"
                    className={errors.email ? 'input has-error' : 'input'}
                    value={form.email}
                    onChange={update('email')}
                    placeholder="example@gmail.com"
                    aria-invalid={Boolean(errors.email)}
                  />
                  {errors.email && <span className="field-error">{t(errors.email)}</span>}
                </label>
              </div>
              <div className="form-row">
                <label className="form-field">
                  <span className="form-label">{t('contacts.company')}</span>
                  <input
                    className={errors.company ? 'input has-error' : 'input'}
                    value={form.company}
                    onChange={update('company')}
                    placeholder={t('contacts.companyPlaceholder')}
                    aria-invalid={Boolean(errors.company)}
                  />
                  {errors.company && <span className="field-error">{t(errors.company)}</span>}
                </label>
                <label className="form-field">
                  <span className="form-label">{t('contact.teamSize')}</span>
                  <select className="select" value={form.teamSize} onChange={update('teamSize')}>
                    {TEAM_SIZES.map((size) => (
                      <option key={size} value={size}>
                        {t('demo.people', { size })}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="form-field">
                <span className="form-label">{t('contact.whatToSee')}</span>
                <textarea
                  className={errors.message ? 'textarea has-error' : 'textarea'}
                  value={form.message}
                  onChange={update('message')}
                  placeholder={t('contact.messagePlaceholder')}
                  aria-invalid={Boolean(errors.message)}
                />
                {errors.message && <span className="field-error">{t(errors.message)}</span>}
              </label>
              <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={demoStatus === 'loading'}>
                {demoStatus === 'loading' && <ButtonSpinner />}
                <span>{t('nav.requestDemo')}</span>
              </button>
              <p className="text-xs muted">{t('contact.noSpam')}</p>
            </form>
          )}
        </div>
      </div>
    </section>
  )
}
