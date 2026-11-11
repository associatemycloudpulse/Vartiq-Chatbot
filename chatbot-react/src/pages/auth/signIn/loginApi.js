// Network calls of the sign-in screen, kept apart from the components so the backend can be changed in one place.
// Imported by: pages/auth/signIn/LoginForm.jsx.
//
// Backend rate limiting: POST /v1/auth/admin/login is limited by `authLimiter` (30 requests per 15 minutes per client,
// chatbot-server/middleware/rateLimiter.js). The 5-attempt / 30-second lock in useLoginCooldown.js is only a courtesy
// for the person at the keyboard; anyone can skip it, so the server limit is the real protection.
import { pathObj } from 'services/apiPath'
import { getErrorMessage } from 'services/errorHandler'
import { clearAuthToken, setSessionTokens } from 'services/authToken'
import { apiPost } from 'services/httpServices'
import { scheduleRenewal } from 'services/tokenRefresh'
import { DEMO_ROLE, normalizeRole } from 'routes/url'
import { AUTH_MESSAGES } from 'utils/constants/authContent'

/**
 * Error thrown by the functions below. Its `message` is a translation key, or the server's text, so the form renders
 * it with t(). `kind` tells the form what to do: 'credentials' (wrong email or password, counts
 * towards the lock), 'role' (right account, wrong tab of the role toggle) or 'other' (server down, inactive account, ...).
 * Used in: this file and pages/auth/signIn/LoginForm.jsx.
 */
export class LoginError extends Error {
  constructor(kind, message) {
    super(message)
    this.kind = kind
  }
}

// Each role signs in at its own endpoint. Used in: this file (login).
const LOGIN_PATH = { admin: pathObj.ADMIN_LOGIN, agent: pathObj.AGENT_LOGIN, customer: pathObj.CUSTOMER_LOGIN }

/**
 * Signs in with email and password for the chosen role tab.
 * Resolves `{ user }` once the account is let in. Rejects with a LoginError.
 * A wrong email and a wrong password give the same message, so the form cannot be used to find out which emails exist.
 * API: POST auth/admin/login (admins), auth/agent/login (agents only) or auth/customer/login (demo accounts); the role check is also done here.
 * Used in: pages/auth/signIn/LoginForm.jsx (submit).
 */
export async function login(role, email, password) {
  let data
  try {
    // Each role has its own door: customers (approved demo accounts) use their own endpoint, staff use the admin / agent one.
    const res = await apiPost(LOGIN_PATH[role] ?? pathObj.ADMIN_LOGIN, { email: email.trim(), password })
    data = res.data.data
  } catch (err) {
    if (err?.response?.status === 401) throw new LoginError('credentials', AUTH_MESSAGES.invalidCredentials)
    throw new LoginError('other', getErrorMessage(err))
  }

  const user = checkRole(role, data.user)
  // Keep the tokens the reply carries (cross-site setup) and renew the short-lived access token before it ends.
  setSessionTokens(data)
  scheduleRenewal(data.accessExpiresAt)
  return { user }
}

/**
 * Makes sure the signed-in account belongs on the page it signed in from: an admin on the Admin tab, an agent on the Agent tab, a customer
 * (demo account) on the customer page. The server already refuses the wrong door; this is the second check. Returns the user, or throws a
 * LoginError after ending the session the server just started (it set the cookie for this account).
 * Used in: this file (login).
 */
function checkRole(role, user) {
  const signedInRole = normalizeRole(user.role)
  const expected = role === 'customer' ? DEMO_ROLE : role
  if (signedInRole !== expected) {
    apiPost(pathObj.LOGOUT, {})
      .catch(() => {})
      .finally(clearAuthToken)
    throw new LoginError('role', role === 'customer' ? 'auth.wrongRoleCustomer' : role === 'admin' ? 'auth.wrongRoleAgent' : 'auth.wrongRoleAdmin')
  }
  return user
}
