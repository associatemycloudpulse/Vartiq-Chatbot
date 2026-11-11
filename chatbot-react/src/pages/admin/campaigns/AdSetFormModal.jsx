// Create/edit ad set modal: name, a live count of the contacts it reaches, email subject and body, and an optional
// schedule time. Rendered by pages/admin/campaigns/CampaignDetail.jsx.
// Uses shared form/button styles.
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import Modal from 'components/shared/Modal/Modal'
import { useAsyncAction, useLatestRequest } from 'helpers/asyncAction'
import { useIdempotencyKey } from 'helpers/idempotencyKey'
import { countAudience, saveAdSet } from 'store/thunks/campaignThunk'
import { successToast } from 'utils/toastMessage'
import { fromDateTimeInput, toDateTimeInput } from './campaignFormat'

// Personalisation placeholders shown literally inside translated texts ({{name}} -> "{{contact_name}}"). Used in: this file.
const PLACEHOLDERS = { name: '{{contact_name}}', first: '{{contact_first_name}}' }

/**
 * Modal form that creates an ad set in `campaignId`, or updates the draft `adSet`. `onSaved` runs after a save;
 * `onClose` closes the modal.
 * Used in: pages/admin/campaigns/CampaignDetail.jsx.
 */
export default function AdSetFormModal({ campaignId, adSet, onSaved, onClose }) {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Idempotency key for the submit below (helpers/idempotencyKey.js): a retried submit is not saved twice.
  const { withKey, renew } = useIdempotencyKey()
  const editing = Boolean(adSet)
  // Runs the save, one at a time (`saving` drives the button spinner).
  const [runSave, saving] = useAsyncAction((work) => work())
  // The audience: every contact with an email address, narrowed to the contacts carrying any of the comma-separated tags
  // (a campaign's bulk upload tags its contacts with the campaign name). The company the ad set was saved with is kept as it is.
  const [form, setForm] = useState({
    name: adSet?.name ?? '',
    labels: (adSet?.audience.labels ?? []).join(', '),
    company: adSet?.audience.company ?? '',
    subject: adSet?.subject ?? '',
    body: adSet?.body ?? '',
    scheduledAt: toDateTimeInput(adSet?.scheduledAt),
  })
  const [errors, setErrors] = useState({})
  // How many contacts the audience reaches (null while counting).
  const [reach, setReach] = useState(null)
  // The tags field as a list: split on commas / semicolons, trimmed, blanks dropped. Re-made only when the text changes.
  const labels = useMemo(() => form.labels.split(/[,;]/).map((label) => label.trim()).filter(Boolean), [form.labels])

  // One audience count at a time: a newer count, or closing the dialog, cancels the one still on its way.
  const count = useLatestRequest()

  // Re-count the audience shortly after the tags or company change.
  useEffect(() => {
    let active = true
    setReach(null)
    const timer = setTimeout(async () => {
      try {
        const { count: reached } = await count(countAudience({ labels, company: form.company.trim() })).unwrap()
        if (active) setReach(reached)
      } catch {
        // The count is only a hint; saving still reports real errors.
      }
    }, 300)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [count, labels, form.company])

  /**
   * Returns an onChange handler that stores one field and clears its error. Used in: this file (text inputs).
   */
  const update = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
  }

  /**
   * Validates the form, then saves via saveAdSet (POST ad-sets/save).
   * Used in: this file (form onSubmit).
   */
  const onSubmit = (event) => {
    event.preventDefault()
    const nextErrors = {}
    if (!form.name.trim()) nextErrors.name = 'campaigns.adSet.nameRequired'
    if (!form.subject.trim()) nextErrors.subject = 'campaigns.adSet.subjectRequired'
    if (!form.body.trim()) nextErrors.body = 'campaigns.adSet.bodyRequired'
    if (form.scheduledAt && fromDateTimeInput(form.scheduledAt) <= Date.now()) nextErrors.scheduledAt = 'campaigns.adSet.futureTime'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return

    runSave(async () => {
      await dispatch(
        saveAdSet(withKey({
          ...(editing ? { id: adSet.id } : { campaignId }),
          name: form.name.trim(),
          audience: { labels, company: form.company.trim() },
          subject: form.subject.trim(),
          body: form.body.trim(),
          scheduledAt: fromDateTimeInput(form.scheduledAt),
        })),
      ).unwrap()
      renew()
      successToast(editing ? t('campaigns.adSet.updated') : t('campaigns.adSet.created'))
      onSaved()
      onClose()
    })
  }

  return (
    <Modal title={editing ? t('campaigns.adSet.editTitle') : t('campaigns.adSet.new')} onClose={onClose}>
      <form className="form adset-form" onSubmit={onSubmit} noValidate>
        <label className="form-field">
          <span className="form-label">{t('campaigns.adSet.name')}</span>
          <input
            className={errors.name ? 'input has-error' : 'input'}
            value={form.name}
            onChange={update('name')}
            placeholder={t('campaigns.adSet.namePlaceholder')}
            maxLength={120}
            autoFocus
          />
          {errors.name && <span className="field-error">{t(errors.name)}</span>}
        </label>

        {/* Section: who the email goes to (every contact with an email address, or only those with the tags typed here) */}
        <label className="form-field">
          <span className="form-label">{t('campaigns.adSet.tags')}</span>
          <input className="input" value={form.labels} onChange={update('labels')} placeholder={t('campaigns.adSet.tagsPlaceholder')} />
        </label>
        <p className="campaign-reach">
          {reach === null ? t('campaigns.adSet.counting') : t('campaigns.adSet.reach', { count: reach })}
        </p>

        {/* Section: message */}
        <label className="form-field">
          <span className="form-label">{t('campaigns.adSet.subject')}</span>
          <input
            className={errors.subject ? 'input has-error' : 'input'}
            value={form.subject}
            onChange={update('subject')}
            placeholder={t('campaigns.adSet.subjectPlaceholder', PLACEHOLDERS)}
            maxLength={150}
          />
          {errors.subject && <span className="field-error">{t(errors.subject)}</span>}
        </label>
        <label className="form-field">
          <span className="form-label">{t('thread.message')}</span>
          <textarea
            className={errors.body ? 'input has-error campaign-textarea' : 'input campaign-textarea'}
            value={form.body}
            onChange={update('body')}
            rows={4}
            maxLength={5000}
            placeholder={t('campaigns.adSet.bodyPlaceholder', PLACEHOLDERS)}
          />
          <span className="muted text-sm">{t('campaigns.adSet.bodyHint', PLACEHOLDERS)}</span>
          {errors.body && <span className="field-error">{t(errors.body)}</span>}
        </label>

        <label className="form-field">
          <span className="form-label">{t('campaigns.adSet.schedule')}</span>
          <input
            type="datetime-local"
            className={errors.scheduledAt ? 'input has-error' : 'input'}
            value={form.scheduledAt}
            onChange={update('scheduledAt')}
          />
          <span className="muted text-sm">{t('campaigns.adSet.scheduleHint')}</span>
          {errors.scheduledAt && <span className="field-error">{t(errors.scheduledAt)}</span>}
        </label>

        <div className="btn-row is-end">
          <button type="button" className="btn btn-outline" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving && <ButtonSpinner />}
            <span>{editing ? t('common.saveChanges') : t('campaigns.adSet.save')}</span>
          </button>
        </div>
      </form>
    </Modal>
  )
}
