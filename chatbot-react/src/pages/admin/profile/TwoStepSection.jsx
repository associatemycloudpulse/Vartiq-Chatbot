// "Two-step sign-in" section of My profile: turn the emailed sign-in code on or off (the password confirms the change). A superadmin
// always signs in with a code, so the section only says so. Styled by ./profile.css. Rendered by ./Profile.jsx.
import { useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import PasswordInput from 'components/shared/Form/PasswordInput'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import { useAsyncAction } from 'helpers/asyncAction'
import { SUPER_ADMIN_ROLE } from 'routes/url'
import { validationMessage } from 'utils/constants/validationMessage'
import { updateMfa } from 'store/thunks/authThunk'
import { successToast } from 'utils/toastMessage'
import ProfileSectionHead from './ProfileSectionHead'

/**
 * Two-step sign-in section. Used in: ./Profile.jsx.
 */
export default function TwoStepSection() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const user = useSelector((store) => store.auth.user)
  const enabled = Boolean(user?.mfaEnabled)
  const locked = user?.role === SUPER_ADMIN_ROLE
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [save, saving] = useAsyncAction(
    async () => {
      await dispatch(updateMfa({ enabled: !enabled, password })).unwrap()
      setPassword('')
      successToast(t(enabled ? 'profile.twoStep.turnedOff' : 'profile.twoStep.turnedOn'))
    },
    { onError: setError },
  )

  const onSubmit = (event) => {
    event.preventDefault()
    if (!password) return setError(validationMessage.enterPassword)
    setError('')
    save()
  }

  return (
    <section className="profilePanel" aria-labelledby="profileTwoStepTitle">
      <ProfileSectionHead id="profileTwoStepTitle" icon={ShieldCheck} title={t('profile.twoStep.title')} intro={t('profile.twoStep.intro')} />
      <p className="profileRole">
        <span className={enabled ? 'profileRoleChip isOk' : 'profileRoleChip'}>{enabled ? t('profile.twoStep.on') : t('profile.twoStep.off')}</span>
        {locked && t('profile.twoStep.alwaysOn')}
      </p>
      {!locked && (
        <form className="form profileForm" onSubmit={onSubmit} noValidate>
          <label className="formField">
            <span className="formLabel">{t('profile.currentPassword')}</span>
            <PasswordInput autoComplete="current-password" value={password} hasError={Boolean(error)} onChange={(event) => { setPassword(event.target.value); setError('') }} />
            {error && <span className="fieldError">{t(error)}</span>}
          </label>
          <button type="submit" className="btn btnPrimary" disabled={saving}>
            {saving && <ButtonSpinner />}
            <span>{enabled ? t('profile.twoStep.turnOff') : t('profile.twoStep.turnOn')}</span>
          </button>
        </form>
      )}
    </section>
  )
}
