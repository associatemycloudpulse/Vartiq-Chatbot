// Regular expressions for form validation.
// Imported by: auth pages, contact page and dashboard forms listed below.

// Basic email format check. Used in: pages/auth/forgotPassword/ForgotPassword.jsx, pages/contactUs/ContactUs.jsx,
// pages/admin/contacts/ContactFormModal.jsx, pages/admin/settings/Settings.jsx.
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

// Strong password: 8 to 72 chars (bcrypt reads only the first 72 bytes) with upper, lower, number and special (!@#$%^&*). Used in: pages/auth/forgotPassword/ForgotPassword.jsx, pages/admin/profile/PasswordSection.jsx, pages/admin/team/AgentFormModal.jsx.
export const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*]).{8,72}$/

// Phone number: optional leading +, then 5–39 digits, spaces, dots, dashes or brackets. Used in: pages/admin/team/AgentFormModal.jsx.
export const PHONE_REGEX = /^\+?[\d\s().-]{5,39}$/

// 6-digit password-reset verification code. Used in: pages/auth/forgotPassword/ForgotPassword.jsx.
export const RESET_CODE_REGEX = /^\d{6}$/

