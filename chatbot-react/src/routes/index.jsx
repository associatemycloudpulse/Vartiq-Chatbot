// Full route tree: the public website (no sign-in or dashboard links) and the separate dashboard portal at `/dashboard`
// (Admin / Agent sign-in for visitors, the dashboard for signed-in staff).
// Imported by: App.jsx.
import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import LazyLoader from 'components/shared/Loader/LazyLoader'
import { AdminOnly, CustomerRoute, GuestRoute, ProtectedRoute, StaffOnly, StartPage } from './protectedRoute'
import { DEMO_ROLE, urls } from './url'

// Layouts load on demand too, so a visitor on the public site does not download the dashboard shell (and vice versa).
const AuthLayout = lazy(() => import('layouts/AuthLayout'))
const AdminLayout = lazy(() => import('layouts/AdminLayout'))
const PublicLayout = lazy(() => import('layouts/PublicLayout'))

const Home = lazy(() => import('pages/home/Home'))
const Features = lazy(() => import('pages/features/Features'))
const Solutions = lazy(() => import('pages/solutions/Solutions'))
const Pricing = lazy(() => import('pages/pricing/Pricing'))
const ContactUs = lazy(() => import('pages/contactUs/ContactUs'))
const HelpCenter = lazy(() => import('pages/helpCenter/HelpCenter'))
const Article = lazy(() => import('pages/helpCenter/article/Article'))
const Legal = lazy(() => import('pages/legal/Legal'))

const SignIn = lazy(() => import('pages/auth/signIn/SignIn'))
const ForgotPassword = lazy(() => import('pages/auth/forgotPassword/ForgotPassword'))
const CustomerLogin = lazy(() => import('pages/auth/customerLogin/CustomerLogin'))
const CustomerLayout = lazy(() => import('layouts/CustomerLayout'))
const CustomerDashboard = lazy(() => import('pages/customer/CustomerDashboard'))
const CustomerInbox = lazy(() => import('pages/customer/CustomerInbox'))
const CustomerInsights = lazy(() => import('pages/customer/CustomerInsights'))
const CustomerProfile = lazy(() => import('pages/customer/CustomerProfile'))
const AcceptInvitation = lazy(() => import('pages/auth/acceptInvitation/AcceptInvitation'))
const Logout = lazy(() => import('pages/logout/Logout'))

const Dashboard = lazy(() => import('pages/admin/dashboard/Dashboard'))
const Inbox = lazy(() => import('pages/admin/inbox/Conversations'))
const Settings = lazy(() => import('pages/admin/settings/Settings'))
const Profile = lazy(() => import('pages/admin/profile/Profile'))
const Contacts = lazy(() => import('pages/admin/contacts/Contacts'))
const Campaigns = lazy(() => import('pages/admin/campaigns/Campaigns'))
const CampaignDetail = lazy(() => import('pages/admin/campaigns/CampaignDetail'))
const CampaignReports = lazy(() => import('pages/admin/campaigns/CampaignReports'))
const DemoRequests = lazy(() => import('pages/admin/demoRequests/DemoRequests'))
const ActivityLog = lazy(() => import('pages/admin/activityLog/ActivityLog'))
const Reports = lazy(() => import('pages/admin/reports/Reports'))
const HelpCenterAdmin = lazy(() => import('pages/admin/helpCenterAdmin/HelpCenterAdmin'))
const Team = lazy(() => import('pages/admin/team/Team'))
const RolesPermissions = lazy(() => import('pages/admin/roles/RolesPermissions'))

const NotFoundRoute = lazy(() => import('components/notFound/NotFoundRoute'))

const withSuspense = (element) => <Suspense fallback={<LazyLoader />}>{element}</Suspense>

/**
 * `/` is the public homepage and works the same signed in or out. The dashboard is a separate area that nothing on the website links
 * to: people type `/dashboard`, which shows the staff sign-in to a visitor and the dashboard to signed-in staff (direct
 * page: `/dashboard/login`; the old `/admin/login`, `/agent/login` and `/dashboard/{admin,agent}/login` redirect there). There is no sign-up page. The API repeats every role check, so these routes only
 * decide what to render.
 */
export const ChatbotRoutes = () => {
  return (
    <Routes>
      {/* Forgot password. */}
      <Route
        element={
          <GuestRoute>
            {withSuspense(<AuthLayout />)}
          </GuestRoute>
        }
      >
        <Route path={urls.forgotPassword} element={withSuspense(<ForgotPassword />)} />
        <Route path={urls.acceptInvitation} element={withSuspense(<AcceptInvitation />)} />
      </Route>

      {/* The one staff sign-in (admins and agents). Outside ProtectedRoute, so a guest can open it. */}
      <Route
        element={
          <GuestRoute>
            {withSuspense(<AuthLayout />)}
          </GuestRoute>
        }
      >
        <Route path={urls.staffLogin} element={withSuspense(<SignIn />)} />
      </Route>

      {/* The customer (approved demo) sign-in, opened from the public website: its own page, never connected to the staff dashboard.
          Only a signed-in customer is sent on; a signed-in admin / agent still sees this page instead of being thrown into the dashboard. */}
      <Route
        element={
          <GuestRoute onlyRole={DEMO_ROLE}>
            {withSuspense(<AuthLayout />)}
          </GuestRoute>
        }
      >
        <Route path={urls.customerLogin} element={withSuspense(<CustomerLogin />)} />
      </Route>

      <Route path={urls.legacySignIn} element={<Navigate to={urls.loginOptions} replace />} />
      <Route path={urls.legacyLoginOptions} element={<Navigate to={urls.loginOptions} replace />} />
      {/* Every older staff sign-in address (also in invitation emails already sent) goes to the one staff sign-in. */}
      {[urls.legacyDashboardLogin, urls.legacyAdminLogin, urls.legacyAgentLogin, urls.legacyDashboardAdminLogin, urls.legacyDashboardAgentLogin].map((path) => (
        <Route key={path} path={path} element={<Navigate to={urls.staffLogin} replace />} />
      ))}

      <Route path={urls.logout} element={withSuspense(<Logout />)} />

      {/* CUSTOMER DASHBOARD — approved demo accounts only: read-only sample data, none of the real admin / agent pages or data */}
      <Route
        element={
          <CustomerRoute>
            {withSuspense(<CustomerLayout />)}
          </CustomerRoute>
        }
      >
        <Route path={urls.customerDashboard} element={withSuspense(<CustomerDashboard />)} />
        <Route path={urls.customerInbox} element={withSuspense(<CustomerInbox />)} />
        <Route path={urls.customerInsights} element={withSuspense(<CustomerInsights />)} />
        <Route path={urls.customerProfile} element={withSuspense(<CustomerProfile />)} />
        <Route path="/customer" element={<Navigate to={urls.customerDashboard} replace />} />
        <Route path="/customer/*" element={<Navigate to={urls.customerDashboard} replace />} />
      </Route>

      {/* DASHBOARD — everything under /dashboard requires a signed-in admin or agent. A visitor who opens /dashboard sees the
          staff sign-in there; any other dashboard URL sends them to /dashboard. */}
      <Route
        element={
          <ProtectedRoute
            guestPortal={withSuspense(<AuthLayout><SignIn /></AuthLayout>)}
          >
            {withSuspense(<AdminLayout />)}
          </ProtectedRoute>
        }
      >
        {/* /dashboard itself: staff are sent on to their own area (the sign-in for visitors is shown by ProtectedRoute) */}
        <Route path={urls.loginOptions} element={<StartPage />} />

        {/* ADMIN AREA — /dashboard/admin/*: admins only */}
        <Route path={urls.admin}>
          <Route index element={<AdminOnly>{withSuspense(<Dashboard />)}</AdminOnly>} />
          <Route path="inbox" element={<AdminOnly>{withSuspense(<Inbox />)}</AdminOnly>} />
          <Route path="contacts" element={<AdminOnly>{withSuspense(<Contacts />)}</AdminOnly>} />
          <Route path="campaigns" element={<AdminOnly>{withSuspense(<Campaigns />)}</AdminOnly>} />
          <Route path="campaigns/reports" element={<AdminOnly>{withSuspense(<CampaignReports />)}</AdminOnly>} />
          <Route path="campaigns/:id" element={<AdminOnly>{withSuspense(<CampaignDetail />)}</AdminOnly>} />
          <Route path="demo-requests" element={<AdminOnly>{withSuspense(<DemoRequests />)}</AdminOnly>} />
          <Route path="activity-log" element={<AdminOnly>{withSuspense(<ActivityLog />)}</AdminOnly>} />
          <Route path="reports" element={<AdminOnly>{withSuspense(<Reports />)}</AdminOnly>} />
          <Route path="help-center" element={<AdminOnly>{withSuspense(<HelpCenterAdmin />)}</AdminOnly>} />
          <Route path="team" element={<AdminOnly>{withSuspense(<Team />)}</AdminOnly>} />
          <Route path="roles" element={<AdminOnly>{withSuspense(<RolesPermissions />)}</AdminOnly>} />
          <Route path="settings" element={<AdminOnly>{withSuspense(<Settings />)}</AdminOnly>} />
          <Route path="profile" element={<AdminOnly>{withSuspense(<Profile />)}</AdminOnly>} />
          <Route path="*" element={<AdminOnly><Navigate to={urls.dashboard} replace /></AdminOnly>} />
        </Route>

        {/* AGENT AREA — /dashboard/agent/*: the inbox and the agent's own profile (an admin may open it too: "view as agent") */}
        <Route path={urls.agent}>
          <Route path="inbox" element={<StaffOnly>{withSuspense(<Inbox />)}</StaffOnly>} />
          <Route path="profile" element={<StaffOnly>{withSuspense(<Profile />)}</StaffOnly>} />
          <Route path="*" element={<StaffOnly><Navigate to={urls.agentInbox} replace /></StaffOnly>} />
        </Route>

        {/* Any other /dashboard/... address: the user's own start page */}
        <Route path="/dashboard/*" element={<StartPage />} />
      </Route>

      <Route path={`${urls.legacyApp}/*`} element={<Navigate to={urls.dashboard} replace />} />

      {/* PUBLIC WEBSITE – homepage at `/`, plus marketing/legal pages. Independent of the dashboard: no session check, no redirect. */}
      <Route element={withSuspense(<PublicLayout />)}>
        <Route index element={withSuspense(<Home />)} />
        <Route path="features" element={withSuspense(<Features />)} />
        <Route path="solutions" element={withSuspense(<Solutions />)} />
        <Route path="pricing" element={withSuspense(<Pricing />)} />
        <Route path="contact-us" element={withSuspense(<ContactUs />)} />
        <Route path="help-center" element={withSuspense(<HelpCenter />)} />
        <Route path="help-center/:slug" element={withSuspense(<Article />)} />
        <Route path="privacy-policy" element={withSuspense(<Legal page="privacy-policy" />)} />
        <Route path="terms-of-service" element={withSuspense(<Legal page="terms-of-service" />)} />
        <Route path="*" element={withSuspense(<NotFoundRoute />)} />
      </Route>
    </Routes>
  )
}
