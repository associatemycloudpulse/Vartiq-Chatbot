// Single source of all app URL paths. Two separate areas: the public website (/…) and the dashboard (everything under /dashboard):
//   /dashboard                    entry: the staff sign-in for a visitor, the user's own start page when signed in
//   /dashboard/login              the one staff sign-in (admins and agents); the old admin / agent sign-in addresses redirect here
//   /dashboard/admin              admin panel (+ /dashboard/admin/<page>)
//   /dashboard/agent/inbox        agent inbox (the agent's only area)
// Imported by: main.jsx, routes/index.jsx, routes/protectedRoute.jsx and many pages/components.

/**
 * Map of route names to URL paths, used for <Route path>, <Link to> and navigate().
 */
export const urls = {
  // Public website
  home: '/',
  features: '/features',
  solutions: '/solutions',
  pricing: '/pricing',
  contactUs: '/contact-us',
  helpCenter: '/help-center',
  privacyPolicy: '/privacy-policy',
  termsOfService: '/terms-of-service',

  // Auth
  // The dashboard entry. A visitor who is not signed in sees the staff sign-in there, and nothing on the public website
  // links to it (people type the address); signed-in staff are sent on to their own start page. See routes/protectedRoute.jsx.
  loginOptions: '/dashboard',
  staffLogin: '/login', // the one sign-in of superadmins, admins and agents: the server decides the role, the client only follows it
  forgotPassword: '/forgot-password',
  customerLogin: '/customer/login', // sign-in of approved demo (customer) accounts: its own page, never the staff sign-in
  acceptInvitation: '/accept-invitation', // the link in an agent invitation email
  logout: '/logout',

  // Customer dashboard (approved demo accounts only; behind CustomerRoute + CustomerLayout): read-only sample data
  customerDashboard: '/customer/dashboard',
  customerInbox: '/customer/inbox',
  customerInsights: '/customer/insights',
  customerProfile: '/customer/profile',

  // Admin panel (behind ProtectedRoute + AdminLayout, admins only). `dashboard` is the admin panel's home page.
  admin: '/dashboard/admin',
  dashboard: '/dashboard/admin',
  inbox: '/dashboard/admin/inbox',
  conversations: '/dashboard/admin/inbox', // alias – prefer urls.inbox
  contacts: '/dashboard/admin/contacts',
  campaigns: '/dashboard/admin/campaigns',
  campaignReports: '/dashboard/admin/campaigns/reports',
  demoRequests: '/dashboard/admin/demo-requests',
  activityLog: '/dashboard/admin/activity-log',
  reports: '/dashboard/admin/reports',
  helpCenterAdmin: '/dashboard/admin/help-center',
  team: '/dashboard/admin/team',
  roles: '/dashboard/admin/roles',
  settings: '/dashboard/admin/settings',
  profile: '/dashboard/admin/profile',

  // Agent area (behind ProtectedRoute + AdminLayout): the inbox and the agent's own profile, nothing else
  agent: '/dashboard/agent',
  agentInbox: '/dashboard/agent/inbox',
  agentProfile: '/dashboard/agent/profile',

  // Legacy paths (redirect only)
  legacySignIn: '/sign-in',
  legacyLoginOptions: '/login-options',
  legacyAdminLogin: '/admin/login', // the old sign-in addresses (also in invitation emails already sent)
  legacyAgentLogin: '/agent/login',
  legacyDashboardLogin: '/dashboard/login', // the old staff sign-in address: redirects to /login
  legacyDashboardAdminLogin: '/dashboard/admin/login',
  legacyDashboardAgentLogin: '/dashboard/agent/login', // the link in agent invitation emails (the server writes it)
  legacyApp: '/app',
}

/**
 * Browser-tab title of each page: path → `pageTitle.*` translation key (locales/en.json).
 * Used in: this file (pageTitleKey).
 */
const PAGE_TITLES = {
  [urls.features]: 'pageTitle.features',
  [urls.solutions]: 'pageTitle.solutions',
  [urls.pricing]: 'pageTitle.pricing',
  [urls.contactUs]: 'pageTitle.contactUs',
  [urls.helpCenter]: 'pageTitle.helpCenter',
  [urls.privacyPolicy]: 'pageTitle.privacyPolicy',
  [urls.termsOfService]: 'pageTitle.terms',
  [urls.staffLogin]: 'pageTitle.staffLogin',
  [urls.forgotPassword]: 'pageTitle.forgotPassword',
  [urls.customerLogin]: 'pageTitle.customerLogin',
  [urls.customerDashboard]: 'pageTitle.customerDashboard',
  [urls.customerInbox]: 'pageTitle.customerInbox',
  [urls.customerInsights]: 'pageTitle.customerInsights',
  [urls.customerProfile]: 'pageTitle.customerProfile',
  [urls.acceptInvitation]: 'pageTitle.acceptInvitation',
  [urls.loginOptions]: 'pageTitle.login',
  [urls.dashboard]: 'pageTitle.dashboard',
  [urls.inbox]: 'pageTitle.inbox',
  [urls.agentInbox]: 'pageTitle.inbox',
  [urls.agentProfile]: 'pageTitle.profile',
  [urls.contacts]: 'pageTitle.contacts',
  [urls.campaigns]: 'pageTitle.campaigns',
  [urls.campaignReports]: 'pageTitle.campaignReports',
  [urls.demoRequests]: 'pageTitle.demoRequests',
  [urls.activityLog]: 'pageTitle.activityLog',
  [urls.reports]: 'pageTitle.insights',
  [urls.helpCenterAdmin]: 'pageTitle.helpCenter',
  [urls.team]: 'pageTitle.agents',
  [urls.roles]: 'pageTitle.roles',
  [urls.settings]: 'pageTitle.settings',
  [urls.profile]: 'pageTitle.profile',
}

/**
 * Title key for `pathname`, or null for the homepage and unknown pages (they show the plain app title). A page that is
 * not listed takes its parent's title, so /admin/campaigns/:id reads "Campaigns" and a help-center article "Help center".
 * Used in: App.jsx (useDocumentTitle).
 */
export const pageTitleKey = (pathname) => {
  for (let path = pathname.replace(/\/+$/, ''); path; path = path.slice(0, path.lastIndexOf('/'))) {
    if (PAGE_TITLES[path]) return PAGE_TITLES[path]
  }
  return null
}

/**
 * True for dashboard pages (everything under /dashboard/admin and /dashboard/agent, but not the sign-in page or its old addresses), where the tab
 * title carries the unread count. Used in: App.jsx (useDocumentTitle).
 */
export const isPanelPath = (pathname) =>
  [urls.admin, urls.agent].some((area) => pathname === area || pathname.startsWith(`${area}/`)) &&
  pathname !== urls.staffLogin &&
  pathname !== urls.legacyDashboardLogin &&
  pathname !== urls.legacyDashboardAdminLogin &&
  pathname !== urls.legacyDashboardAgentLogin

/** Platform owner role (must match backend constant.role.superAdmin): everything an admin has, plus Roles & Permissions for admins. */
export const SUPER_ADMIN_ROLE = 'superadmin'

/** Workspace administrator role (must match backend constant.role.admin). */
export const ADMIN_ROLE = 'admin'

/** Inbox teammate role (must match backend constant.role.agent). */
export const AGENT_ROLE = 'agent'

/** Approved demo account = the customer role (must match backend constant.role.demo): signs in at /customer/login for a limited time and sees only the customer dashboard (sample data). */
export const DEMO_ROLE = 'demo'

/** Roles allowed into the inbox (must match backend constant.staffRoles). */
export const STAFF_ROLES = ['superadmin', 'admin', 'agent']

/** Roles that may have a session at all (must match backend constant.loginRoles): staff plus the customer. */
export const LOGIN_ROLES = ['superadmin', 'admin', 'agent', 'demo']

/** Old public-account role (must match backend constant.role.user). There is no user sign-in any more; only legacy accounts have it. */
export const USER_ROLE = 'user'

/** Older capitalised roles mapped to their own lowercase role (must match backend constant.legacyRole). */
const LEGACY_ROLES = { Administrator: 'admin', Agent: AGENT_ROLE, User: USER_ROLE }

/**
 * True for the roles that use the admin panel: admin and superadmin.
 * Used in: routes/protectedRoute.jsx (AdminOnly), the sidebar, profile pages and SignIn.
 */
export const isAdminRole = (role) => [ADMIN_ROLE, SUPER_ADMIN_ROLE].includes(normalizeRole(role))

/**
 * Maps a stored or older role string to admin, agent or user. Legacy "Agent" becomes agent, never admin.
 * Current lowercase roles are returned unchanged.
 */
export const normalizeRole = (role) => LEGACY_ROLES[role] ?? role

/**
 * Start page for a signed-in account: admin → admin panel (/dashboard/admin), agent → agent inbox (/dashboard/agent/inbox), demo (customer) → the customer dashboard. A session without a
 * known role cannot use any page, so it is signed out (never sent to a page that would redirect it back).
 * Used in: routes/protectedRoute.jsx (guards), pages/auth/signIn/SignIn.jsx (after sign-in),
 * components/sidebar/AppSidebar.jsx (brand link).
 */
export const homeFor = (user) => {
  const role = normalizeRole(user?.role)
  if (role === ADMIN_ROLE || role === SUPER_ADMIN_ROLE) return urls.dashboard
  if (role === AGENT_ROLE) return urls.agentInbox
  if (role === DEMO_ROLE) return urls.customerDashboard
  return urls.logout
}

/**
 * Sign-in page of staff: the same one for admins and agents (/dashboard/login).
 * Used in: this file (loginFor).
 */
export const staffLoginFor = () => urls.staffLogin

/**
 * The sign-in page of a role: admin and agent → /dashboard/login, customer (demo) → /customer/login, anyone else → the dashboard entry.
 * Staff and customers never share a door.
 * Used in: main.jsx (session expiry), pages/logout/Logout.jsx.
 */
export const loginFor = (role) => {
  const normalized = normalizeRole(role)
  if (normalized === DEMO_ROLE) return urls.customerLogin
  if (STAFF_ROLES.includes(normalized)) return staffLoginFor()
  return urls.loginOptions
}

/**
 * The inbox page of a staff account: agent → /dashboard/agent/inbox, admin → /dashboard/admin/inbox.
 * Used in: layouts/AdminLayout.jsx (opening a conversation from a desktop notification).
 */
export const inboxFor = (user) => (normalizeRole(user?.role) === AGENT_ROLE ? urls.agentInbox : urls.inbox)

/**
 * The profile page of a staff account: agent → /dashboard/agent/profile, admin → /dashboard/admin/profile.
 * Used in: components/admin/ProfileMenu.jsx.
 */
export const profileFor = (user) => (normalizeRole(user?.role) === AGENT_ROLE ? urls.agentProfile : urls.profile)
