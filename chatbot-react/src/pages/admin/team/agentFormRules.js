// Rules of the Add / Edit agent form, kept apart from the component so they can be tested without a browser. They mirror the
// server (chatbot-server validations/schemas.js createAgent / updateAgent). There is no password rule: an admin never sets an
// agent's password, the agent chooses it from the emailed invitation.
// Imported by: pages/admin/team/AgentFormModal.jsx and pages/admin/team/agentFormRules.test.js.
import { isValidPhone } from 'helpers/phone'
import { EMAIL_REGEX } from 'utils/constants/regexVariables'
import { validationMessage } from 'utils/constants/validationMessage'

// Field limits enforced by the server. Used in: this file (validate) and AgentFormModal.jsx (input maxLength).
export const LIMITS = { nameMin: 2, nameMax: 80, emailMax: 254, phoneMax: 40 }

/**
 * Form values from an existing agent (edit) or blanks (create).
 * Used in: AgentFormModal.jsx (initial form state).
 */
export const formFromAgent = (agent) => ({
  name: agent?.name ?? '',
  email: agent?.email ?? '',
  phone: agent?.phone ?? '',
  // This agent's own limit of open conversations as text; '' = the workspace limit.
  maxActive: agent?.maxActiveConversations != null ? String(agent.maxActiveConversations) : '',
})

// Fewest and most open conversations one agent may hold, as the server allows them (constant.assignment).
// Used in: this file (validate).
const ACTIVE_MIN = 1
const ACTIVE_MAX = 100

/**
 * Which field a server refusal belongs to, so the message shows under that field: an email or a phone number that is already
 * taken. Anything else stays a general message above the buttons. Used in: AgentFormModal.jsx (save onError).
 */
export const fieldOfServerError = (message) => {
  const text = String(message)
  if (/email/i.test(text) && /(already|exist|invitation)/i.test(text)) return 'email'
  if (/phone|mobile/i.test(text) && /(already|exist)/i.test(text)) return 'phone'
  return null
}

/**
 * Returns per-field error translation keys ({} when the form is valid).
 * `phoneCheck.onlyCountry`: the only country whose numbers are accepted (India for now). `phoneCheck.required`: the number must be given. `phoneCheck.changed` / `.country`: a typed or changed number is
 * checked against its country's rules.
 * Used in: AgentFormModal.jsx (onSubmit).
 */
export const validate = (form, phoneCheck) => {
  const errors = {}
  const name = form.name.trim()
  const email = form.email.trim()
  const phone = form.phone.trim()

  if (!name) errors.name = validationMessage.enterAgentName
  else if (name.length < LIMITS.nameMin || name.length > LIMITS.nameMax) errors.name = validationMessage.agentNameLength

  if (!email) errors.email = validationMessage.enterAgentEmail
  else if (email.length > LIMITS.emailMax || !EMAIL_REGEX.test(email)) errors.email = validationMessage.validEmail

  // A phone is optional when editing; one that was typed or changed must be a real number of the chosen country (an unchanged saved
  // number is not re-checked, so agents saved before this check can still be edited).
  if (!phone && phoneCheck.required) errors.phone = 'team.form.phoneRequired'
  else if (phone && phone.length > LIMITS.phoneMax) errors.phone = validationMessage.validPhone
  else if (phone && phoneCheck.changed && phoneCheck.onlyCountry && phoneCheck.country && phoneCheck.country !== phoneCheck.onlyCountry) errors.phone = 'team.form.phoneIndiaOnly'
  else if (phone && phoneCheck.changed && phoneCheck.country && !isValidPhone(phone, phoneCheck.country)) errors.phone = 'contacts.phoneInvalid'

  // Empty is fine (the workspace limit applies); otherwise a whole number in the server's range.
  const maxActive = form.maxActive.trim()
  if (maxActive && !(Number.isInteger(Number(maxActive)) && Number(maxActive) >= ACTIVE_MIN && Number(maxActive) <= ACTIVE_MAX)) {
    errors.maxActive = 'team.form.maxActiveInvalid'
  }
  return errors
}

