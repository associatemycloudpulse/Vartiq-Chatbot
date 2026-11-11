// "Personal details" section of My profile: picture, name, email, phone and, for an admin, the workspace name.
// Styled by ./profile.css. Rendered by ./Profile.jsx.
import { useRef, useState } from 'react'
import { UserRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import Avatar from 'components/shared/Avatar/Avatar'
import PhoneInput from 'components/shared/Form/PhoneInput'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import { useAsyncAction } from 'helpers/asyncAction'
import { avatarFromCrop, readAvatarFile } from 'helpers/avatarImage'
import { isValidPhone } from 'helpers/phone'
import { useViewRole } from 'helpers/viewAs'
import { ADMIN_ROLE } from 'routes/url'
import { updateAvatar, updateProfile } from 'store/thunks/authThunk'
import { EMAIL_REGEX } from 'utils/constants/regexVariables'
import { validationMessage } from 'utils/constants/validationMessage'
import { successToast } from 'utils/toastMessage'
import PhotoCropModal from './PhotoCropModal'
import PhotoViewer from './PhotoViewer'
import ProfileSectionHead from './ProfileSectionHead'

/**
 * Personal details card: the name / email (/ workspace for an admin) form.
 * Used in: ./Profile.jsx.
 */
export default function PersonalDetails() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const user = useSelector((store) => store.auth.user)
  // Only an admin sees (and sends) the workspace name; an agent's form has just the personal details.
  const isAdmin = useViewRole().role === ADMIN_ROLE
  const [form, setForm] = useState({ name: user?.name ?? '', email: user?.email ?? '', phone: user?.phone ?? '', workspace: user?.workspace ?? '' })
  // Country picked in the phone field, so a changed number is checked against that country's rules.
  const [phoneCountry, setPhoneCountry] = useState(null)
  const photoInput = useRef(null)
  // Decoded picture being framed in the crop dialog; null when the dialog is closed.
  const [cropBitmap, setCropBitmap] = useState(null)
  // True while the current picture is shown full size.
  const [viewing, setViewing] = useState(false)
  const [errors, setErrors] = useState({})
  const [serverError, setServerError] = useState('')
  // Saves this section, one save at a time (`saving` drives the button spinner); a refusal shows under the form.
  const [save, saving] = useAsyncAction(
    async () => {
      const body = { name: form.name.trim(), email: form.email.trim(), phone: form.phone.trim() }
      if (isAdmin) body.workspace = form.workspace.trim()
      await dispatch(updateProfile(body)).unwrap()
      successToast(t('profile.updated'))
    },
    { onError: setServerError },
  )

  /**
   * Returns an onChange handler for one field: stores the value and clears that field's error.
   * Used in: this file (the three inputs).
   */
  const update = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
    setServerError('')
  }

  // Saves a new profile picture or removes it ('' = remove) at once, one at a time.
  const [savePhoto, savingPhoto] = useAsyncAction(async (crop) => {
    const avatar = crop ? avatarFromCrop(crop.bitmap, crop.view) : ''
    await dispatch(updateAvatar(avatar)).unwrap()
    successToast(t(crop ? 'profile.photo.saved' : 'profile.photo.removed'))
  }, { onError: (error) => setServerError(error?.message ?? error) })

  /**
   * Closes the crop dialog and frees the picture it was framing.
   * Used in: this file (the crop dialog's close / save).
   */
  const closeCrop = () => {
    cropBitmap?.close?.()
    setCropBitmap(null)
  }

  /**
   * Reads the chosen file and opens the crop dialog for it; a refused file shows its reason under the form.
   * Used in: this file (the file input's onChange).
   */
  const chooseFile = async (file) => {
    setServerError('')
    try {
      setCropBitmap(await readAvatarFile(file))
    } catch (error) {
      setServerError(error.message)
    }
  }

  /**
   * Validates name and email, then saves -> PUT profile/update (the workspace is sent for an admin only).
   * Used in: this file (form onSubmit).
   */
  const onSubmit = (event) => {
    event.preventDefault()
    const nextErrors = {}
    if (form.name.trim().length < 2) nextErrors.name = validationMessage.enterName
    if (!EMAIL_REGEX.test(form.email.trim())) nextErrors.email = validationMessage.validEmail
    // A phone is optional; one that was typed or changed must be a real number of the chosen country.
    if (form.phone && form.phone !== (user?.phone ?? '') && phoneCountry && !isValidPhone(form.phone, phoneCountry)) nextErrors.phone = 'contacts.phoneInvalid'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return

    setServerError('')
    save()
  }

  return (
    <section className="profile-panel" aria-labelledby="profile-details-title">
      <ProfileSectionHead id="profile-details-title" icon={UserRound} title={t('profile.details')} intro={t('profile.detailsIntro')} />
      {/* Section: profile picture; saved as soon as it is chosen */}
      <div className="profile-photo">
        {user?.avatar ? (
          <button type="button" className="profile-photo-open" aria-label={t('profile.photo.view')} onClick={() => setViewing(true)}>
            <Avatar name={user?.name ?? ''} src={user.avatar} size="lg" />
          </button>
        ) : (
          <Avatar name={user?.name ?? ''} size="lg" />
        )}
        <div>
          <strong>{t('profile.photo.title')}</strong>
          <span className="muted text-sm">{t('profile.photo.hint')}</span>
          <div className="profile-buttons">
            <button type="button" className="btn btn-outline btn-sm" disabled={savingPhoto} onClick={() => photoInput.current?.click()}>
              {savingPhoto && <ButtonSpinner />}
              <span>{user?.avatar ? t('profile.photo.change') : t('profile.photo.upload')}</span>
            </button>
            {user?.avatar && (
              <button type="button" className="btn btn-ghost btn-sm" disabled={savingPhoto} onClick={() => savePhoto(null)}>
                {t('profile.photo.remove')}
              </button>
            )}
            <input
              ref={photoInput}
              type="file"
              hidden
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => {
                const file = event.target.files[0]
                event.target.value = ''
                if (file) chooseFile(file)
              }}
            />
          </div>
        </div>
      </div>
      {/* The current picture on its own; closes with the X, Escape or a click outside */}
      {viewing && user?.avatar && <PhotoViewer src={user.avatar} alt={user.name ?? ''} onClose={() => setViewing(false)} />}
      {cropBitmap && (
        <PhotoCropModal
          bitmap={cropBitmap}
          onClose={closeCrop}
          onSave={(view) => {
            savePhoto({ bitmap: cropBitmap, view }).finally(closeCrop)
          }}
        />
      )}

      <form className="form profile-form" onSubmit={onSubmit} noValidate>
        <div className="form-row">
          <label className="form-field">
            <span className="form-label">{t('common.fullName')}</span>
            <input className={errors.name ? 'input has-error' : 'input'} value={form.name} onChange={update('name')} autoComplete="name" />
            {errors.name && <span className="field-error">{t(errors.name)}</span>}
          </label>
          <label className="form-field">
            <span className="form-label">{t('common.email')}</span>
            <input type="email" className={errors.email ? 'input has-error' : 'input'} value={form.email} onChange={update('email')} autoComplete="email" />
            {errors.email && <span className="field-error">{t(errors.email)}</span>}
          </label>
        </div>
        <div className="form-field">
          <label className="form-label" htmlFor="profile-phone">
            {t('contacts.phone')}
          </label>
          <PhoneInput
            id="profile-phone"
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
        {isAdmin && (
          <label className="form-field">
            <span className="form-label">{t('settings.general.workspaceName')}</span>
            <input className="input" value={form.workspace} onChange={update('workspace')} />
          </label>
        )}
        {serverError && (
          <span className="field-error" role="alert">
            {t(serverError)}
          </span>
        )}
        <div>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving && <ButtonSpinner />}
            <span>{t('profile.saveDetails')}</span>
          </button>
        </div>
      </form>
    </section>
  )
}
