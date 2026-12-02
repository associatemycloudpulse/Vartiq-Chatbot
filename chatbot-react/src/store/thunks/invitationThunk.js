// Invitation API thunks: an invited agent verifies their email and mobile number and chooses a password. These endpoints are public:
// the token from the emailed link (in the body) is the credential. Imported by pages/auth/acceptInvitation/AcceptInvitation.jsx.
import { pathObj } from 'services/apiPath'
import { apiPost } from 'services/httpServices'
import { createApiThunk } from './createApiThunk'

/**
 * What the page shows ({ token }): { name, channels: { email, phone }, smsCountry, passwordReady }.
 * API: POST invitations/status. Used in: AcceptInvitation.jsx.
 */
export const fetchInvitation = createApiThunk('invitation/fetch', (body, { signal }) => apiPost(pathObj.INVITATION_STATUS, body, {}, { signal }))

/**
 * Sends a code to one channel ({ token, channel: 'email' | 'phone' }); resolves { channel, expiresInSeconds, resendInSeconds }.
 * API: POST invitations/send-code. Used in: AcceptInvitation.jsx.
 */
export const sendInvitationCode = createApiThunk('invitation/sendCode', (body) => apiPost(pathObj.INVITATION_SEND, body))

/**
 * Checks one channel's code ({ token, channel, code }); resolves { channel, verified, passwordReady }.
 * API: POST invitations/verify. Used in: AcceptInvitation.jsx.
 */
export const verifyInvitationCode = createApiThunk('invitation/verify', (body) => apiPost(pathObj.INVITATION_VERIFY, body))

/**
 * Sets the first password ({ token, password, confirmPassword }); the server hashes it and activates the account, but only when both
 * channels are verified.
 * API: POST invitations/set-password. Used in: AcceptInvitation.jsx.
 */
export const setInvitationPassword = createApiThunk('invitation/setPassword', (body) => apiPost(pathObj.INVITATION_SET_PASSWORD, body))
