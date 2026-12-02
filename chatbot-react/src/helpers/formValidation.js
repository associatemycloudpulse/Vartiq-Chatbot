// Client-side checks for the forms that used to rely on the server alone (sign-in, demo request, contact, mailbox setup).
// Each validator takes the form values and returns { field: translationKey } - empty when the form is valid - so a form can
// show the message under the field and skip the API call. The limits mirror chatbot-server validations/schemas.js.
// Imported by: pages/auth/signIn/LoginForm.jsx, pages/contactUs/ContactUs.jsx, pages/admin/contacts/ContactFormModal.jsx,
// pages/admin/settings/EmailSetupModal.jsx, helpers/formValidation.test.js.
import { EMAIL_REGEX } from 'utils/constants/regexVariables'

/**
 * Checks an email value: '' -> enterEmail, bad format or over 254 characters -> validEmail, otherwise undefined.
 * Used in: this file (every validator with an email field).
 */
const emailError = (value) => {
  const email = value.trim()
  if (!email) return 'validation.enterEmail'
  if (email.length > 254 || !EMAIL_REGEX.test(email)) return 'validation.validEmail'
  return undefined
}

/**
 * Checks a required text value of at most `max` characters; returns `emptyKey` or `longKey` when it fails.
 * Used in: this file (name, company, message, host fields).
 */
const requiredText = (value, max, emptyKey, longKey = 'validation.tooLong') => {
  const text = value.trim()
  if (!text) return emptyKey
  if (text.length > max) return longKey
  return undefined
}

/**
 * Checks a port typed as text: a whole number from 1 to 65535.
 * Used in: this file (validateEmailSetup).
 */
const portError = (value) => {
  const port = String(value).trim()
  if (!/^\d+$/.test(port)) return 'validation.validPort'
  const number = Number(port)
  return number >= 1 && number <= 65535 ? undefined : 'validation.validPort'
}

/**
 * Drops the fields that passed (undefined) so an empty object means "valid".
 * Used in: this file (every validator).
 */
const onlyErrors = (errors) => Object.fromEntries(Object.entries(errors).filter(([, key]) => key))

/**
 * Sign-in form: an email and a password. Used in: pages/auth/signIn/LoginForm.jsx.
 */
export const validateLogin = ({ email, password }) =>
  onlyErrors({
    email: emailError(email),
    password: password ? undefined : 'validation.enterPassword',
  })

/**
 * "Request a demo" form: name, work email, company and message are required (team size is a fixed choice).
 * Used in: pages/contactUs/ContactUs.jsx.
 */
export const validateDemoRequest = ({ name, email, company, message }) =>
  onlyErrors({
    name: requiredText(name, 80, 'validation.enterName'),
    email: emailError(email),
    company: requiredText(company, 120, 'validation.enterCompany'),
    message: requiredText(message, 2000, 'validation.enterMessage'),
  })

/**
 * Contact form: a name is always required; the email is required when creating and, when editing, only checked if typed
 * (Messenger contacts can have none). The phone is checked separately against the picked country.
 * Used in: pages/admin/contacts/ContactFormModal.jsx.
 */
export const validateContact = ({ name, email }, editing) => {
  const typedEmail = email.trim()
  return onlyErrors({
    name: requiredText(name, 80, 'validation.enterName'),
    email: editing && !typedEmail ? undefined : emailError(email),
  })
}

/**
 * Mailbox setup form: address, password, and IMAP and SMTP host and port are required (the login name is optional).
 * Used in: pages/admin/settings/EmailSetupModal.jsx.
 */
export const validateEmailSetup = ({ address, password, imapHost, imapPort, smtpHost, smtpPort }) =>
  onlyErrors({
    address: emailError(address),
    password: password ? undefined : 'validation.enterMailPassword',
    imapHost: requiredText(imapHost, 255, 'validation.enterHost'),
    imapPort: portError(imapPort),
    smtpHost: requiredText(smtpHost, 255, 'validation.enterHost'),
    smtpPort: portError(smtpPort),
  })
