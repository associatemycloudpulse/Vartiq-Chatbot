// Translation keys of the sign-in screen texts, per portal (heading, hint, side-panel bullets) and its fixed messages.
// The texts themselves are in locales/en.json under "auth". Two portals: 'staff' (admins and agents share one sign-in, the server
// decides the role) and 'customer' (approved demo accounts).
// Imported by: pages/auth/signIn/* (SignIn, LoginForm, loginApi), pages/auth/customerLogin and layouts/ShowcasePanel.jsx.
import { BarChart3, Eye, Inbox, Lock, Users } from 'lucide-react'

// Per-portal copy: form heading and hint, email placeholder and the three bullets of the dark side panel.
// Used in: pages/auth/signIn/SignIn.jsx (heading), LoginForm.jsx (placeholder), layouts/ShowcasePanel.jsx (bullets).
export const ROLE_COPY = {
  staff: {
    title: 'auth.staff.title',
    subtitle: 'auth.staff.subtitle',
    placeholder: 'you@company.com',
    bullets: [
      { icon: Inbox, text: 'auth.staff.bullet1' },
      { icon: Users, text: 'auth.staff.bullet2' },
      { icon: Lock, text: 'auth.staff.bullet3' },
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
}

// Used in: pages/auth/customerLogin/CustomerLogin.jsx (ROLE_COPY.customer: placeholder and the side-panel points).

// Fixed messages. `invalidCredentials` is deliberately the same for a wrong email and a wrong password.
// Used in: pages/auth/signIn/loginApi.js, LoginForm.jsx.
export const AUTH_MESSAGES = {
  invalidCredentials: 'auth.invalidCredentials',
}
