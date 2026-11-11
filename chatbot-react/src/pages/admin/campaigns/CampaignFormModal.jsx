// Create/edit campaign modal: name, objective and description.
// Uses shared form/button styles from assets/css/style.css inside components/shared/Modal/Modal.
// Rendered by pages/admin/campaigns/Campaigns.jsx ("New campaign") and CampaignDetail.jsx ("Edit").
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import Modal from 'components/shared/Modal/Modal'
import { useAsyncAction } from 'helpers/asyncAction'
import { useIdempotencyKey } from 'helpers/idempotencyKey'
import { saveCampaign } from 'store/thunks/campaignThunk'
import { successToast } from 'utils/toastMessage'
import { OBJECTIVES, objectiveLabel } from './campaignFormat'

/**
 * Modal form that creates or updates a campaign. Pass `campaign` to edit; `onSaved(campaign)` runs after a save and
 * `onClose` closes the modal.
 * Used in: pages/admin/campaigns/Campaigns.jsx and CampaignDetail.jsx.
 */
export default function CampaignFormModal({ campaign, onSaved, onClose }) {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Idempotency key for the submit below (helpers/idempotencyKey.js): a retried submit is not saved twice.
  const { withKey, renew } = useIdempotencyKey()
  const editing = Boolean(campaign)
  // Runs the save, one at a time (`saving` drives the button spinner).
  const [runSave, saving] = useAsyncAction((work) => work())
  const [form, setForm] = useState({
    name: campaign?.name ?? '',
    objective: campaign?.objective ?? OBJECTIVES[1],
    description: campaign?.description ?? '',
  })
  const [nameError, setNameError] = useState('')

  /**
   * Returns an onChange handler that stores one field. Used in: this file (every input).
   */
  const update = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }))
    if (field === 'name') setNameError('')
  }

  /**
   * Validates the name, then saves via saveCampaign (POST campaigns/save).
   * Used in: this file (form onSubmit).
   */
  const onSubmit = (event) => {
    event.preventDefault()
    if (!form.name.trim()) {
      setNameError('campaigns.form.nameRequired')
      return
    }
    runSave(async () => {
      const saved = await dispatch(
        saveCampaign(withKey({ ...(editing && { id: campaign.id }), ...form, name: form.name.trim(), description: form.description.trim() })),
      ).unwrap()
      renew()
      successToast(editing ? t('campaigns.form.updated') : t('campaigns.form.created'))
      onSaved(saved)
      onClose()
    })
  }

  return (
    <Modal title={editing ? t('campaigns.form.editTitle') : t('campaigns.new')} onClose={onClose}>
      <form className="form" onSubmit={onSubmit} noValidate>
        <label className="form-field">
          <span className="form-label">{t('campaigns.form.name')}</span>
          <input
            className={nameError ? 'input has-error' : 'input'}
            value={form.name}
            onChange={update('name')}
            placeholder={t('campaigns.form.namePlaceholder')}
            maxLength={120}
            autoFocus
          />
          {nameError && <span className="field-error">{t(nameError)}</span>}
        </label>

        <label className="form-field">
          <span className="form-label">{t('campaigns.objective')}</span>
          <select className="input" value={form.objective} onChange={update('objective')}>
            {OBJECTIVES.map((value) => (
              <option key={value} value={value}>
                {objectiveLabel(value)}
              </option>
            ))}
          </select>
        </label>

        <label className="form-field">
          <span className="form-label">{t('campaigns.form.description')}</span>
          <textarea
            className="input campaign-textarea"
            value={form.description}
            onChange={update('description')}
            rows={3}
            maxLength={500}
            placeholder={t('campaigns.form.descriptionPlaceholder')}
          />
        </label>

        <div className="btn-row is-end">
          <button type="button" className="btn btn-outline" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving && <ButtonSpinner />}
            <span>{editing ? t('common.saveChanges') : t('campaigns.form.create')}</span>
          </button>
        </div>
      </form>
    </Modal>
  )
}
