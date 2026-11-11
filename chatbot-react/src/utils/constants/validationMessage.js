// Translation keys of the form validation errors shown under inputs (texts in locales/en.json and hi.json "validation").
// A form keeps the key in its errors state and renders it with t(), so the error follows a language switch.
// Imported by: auth pages, contact page and dashboard forms listed below.

/**
 * Map of validation message names to translation keys.
 * Used in: pages/auth/forgotPassword/ForgotPassword.jsx, pages/contactUs/ContactUs.jsx,
 * pages/admin/contacts/ContactFormModal.jsx, pages/admin/helpCenterAdmin/ArticleEditor.jsx, pages/admin/settings/*,
 * pages/admin/profile/*, pages/admin/team/AgentFormModal.jsx.
 */
export const validationMessage = Object.fromEntries(
  [
    'enterName',
    'enterEmail',
    'validEmail',
    'enterPassword',
    'enterNewPassword',
    'passwordMismatch',
    'enterCode',
    'validPassword',
    'enterCompany',
    'enterWorkspace',
    'acceptTerms',
    'enterMessage',
    'enterTitle',
    'enterBody',
    'bodyTooShort',
    'validUrl',
    // Team page (pages/admin/team/AgentFormModal.jsx): limits match chatbot-server helpers/validation.js createAgent.
    'enterAgentName',
    'agentNameLength',
    'enterAgentEmail',
    'validPhone',
  ].map((name) => [name, `validation.${name}`]),
)
