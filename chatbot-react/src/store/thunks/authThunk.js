// Auth API thunks (forgot password, logout, session check, profile update). Sign-in itself is pages/auth/signIn/loginApi.js. Results handled in store/slices/authSlice.js.
// Imported by: store/slices/authSlice.js and the auth/settings pages listed below.
import { pathObj } from 'services/apiPath'
import { setSessionTokens } from 'services/authToken'
import { apiGet, apiPost, apiPut } from 'services/httpServices'
import { scheduleRenewal } from 'services/tokenRefresh'
import { createApiThunk } from './createApiThunk'

/**
 * Emails a 6-digit verification code to { email }; resolves with { email, expiresMinutes, resendSeconds }.
 * API: POST auth/forgot-password (pathObj.FORGOT_PASSWORD).
 * Used in: pages/auth/forgotPassword/ForgotPassword.jsx (email step submit and "Resend code").
 */
export const forgotPassword = createApiThunk('auth/forgotPassword', (body) =>
  apiPost(pathObj.FORGOT_PASSWORD, body),
)

/**
 * Checks the emailed code { email, code } before the new-password step.
 * API: POST auth/verify-reset-code (pathObj.VERIFY_RESET_CODE).
 * Used in: pages/auth/forgotPassword/ForgotPassword.jsx (code step submit).
 */
export const verifyResetCode = createApiThunk('auth/verifyResetCode', (body) =>
  apiPost(pathObj.VERIFY_RESET_CODE, body),
)

/**
 * Sets a new password with { email, code, password }.
 * API: POST auth/reset-password (pathObj.RESET_PASSWORD).
 * Used in: pages/auth/forgotPassword/ForgotPassword.jsx (new password step submit).
 */
export const resetPassword = createApiThunk('auth/resetPassword', (body) => apiPost(pathObj.RESET_PASSWORD, body))

/**
 * Tells the server to end the session (the local `logout` action then clears Redux state).
 * API: POST auth/logout (pathObj.LOGOUT).
 * Used in: pages/logout/Logout.jsx (on mount).
 */
export const logoutUser = createApiThunk('auth/logoutUser', () => apiPost(pathObj.LOGOUT, {}))

/**
 * Changes the password ({ currentPassword, newPassword, confirmPassword }). The server keeps this browser signed in
 * (new cookie) and signs the account out everywhere else; the answer carries the user, which AuthSlice stores.
 * API: POST profile/change-password (pathObj.CHANGE_PASSWORD).
 * Used in: pages/admin/profile/PasswordSection.jsx.
 */
export const changePassword = createApiThunk('auth/changePassword', (body) =>
  // The server starts a new session for this browser (the others are signed out): keep its tokens.
  apiPost(pathObj.CHANGE_PASSWORD, body).then((res) => {
    setSessionTokens(res.data?.data)
    scheduleRenewal(res.data?.data?.accessExpiresAt)
    return res
  }),
)

/**
 * Loads the signed-in user (with the role the server has on record) to check the session saved in localStorage;
 * AuthSlice replaces `auth.user` with it. A 401 signs out through services/errorHandler.js.
 * API: GET auth/me (pathObj.SESSION).
 * Used in: routes/protectedRoute.jsx (ProtectedRoute, once per page load before any dashboard page renders).
 */
export const fetchSession = createApiThunk('auth/fetchSession', () => apiGet(pathObj.SESSION))

/**
 * Saves profile changes (name, email and, for an admin, workspace); on success AuthSlice merges them into `auth.user`.
 * API: PUT profile/update (pathObj.UPDATE_PROFILE).
 * Used in: pages/admin/profile/PersonalDetails.jsx.
 */
/**
 * Per-channel verification state: { channels: { email, phone }, smsCountry }, each channel { target (masked), verified, available,
 * resendInSeconds, expiresInSeconds }.
 * API: GET profile/verify (pathObj.VERIFY).
 * Used in: pages/admin/profile/VerificationSection.jsx.
 */
export const fetchVerification = createApiThunk('auth/fetchVerification', (arg, { signal }) => apiGet(pathObj.VERIFY, {}, { signal }))

/**
 * Sends a one-time code to the user's own email or mobile number ({ channel: 'email' | 'phone' }); resolves with
 * { channel, expiresInSeconds, resendInSeconds }. Each channel has its own cooldown on the server.
 * API: POST profile/verify/send (pathObj.VERIFY_SEND).
 * Used in: pages/admin/profile/VerificationSection.jsx.
 */
export const sendVerificationCode = createApiThunk('auth/sendVerificationCode', (body) => apiPost(pathObj.VERIFY_SEND, body))

/**
 * Checks the typed code ({ channel, code }); resolves with { channel, verified, user } (the user has the new verified flag).
 * API: POST profile/verify/confirm (pathObj.VERIFY_CONFIRM).
 * Used in: pages/admin/profile/VerificationSection.jsx.
 */
export const confirmVerificationCode = createApiThunk('auth/confirmVerificationCode', (body) => apiPost(pathObj.VERIFY_CONFIRM, body))

export const updateProfile = createApiThunk('auth/updateProfile', (body) => apiPut(pathObj.UPDATE_PROFILE, body))

/**
 * Saves the notification-sound choices (the saved signature is sent unchanged) ({ messageSignature, signatureEnabled, notificationSound });
 * AuthSlice stores the user the server answers with, so the dashboard uses the new sound settings at once.
 * API: PUT profile/preferences (pathObj.UPDATE_PREFERENCES).
 * Used in: pages/admin/profile/NotificationSection.jsx.
 */
export const updatePreferences = createApiThunk('auth/updatePreferences', (body) => apiPut(pathObj.UPDATE_PREFERENCES, body))

/**
 * Saves the profile picture (a JPEG / PNG / WebP data URL), or removes it with ''. The server answers with the user, which AuthSlice
 * stores, so every avatar of this user updates at once.
 * API: PUT profile/avatar (pathObj.UPDATE_AVATAR).
 * Used in: pages/admin/profile/PersonalDetails.jsx.
 */
/**
 * Turns two-step sign-in on or off ({ enabled, password }); the answer is the user.
 * API: PUT profile/mfa (pathObj.UPDATE_MFA).
 * Used in: pages/admin/profile/TwoStepSection.jsx.
 */
export const updateMfa = createApiThunk('auth/updateMfa', (body) => apiPut(pathObj.UPDATE_MFA, body))

export const updateAvatar = createApiThunk('auth/updateAvatar', (avatar) => apiPut(pathObj.UPDATE_AVATAR, { avatar }))

/**
 * Saves the agent's own availability ('online' | 'busy' | 'offline'). The server answers with the user, which AuthSlice
 * stores, and tells every dashboard through the team presence push.
 * API: PUT profile/availability (pathObj.UPDATE_AVAILABILITY).
 * Used in: components/admin/AvailabilitySwitch.jsx.
 */
export const updateAvailability = createApiThunk('auth/updateAvailability', (availability) =>
  apiPut(pathObj.UPDATE_AVAILABILITY, { availability }),
)
