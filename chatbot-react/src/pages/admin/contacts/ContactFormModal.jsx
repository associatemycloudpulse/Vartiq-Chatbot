// Create/edit contact modal: name, email, phone and private notes. Name and email are checked here first (a blocked submit
// sends nothing); the server validates again and its message is shown in a toast.
// No own CSS file: uses shared form/button styles from assets/css/style.css inside components/shared/Modal/Modal.
// Rendered by pages/admin/contacts/Contacts.jsx for "Add contact" and drawer "Edit".
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import PhoneInput from 'components/shared/Form/PhoneInput'
import Modal from 'components/shared/Modal/Modal'
import { validateContact } from 'helpers/formValidation'
import { useIdempotencyKey } from 'helpers/idempotencyKey'
import { isValidPhone } from 'helpers/phone'
import { saveContact } from 'store/thunks/contactThunk'
import { errorToast, successToast } from 'utils/toastMessage'

// Blank form values. Used in: this file (create mode initial form).
const EMPTY_FORM = { name: '', email: '', phone: '', company: '', city: '', labels: [], notes: '', contactContent: '' }

/**
 * Builds form state from an existing contact (edit) or blanks (create).
 * Used in: this file (initial form state).
 */
const formFromContact = (contact) =>
  contact
    ? {
        name: contact.name ?? '',
        email: contact.email ?? '',
        phone: contact.phone ?? '',
        company: contact.company ?? '',
        city: contact.city ?? '',
        labels: contact.labels ?? [],
        notes: contact.notes ?? '',
        contactContent: contact.contactContent ?? '',
      }
    : EMPTY_FORM

/**
 * Modal form that creates or updates a contact. Pass `contact` to edit; `onClose` closes the modal.
 * Used in: pages/admin/contacts/Contacts.jsx.
 */
export default function ContactFormModal({ contact, onClose }) {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Idempotency key for the submit below (helpers/idempotencyKey.js): a retried submit is not saved twice.
  const { withKey, renew } = useIdempotencyKey()
  const editing = Boolean(contact)
  // True while saveContact is in flight (store/slices/contactSlice.js). Disables the Save button.
  const saving = useSelector((store) => store.contact.saving)
  // Form field values. Company, city and tags have no inputs here; an edited contact keeps what it already has (they are
  // sent back unchanged, because a save without them would clear them).
  const [form, setForm] = useState(() => formFromContact(contact))
  // Country picked in the phone field (its ISO code); the number is checked against that country's rules on submit.
  const [phoneCountry, setPhoneCountry] = useState(null)
  // Translation key of the phone problem, if any.
  const [phoneError, setPhoneError] = useState('')
  // Translation key of the name / email problem, set when a submit is blocked.
  const [errors, setErrors] = useState({})

  /**
   * Returns an onChange handler for one text field: stores the new value.
   * Used in: this file (onChange of name, email, phone and notes).
   */
  const update = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
  }

  /**
   * Checks the fields (a name, and an email on create), then dispatches saveContact -> POST pathObj.SAVE_CONTACT;
   * a blocked submit sends nothing, and when the server refuses, its message is shown in an error toast.
   * Used in: this file (form onSubmit).
   */
  const onSubmit = async (event) => {
    event.preventDefault()
    if (saving) return
    const nextErrors = validateContact(form, editing)
    setErrors(nextErrors)
    // A phone is optional; one that was typed or changed must be a real number of the chosen country. A saved number that was
    // left alone is not re-checked, so contacts saved before this check can still be edited.
    if (form.phone && form.phone !== (contact?.phone ?? '') && phoneCountry && !isValidPhone(form.phone, phoneCountry)) {
      setPhoneError('contacts.phoneInvalid')
      return
    }
    if (Object.keys(nextErrors).length) return
    const body = {
      ...(editing && { id: contact.id }),
      name: form.name.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
      company: form.company.trim(),
      city: form.city.trim(),
      labels: form.labels,
      notes: form.notes.trim(),
      contactContent: form.contactContent.trim(),
    }

    try {
      await dispatch(saveContact(withKey(body))).unwrap()
      renew()
      successToast(editing ? t('contacts.updated', { name: form.name }) : t('contacts.added', { name: form.name }))
      onClose()
    } catch (message) {
      errorToast(message)
    }
  }

  return (
    <Modal title={editing ? t('contacts.edit') : t('contacts.add')} onClose={onClose}>
      <form className="form" onSubmit={onSubmit} noValidate>
        {/* Section: name + email */}
        <div className="form-row">
          <label className="form-field">
            <span className="form-label">{t('common.name')}</span>
            <input
              className={errors.name ? 'input has-error' : 'input'}
              value={form.name}
              onChange={update('name')}
              placeholder={t('contacts.namePlaceholder')}
              aria-invalid={Boolean(errors.name)}
              autoFocus
            />
            {errors.name && <span className="field-error">{t(errors.name)}</span>}
          </label>
          <label className="form-field">
            <span className="form-label">{editing ? t('contacts.emailOptional') : t('common.email')}</span>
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

        {/* Section: phone */}
        <div className="form-field">
          <label className="form-label" htmlFor="contact-phone">
            {t('contacts.phone')}
          </label>
          <PhoneInput
            id="contact-phone"
            value={form.phone}
            hasError={Boolean(phoneError)}
            onChange={(phone, country) => {
              setForm((current) => ({ ...current, phone }))
              setPhoneCountry(country)
              setPhoneError('')
            }}
          />
          {phoneError && <span className="field-error">{t(phoneError)}</span>}
        </div>

        {/* Section: contact content – optional extra customer information; its exact business meaning is still to be confirmed */}
        <label className="form-field">
          <span className="form-label">{t('contacts.contactContent')}</span>
          <textarea
            className="input contact-notes-input"
            value={form.contactContent}
            onChange={update('contactContent')}
            rows={3}
            maxLength={2000}
            placeholder={t('contacts.contactContentPlaceholder')}
          />
        </label>

        {/* Section: private notes */}
        <label className="form-field">
          <span className="form-label">{t('contactPanel.notes')}</span>
          <textarea
            className="input contact-notes-input"
            value={form.notes}
            onChange={update('notes')}
            rows={3}
            placeholder={t('contacts.notesPlaceholder')}
          />
        </label>

        <div className="btn-row is-end">
          <button type="button" className="btn btn-outline" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving && <ButtonSpinner />}
            <span>{editing ? t('common.saveChanges') : t('contacts.save')}</span>
          </button>
        </div>
      </form>
    </Modal>
  )
}
