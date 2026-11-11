// Customer login: the sign-in page for approved demo (customer) accounts. It is its own page with its own server endpoint
// (POST /v1/auth/customer/login): no Admin / Agent toggle, and nobody is sent to the staff sign-in pages from here. After signing in
// a customer lands on their own dashboard (urls.customerDashboard).
// Styled by pages/auth/signIn/signIn.css and layouts/authLayout.css. Rendered by routes/index.jsx at urls.customerLogin (guest only).
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import { useNavigate, useOutletContext } from 'react-router-dom'
import LoginForm from 'pages/auth/signIn/LoginForm'
import 'pages/auth/signIn/signIn.css'
import { urls } from 'routes/url'
import { sessionStarted } from 'store/slices/authSlice'
import { successToast } from 'utils/toastMessage'

const ROLE = 'customer'

/**
 * Customer sign-in page. Takes no props.
 * Used in: routes/index.jsx.
 */
export default function CustomerLogin() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const navigate = useNavigate()
  const { setRole: publishRole } = useOutletContext() ?? {}
  // The panel on the right shows the customer points while this page is open.
  useEffect(() => {
    publishRole?.(ROLE)
  }, [publishRole])

  /**
   * Starts the session in Redux and opens the customer dashboard.
   * Used in: this file (LoginForm onSignedIn).
   */
  const finish = (user) => {
    dispatch(sessionStarted(user))
    successToast(t('auth.welcomeBack', { name: user.name.split(' ')[0] }))
    navigate(urls.customerDashboard, { replace: true })
  }

  return (
    <div className="signin">
      <div className="signin-card">
        <>
            <div className="signin-head">
              <div className="signin-head-role is-active">
                <h1>{t('auth.customer.title')}</h1>
                <p className="signin-sub">{t('auth.customer.subtitle')}</p>
              </div>
            </div>
            <LoginForm role={ROLE} onSignedIn={finish} />
        </>
      </div>
    </div>
  )
}
