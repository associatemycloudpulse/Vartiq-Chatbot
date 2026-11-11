// Create / edit agent modal: name, email, phone and the agent's own limit of open conversations, checked with the same rules as the
// server (chatbot-server validations/schemas.js createAgent / updateAgent) before anything is sent.
// An admin never sets an agent's password: a new agent is always an invitation (an emailed link where the agent verifies their
// email and mobile number and chooses their own password). There are no password fields in this form.
// Uses shared form styles from assets/css/style.css inside components/shared/Modal/Modal, plus .team-* from ./team.css.
// Rendered by pages/admin/team/Team.jsx ("Add agent", the row Edit button and the details modal's Edit button).
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import PhoneInput from 'components/shared/Form/PhoneInput'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import Modal from 'components/shared/Modal/Modal'
import { useAsyncAction } from 'helpers/asyncAction'
import { useIdempotencyKey } from 'helpers/idempotencyKey'
import { phoneParts } from 'helpers/phone'
import { createAgent, sendAgentSetupCode, updateAgent } from 'store/thunks/teamThunk'
import { errorToast, successToast } from 'utils/toastMessage'
import { fieldOfServerError, formFromAgent, LIMITS, validate } from './agentFormRules'

// Only Indian mobile numbers are accepted for now (the server checks it too: PHONE_COUNTRY).
const PHONE_COUNTRY = 'IN'

/**
 * Modal form that invites an agent (no `agent`) or edits one (`agent`). `onSaved(agent)` receives the agent the
 * server returned; `onClose` closes without saving (ignored while a save is in flight).
 * Used in: pages/admin/team/Team.jsx.
 */
export default function AgentFormModal({ agent, onClose, onSaved }) {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Idempotency key for the submit below (helpers/idempotencyKey.js): a retried submit is not saved twice.
  const { withKey, renew } = useIdempotencyKey()
  const editing = Boolean(agent)
  // Field values.
  const [form, setForm] = useState(() => formFromAgent(agent))
  // Country picked in the phone field, so a changed number is checked against that country's rules.
  const [phoneCountry, setPhoneCountry] = useState(null)
  // Per-field validation messages, and the last error the server sent back (shown above the buttons).
  const [errors, setErrors] = useState({})
  const [serverError, setServerError] = useState('')
  // A pending agent has not accepted the invitation yet: the button sends a new invitation link instead of a password code.
  const pendingAgent = agent?.status === 'pending_verification'
  // Emails this agent a fresh setup code or invitation (edit mode): for an agent whose first email expired or never arrived.
  const [sendCode, sendingCode] = useAsyncAction(async () => {
    const result = await dispatch(sendAgentSetupCode(agent.id)).unwrap()
    successToast(t(pendingAgent ? 'team.form.inviteResent' : 'team.form.codeSentTo', { email: result.email }))
  })
  // Invites or updates the agent with `body`, one save at a time; `saving` (true while it runs) disables the fields and
  // buttons, so a second click or Enter cannot send the request twice. A refusal shows under its field (taken email / phone)
  // or above the buttons, and as a toast.
  const [save, saving] = useAsyncAction(
    async (body) => {
      const saved = await dispatch(editing ? updateAgent({ id: agent.id, ...body }) : createAgent(withKey(body))).unwrap()
      renew()
      if (editing) successToast(t('team.form.updated', { name: saved.name }))
      else successToast(t('team.form.addedInvite', { name: saved.name, email: saved.email }))
      onSaved(saved)
    },
    {
      onError: (message) => {
        const field = fieldOfServerError(message)
        if (field) setErrors((current) => ({ ...current, [field]: String(message) }))
        else setServerError(message)
        return errorToast(message)
      },
    },
  )

  /**
   * Returns an onChange handler for one field: stores the value and clears that field's error and the server error.
   * Used in: this file (every input).
   */
  const update = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
    setServerError('')
  }

  /**
   * Validates, then invites (POST team/agents) or updates (PATCH team/agents/:id) the agent and reports the result.
   * Used in: this file (form onSubmit).
   */
  const onSubmit = (event) => {
    event.preventDefault()
    if (saving) return
    const nextErrors = validate(form, {
      country: phoneCountry,
      onlyCountry: PHONE_COUNTRY,
      changed: form.phone.trim() !== (agent?.phone ?? ''),
      // The mobile number is optional: nothing needs it verified (the agent verifies the email and chooses a password).
      required: false,
    })
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return
    setServerError('')
    save({
      name: form.name.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
      // An invitation sends the mobile number as country code + number, the way the server stores it.
      ...(!editing && phoneParts(form.phone)),
      // null removes the agent's own limit (the workspace limit applies again).
      maxActiveConversations: form.maxActive.trim() === '' ? null : Number(form.maxActive),
    })
  }

  return (
    <Modal title={editing ? t('team.editName', { name: agent.name }) : t('team.add')} onClose={saving ? () => {} : onClose}>
      <form className="form" onSubmit={onSubmit} noValidate>
        <fieldset className="team-fieldset form" disabled={saving}>
          {/* Section: name + email */}
          <div className="form-row">
            <label className="form-field">
              <span className="form-label">{t('common.fullName')}</span>
              <input
                className={errors.name ? 'input has-error' : 'input'}
                value={form.name}
                onChange={update('name')}
                placeholder={t('team.form.namePlaceholder')}
                maxLength={LIMITS.nameMax}
                autoComplete="off"
                aria-invalid={Boolean(errors.name)}
                autoFocus
              />
              {errors.name && <span className="field-error">{t(errors.name)}</span>}
            </label>
            <label className="form-field">
              <span className="form-label">{t('common.email')}</span>
              <input
                type="email"
                className={errors.email ? 'input has-error' : 'input'}
                value={form.email}
                onChange={update('email')}
                placeholder="agent@company.com"
                maxLength={LIMITS.emailMax}
                autoComplete="off"
                aria-invalid={Boolean(errors.email)}
              />
              {errors.email && <span className="field-error">{t(errors.email)}</span>}
            </label>
          </div>

          {/* Section: phone (country code + number) */}
          <div className="form-field">
            <label className="form-label" htmlFor="agent-phone">
              {t('contacts.phone')}{' '}
              <span className="muted">({t('common.optional')})</span>
            </label>
            <PhoneInput
              id="agent-phone"
              onlyCountry={PHONE_COUNTRY}
              value={form.phone}
              hasError={Boolean(errors.phone)}
              onChange={(phone, country) => {
                setForm((current) => ({ ...current, phone }))
                setPhoneCountry(country)
                setErrors((current) => ({ ...current, phone: undefined }))
                setServerError('')
              }}
            />
            {errors.phone && <span className="field-error">{t(errors.phone)}</span>}
          </div>

          {/* Section: this agent's own limit of open conversations */}
          <label className="form-field">
            <span className="form-label">
              {t('team.form.maxActive')} <span className="muted">({t('common.optional')})</span>
            </span>
            <input
              className={errors.maxActive ? 'input has-error' : 'input'}
              inputMode="numeric"
              value={form.maxActive}
              onChange={update('maxActive')}
              placeholder={t('team.form.maxActivePlaceholder')}
              maxLength={3}
              aria-invalid={Boolean(errors.maxActive)}
            />
            <span className="muted text-sm">{t('team.form.maxActiveHint')}</span>
            {errors.maxActive && <span className="field-error">{t(errors.maxActive)}</span>}
          </label>

          {/* Section: how the agent gets their password. No password field: the agent chooses it themselves. */}
          <div className="form-field">
            <span className="text-sm muted">{t(editing ? (pendingAgent ? 'team.form.hintResend' : 'team.form.hintReset') : 'team.form.hintInvite')}</span>
            {editing && (
              <button type="button" className="btn btn-outline btn-sm team-send-code" onClick={() => sendCode()} disabled={sendingCode}>
                {sendingCode && <ButtonSpinner />}
                <span>{t(pendingAgent ? 'team.form.resendInvite' : 'team.form.sendCode')}</span>
              </button>
            )}
          </div>
        </fieldset>

        {serverError && (
          <p className="field-error team-form-error" role="alert">
            {t(serverError)}
          </p>
        )}

        <div className="btn-row is-end">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving && <ButtonSpinner />}
            <span>{editing ? t('common.saveChanges') : saving ? t('team.form.sending') : t('team.form.createInvite')}</span>
          </button>
        </div>
      </form>
    </Modal>
  )
}
