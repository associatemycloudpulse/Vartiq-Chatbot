// Sends one SMS through Twilio's REST API (no extra package: a plain HTTPS request). Configured with TWILIO_ACCOUNT_SID,
// TWILIO_AUTH_TOKEN and TWILIO_FROM (a Twilio number or messaging service sender) in .env; `env.sms.configured` is false otherwise.
// Imported by services/otpService.js.
import { parsePhoneNumberFromString } from 'libphonenumber-js'
import { env } from '../config/env.js'

/**
 * Whether an SMS provider is set up. Used in: services/otpService.js.
 */
export const isSmsConfigured = () => env.sms.configured

/**
 * Whether SMS may be sent to this E.164 number: it must belong to the configured country (SMS_COUNTRY, default IN). With no country
 * configured every number is allowed. Used in: services/otpService.js.
 */
export const isSmsAllowed = (e164) => !env.sms.country || parsePhoneNumberFromString(e164)?.country === env.sms.country

/**
 * Sends `body` to the E.164 number `to`. Throws when the provider refuses it or cannot be reached; the provider's answer is
 * never put in the error text (it may name the account). A refusal because of the request itself (a number the provider will not
 * text, a trial account's unverified number) has `error.rejected = true`; an outage, a timeout or a limit does not.
 * Used in: services/otpService.js (mobile codes).
 */
export const sendSms = async (to, body) => {
  const { accountSid, authToken, from } = env.sms
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ To: to, From: from, Body: body }),
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) {
    const error = new Error(`SMS provider answered ${response.status}`)
    error.rejected = response.status >= 400 && response.status < 500 && response.status !== 429
    throw error
  }
}
