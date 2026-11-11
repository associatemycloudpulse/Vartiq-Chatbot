// Admin login page: opens the sign-in card on the Admin tab. Agents can switch tabs or use /agent/login.
// Styled by pages/auth/signIn/signIn.css. Rendered at /admin/login inside AuthLayout (guest only).
import SignIn from '../signIn/SignIn'

/**
 * Admin login. The sign-in card starts on the Admin tab; the account's real role is checked by pages/auth/signIn/loginApi.js.
 */
export default function AdminLogin() {
  return <SignIn initialRole="admin" />
}
