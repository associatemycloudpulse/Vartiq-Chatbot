# 16 — Agent Dashboard Permissions / Role-based Access (Doc §14) — VERIFY + tests

**Tumhare liye:** Server par `authorize(permission)` aur client par `AdminOnly` / `StaffOnly` guards already hain.
Is step me naye routes (activate, sessions, refresh, logout) ko bhi is jaal me laana hai, aur ek matrix test banana hai jo har admin
route par agent token se 403 check kare.

===== PROMPT START =====

You are working in the Vartiq repo (chatbot-ai). chatbot-server: tests `npm test` (fixtures fx.tokens.admin / agentA / agentB / inactiveAgent in tests/helpers/testServer.js). chatbot-react: `npm test` (vitest + jsdom), `npm run lint`, `npm run build`. Roles and permissions: helpers/constant.js (permission, rolePermissions, staffRoles); middleware/requireRole.js (authorize, hasPermission); client guards in src/routes/protectedRoute.jsx (ProtectedRoute, StaffOnly, AdminOnly) used in src/routes/index.jsx.

RULES
1. VERIFY first. Change code only to close a real gap, and explain it.
2. Read the files named below first; list files you will change; then proceed.
3. Match the existing style; table-driven tests are fine.
4. Run server `npm test` and client test/lint/build; all pass.
5. Finish with: the access matrix, changed files, diff, results.

SERVER:
1. List every route under routes/ with its guard (public / verifyToken / authorize(permission)). Flag any route that changes data without a guard (except the intended public ones: login, refresh, logout, forgot/verify/reset password, invitations/*, widget/*, webhooks/*, marketing public forms).
2. Confirm rolePermissions[agent] contains only inbox (conversation*), quickReplyView, teamView, profileManage (and anything else you find — report it).
3. Add a table-driven test to tests/roleAccess.test.js: for every /v1/team/agents* route (list, get, create, update, send-code, deactivate, activate, delete, sessions list, session revoke, revoke-all), /v1/team/invite, /v1/team/remove, and the workspace/settings, campaign, report and audit-log admin routes: agent token → 403, no token → 401, admin token → not 401/403. Use real ids from fixtures.
4. Socket: an agent cannot run an AGENT_ACTIONS entry whose permission they lack; add a test if none exists.

CLIENT:
5. src/routes/index.jsx: every admin page except the inbox is wrapped in AdminOnly; list any page that is not.
6. src/components/sidebar/AppSidebar.jsx hides admin links for agents.
7. Direct URL: an agent opening /admin/team, /admin/settings, /admin/reports lands on the inbox. Add a vitest that renders AdminOnly / StaffOnly with a mocked store (agent / admin / demo) inside a MemoryRouter and checks the redirect. If rendering routes is not possible in this setup, explain why and give the manual steps instead.

OUTPUT: a matrix (route or page × admin / agent / guest → expected → test that proves it).

===== PROMPT END =====

## Tumhara manual check
- [ ] Agent login → sidebar me sirf Inbox (+ Profile) dikhe, Team / Settings / Reports nahi
- [ ] Agent browser ke URL me `/admin/team` type kare → inbox par redirect
- [ ] Postman: agent cookie / token se `GET /v1/team/agents` → 403

## Commit
`git commit -am "test(auth): role access matrix for admin routes and admin-only pages"`
