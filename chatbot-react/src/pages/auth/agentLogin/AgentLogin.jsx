// Agent login page: opens the sign-in card on the Agent tab. Admins can switch tabs or use /admin/login.
// Styled by pages/auth/signIn/signIn.css. Rendered at /agent/login inside AuthLayout (guest only).
import SignIn from '../signIn/SignIn'

/**
 * Agent login. The sign-in card starts on the Agent tab; the account's real role is checked by pages/auth/signIn/loginApi.js.
 */
export default function AgentLogin() {
  return <SignIn initialRole="agent" />
}
