// Tests for the role helpers in routes/url.js: where each kind of account starts, and that a demo account is not staff.
// Run with `npm test`.
import { describe, expect, test } from 'vitest'
import { DEMO_ROLE, LOGIN_ROLES, STAFF_ROLES, homeFor, inboxFor, isPanelPath, loginFor, normalizeRole, profileFor, urls } from './url'

describe('homeFor', () => {
  test('sends each role to its own start page', () => {
    expect(homeFor({ role: 'admin' })).toBe(urls.dashboard)
    expect(homeFor({ role: 'agent' })).toBe(urls.agentInbox)
    expect(homeFor({ role: DEMO_ROLE })).toBe(urls.customerDashboard)
  })

  test('signs out an unknown or missing role instead of sending it to a page that would bounce it back', () => {
    expect(homeFor({ role: 'user' })).toBe(urls.logout)
    expect(homeFor({ role: 'superuser' })).toBe(urls.logout)
    expect(homeFor(null)).toBe(urls.logout)
  })

  test('a legacy capitalised agent stays an agent', () => {
    expect(normalizeRole('Agent')).toBe('agent')
    expect(homeFor({ role: 'Agent' })).toBe(urls.agentInbox)
  })
})

describe('role lists', () => {
  test('a demo account may sign in but is not staff', () => {
    expect(LOGIN_ROLES).toContain(DEMO_ROLE)
    expect(STAFF_ROLES).not.toContain(DEMO_ROLE)
    expect(STAFF_ROLES.every((role) => LOGIN_ROLES.includes(role))).toBe(true)
  })
})

describe('loginFor', () => {
  test('admins and agents go back to the one staff sign-in, a customer to the customer sign-in, never the other way round', () => {
    expect(loginFor('admin')).toBe(urls.staffLogin)
    expect(loginFor('agent')).toBe(urls.staffLogin)
    expect(loginFor('Agent')).toBe(urls.staffLogin)
    expect(loginFor(DEMO_ROLE)).toBe(urls.customerLogin)
    expect(loginFor('user')).toBe(urls.loginOptions)
    expect(loginFor(undefined)).toBe(urls.loginOptions)
  })
})

describe('old staff sign-in addresses', () => {
  test('are all different from the one staff sign-in, so redirecting them to it can never loop', () => {
    const old = [urls.legacyAdminLogin, urls.legacyAgentLogin, urls.legacyDashboardAdminLogin, urls.legacyDashboardAgentLogin, urls.legacySignIn, urls.legacyLogin, urls.legacyLoginOptions]
    expect(old).not.toContain(urls.staffLogin)
    expect(old).toContain('/dashboard/agent/login') // the link in invitation emails already sent
  })
})

describe('dashboard URLs', () => {
  test('are the agreed addresses, all under /dashboard', () => {
    expect(urls.home).toBe('/')
    expect(urls.loginOptions).toBe('/dashboard')
    expect(urls.staffLogin).toBe('/dashboard/login')
    expect(urls.admin).toBe('/dashboard/admin')
    expect(urls.agentInbox).toBe('/dashboard/agent/inbox')
  })

  test('every admin page is under /dashboard/admin and every agent page under /dashboard/agent', () => {
    const adminPages = ['dashboard', 'inbox', 'contacts', 'campaigns', 'campaignReports', 'demoRequests', 'activityLog', 'reports', 'helpCenterAdmin', 'team', 'settings', 'profile']
    for (const name of adminPages) expect(urls[name].startsWith('/dashboard/admin')).toBe(true)
    expect(urls.agentProfile.startsWith('/dashboard/agent/')).toBe(true)
  })

  test('inbox and profile pages follow the role', () => {
    expect(inboxFor({ role: 'agent' })).toBe(urls.agentInbox)
    expect(inboxFor({ role: 'admin' })).toBe(urls.inbox)
    expect(profileFor({ role: 'agent' })).toBe(urls.agentProfile)
    expect(profileFor({ role: 'admin' })).toBe(urls.profile)
  })

  test('isPanelPath is true inside the dashboard areas only, not on the entry, the sign-in pages or the website', () => {
    expect(isPanelPath(urls.agentInbox)).toBe(true)
    expect(isPanelPath(urls.campaigns)).toBe(true)
    expect(isPanelPath(urls.loginOptions)).toBe(false)
    expect(isPanelPath(urls.staffLogin)).toBe(false)
    expect(isPanelPath(urls.legacyDashboardAdminLogin)).toBe(false)
    expect(isPanelPath(urls.legacyDashboardAgentLogin)).toBe(false)
    expect(isPanelPath('/features')).toBe(false)
  })
})
