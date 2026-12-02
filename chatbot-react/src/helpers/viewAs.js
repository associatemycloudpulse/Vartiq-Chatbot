// The role the screen is built for: the signed-in user's own role. Read through one hook so the sidebar, the profile menu and the
// profile page agree; what a role may actually do is always decided by the server.
// Imported by: components/sidebar/AppSidebar.jsx, components/admin/ProfileMenu.jsx, pages/admin/profile/*.
import { useSelector } from 'react-redux'
import { normalizeRole } from 'routes/url'

/**
 * Returns { role }: the signed-in user's role ('admin', 'agent', ...).
 */
export const useViewRole = () => ({ role: normalizeRole(useSelector((store) => store.auth.user?.role)) })
