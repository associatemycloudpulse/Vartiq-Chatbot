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
import { DEMO_ROLE, STAFF_ROLES, normalizeRole } from 'routes/url'
import { AUTH_MESSAGES } from 'utils/constants/authContent'

/**
 * Error thrown by the functions below. Its `message` is a translation key, or the server's text, so the form renders
 * it with t(). `kind` tells the form what to do: 'credentials' (wrong email or password, counts
 * towards the lock), 'role' (right account, wrong sign-in page: a customer on the staff form or staff on the customer form) or 'other' (server down, inactive account, ...).
 * Used in: this file and pages/auth/signIn/LoginForm.jsx.
 */
export class LoginError extends Error {
  constructor(kind, message) {
    super(message)
    this.kind = kind
  }
}

// Two doors: staff (admins and agents, the server decides which) and customers. Used in: this file (login).
const LOGIN_PATH = { staff: pathObj.ADMIN_LOGIN, customer: pathObj.CUSTOMER_LOGIN }

/**
 * Signs in with email and password on the staff form ('staff') or the customer form ('customer').
 * Resolves `{ user }` once the account is let in. Rejects with a LoginError.
 * A wrong email and a wrong password give the same message, so the form cannot be used to find out which emails exist.
 * API: POST auth/admin/login (admins and agents) or auth/customer/login (demo accounts); the role check is also done here.
 * Used in: pages/auth/signIn/LoginForm.jsx (submit).
 */
export async function login(role, email, password) {
  let data
  try {
    // Customers (approved demo accounts) use their own endpoint; admins and agents share one, the server decides the role.
    const res = await apiPost(LOGIN_PATH[role] ?? pathObj.ADMIN_LOGIN, { email: email.trim(), password })
    data = res.data.data
  } catch (err) {
    if (err?.response?.status === 401) throw new LoginError('credentials', AUTH_MESSAGES.invalidCredentials)
    throw new LoginError('other', getErrorMessage(err))
  }

  // Two-step sign-in: the password was right and a code was emailed; the form asks for it (verifyMfa) before any session exists.
  if (data.mfaRequired) return { mfa: data }
  return { user: startSession(role, data) }
}

/**
 * Second step of a two-step sign-in: sends the emailed code with the mfaToken of the first step. Resolves `{ user }`.
 * Rejects with a LoginError ('other': wrong, expired or locked code; the message is the server's text).
 * API: POST auth/mfa/verify.
 * Used in: pages/auth/signIn/LoginForm.jsx.
 */
export async function verifyMfa(role, mfaToken, code) {
  let data
  try {
    data = (await apiPost(pathObj.MFA_VERIFY, { mfaToken, code: code.trim() })).data.data
  } catch (err) {
    throw new LoginError('other', getErrorMessage(err))
  }
  return { user: startSession(role, data) }
}

/**
 * Sends the sign-in code again. Resolves with the new { email, expiresMinutes, resendSeconds }.
 * API: POST auth/mfa/resend. Used in: pages/auth/signIn/LoginForm.jsx.
 */
export async function resendMfa(mfaToken) {
  try {
    return (await apiPost(pathObj.MFA_RESEND, { mfaToken })).data.data
  } catch (err) {
    throw new LoginError('other', getErrorMessage(err))
  }
}

/**
 * Checks the account belongs on this page, keeps the tokens the reply carries (cross-site setup) and renews the short-lived
 * access token before it ends. Returns the user. Used in: this file (login, verifyMfa).
 */
function startSession(role, data) {
  const user = checkRole(role, data.user)
  setSessionTokens(data)
  scheduleRenewal(data.accessExpiresAt)
  return user
}

/**
 * Makes sure the signed-in account belongs on the page it signed in from: an admin or an agent on the staff form, a customer
 * (demo account) on the customer form. The server already refuses the wrong door; this is the second check. Returns the user, or throws a
 * LoginError after ending the session the server just started (it set the cookie for this account).
 * Used in: this file (login).
 */
function checkRole(role, user) {
  const signedInRole = normalizeRole(user.role)
  const allowed = role === 'customer' ? [DEMO_ROLE] : STAFF_ROLES
  if (!allowed.includes(signedInRole)) {
    apiPost(pathObj.LOGOUT, {})
      .catch(() => {})
      .finally(clearAuthToken)
    throw new LoginError('role', role === 'customer' ? 'auth.wrongRoleCustomer' : 'auth.wrongRoleStaff')
  }
  return user
}
