// Translation keys of the sign-in screen texts, per role (heading, hint, side-panel bullets) and its fixed messages.
// The texts themselves are in locales/en.json and locales/hi.json under "auth".
// Imported by: pages/auth/signIn/* (SignIn, RoleToggle, LoginForm, loginApi) and layouts/ShowcasePanel.jsx.
import { BarChart3, CircleCheck, Eye, Inbox, Lock, ShieldCheck, Users, Zap } from 'lucide-react'

// The two roles of the sign-in toggle. `id` equals the account role the server stores (routes/url.js ADMIN_ROLE / AGENT_ROLE).
// Used in: pages/auth/signIn/RoleToggle.jsx.
export const SIGN_IN_ROLES = [
  { id: 'admin', label: 'roles.admin', icon: ShieldCheck },
  { id: 'agent', label: 'roles.agent', icon: Inbox },
]

// Per-role copy: form heading and hint, email placeholder and the three bullets of the dark side panel.
// Used in: pages/auth/signIn/SignIn.jsx (heading), LoginForm.jsx (placeholder), layouts/ShowcasePanel.jsx (bullets).
export const ROLE_COPY = {
  admin: {
    title: 'auth.admin.title',
    subtitle: 'auth.admin.subtitle',
    placeholder: 'admin@example.com',
    bullets: [
      { icon: Users, text: 'auth.admin.bullet1' },
      { icon: BarChart3, text: 'auth.admin.bullet2' },
      { icon: Lock, text: 'auth.admin.bullet3' },
    ],
  },
  customer: {
    title: 'auth.customer.title',
    subtitle: 'auth.customer.subtitle',
    placeholder: 'you@company.com',
    bullets: [
      { icon: Eye, text: 'auth.customer.bullet1' },
      { icon: BarChart3, text: 'auth.customer.bullet2' },
      { icon: Lock, text: 'auth.customer.bullet3' },
    ],
  },
  agent: {
    title: 'auth.agent.title',
    subtitle: 'auth.agent.subtitle',
    placeholder: 'agent@example.com',
    bullets: [
      { icon: Inbox, text: 'auth.agent.bullet1' },
      { icon: Zap, text: 'auth.agent.bullet2' },
      { icon: CircleCheck, text: 'auth.agent.bullet3' },
    ],
  },
}

// Used in: pages/auth/customerLogin/CustomerLogin.jsx (ROLE_COPY.customer: placeholder and the side-panel points).

// Fixed messages. `invalidCredentials` is deliberately the same for a wrong email and a wrong password.
// Used in: pages/auth/signIn/loginApi.js, LoginForm.jsx.
export const AUTH_MESSAGES = {
  invalidCredentials: 'auth.invalidCredentials',
}
