# 13 — Logout & Session Management (Doc §11)

**Tumhare liye:**
- Logout ab sirf cookie nahi hatayega — server par us device ka session **revoke** karega, aur socket bhi band karega
- Password change: baaki saare devices logout, current device bacha rahega
- Password reset: saare devices logout
- Admin kisi agent ke sessions dekh sakega, ek-ek ya sab revoke kar sakega (UI Step 15 me)

===== PROMPT START =====

You are working in the Vartiq repo (chatbot-ai). chatbot-server: Express 5, ES modules, Mongoose 8; tests `npm test`. chatbot-react: `npm test`, `npm run lint`, `npm run build`. Existing: models/session.model.js; services/sessionService.js (startSession, accessTokenFor, findUsableSession, revokeSession, revokeUserSessions, refresh); helpers/authCookie.js (readRefreshCookie, clearAllAuthCookies); socket/index.js (disconnectSession, disconnectUser); verifyToken sets req.sessionId; src/services/authRefresh.js (cancelRefresh) on the client.

RULES
1. Do only what this prompt asks.
2. Read the files named below first; list files you will change; then proceed.
3. Match the existing style (JSDoc "Used in:", authorize(permission.teamManage) for admin routes, yupValidator for params, preventDuplicateSubmit on writes, audit via auditService, i18n keys).
4. Never return token hashes; show IPs and devices only to admins.
5. Add tests; run server `npm test` and client test/lint/build. All pass.
6. If the code does not match this prompt, STOP and report.
7. Finish with: changed files, full diff, results.

GOAL: logout ends exactly this device's session; password change/reset end the other sessions; the admin can see and end an agent's sessions.

READ FIRST: controllers/authController.js, routes/auth/authRouter.js, services/sessionService.js, services/profileService.js, controllers/profileController.js, services/authService.js (resetPassword), routes/team/teamRouter.js, controllers/teamController.js, services/teamService.js, validations/schemas.js (agentId), socket/index.js exports; client src/pages/logout/Logout.jsx, src/store/thunks/authThunk.js, src/store/thunks/teamThunk.js, src/services/apiPath.js, src/services/socket.js, src/services/authRefresh.js.

SERVER:
1. POST /v1/auth/logout must work even when the access token has expired. Remove verifyToken from this route. In the controller find the session from (a) the access token's sid — jwt.verify with ignoreExpiration: true (signature still checked) — or else (b) the refresh cookie hash. If found: revokeSession(sid, 'logout') and disconnectSession(sid). Always clearAllAuthCookies and answer 200. Keep csrfGuard and add refreshLimiter (NOT authLimiter — sign-outs must never use up the sign-in budget).
2. services/profileService.js changePassword: after saving, revokeUserSessions(userId, 'password_changed', { exceptSid: currentSessionId }) and disconnectSession for each revoked id. The current device stays signed in.
3. services/authService.js resetPassword (code flow): revokeUserSessions(userId, 'password_reset') and disconnectUser(userId).
4. Admin APIs in routes/team/teamRouter.js — authorize(permission.teamManage), validate :id and :sessionId as ObjectIds:
   - GET /v1/team/agents/:id/sessions → usable sessions only: [{ id, createdAt, lastUsedAt, expiresAt, ip, device }]. `device` = a short "Browser on OS" label made from userAgent with a small regex helper (no new dependency). Never hashes.
   - POST /v1/team/agents/:id/sessions/:sessionId/revoke → revokeSession(sessionId, 'admin') + disconnectSession; 404 'team.session_not_found' if the session is not this agent's.
   - POST /v1/team/agents/:id/sessions/revoke-all → revokeUserSessions(id, 'admin') + disconnectUser.
   - audit 'agent.session_revoked' / 'agent.sessions_revoked' (counts only).

CLIENT:
5. Logout flow (Logout.jsx / logoutUser): call disconnectAgentSocket() and cancelRefresh() before navigating; Redux auth is cleared as today (authSlice logout). A logout request that fails still clears local state.
6. teamThunk + apiPath: fetchAgentSessions(id), revokeAgentSession({ id, sessionId }), revokeAllAgentSessions(id). No UI yet (step 15).

TESTS: tests/logoutSessions.test.js
- logout → the old access token is 401, the old refresh token is 401, both cookies cleared in Set-Cookie, that session's socket disconnected; the same user's other session still works.
- logout with only the refresh cookie (expired access token) still revokes the session.
- login twice → admin lists 2 sessions without any hash; revoke one → that one 401 and its socket closed, the other OK; revoke-all → both 401.
- agent token on these admin routes → 403; another agent's session id → 404.
- change password → the other session 401, the current session OK.
- reset password with code → all sessions 401.

===== PROMPT END =====

## Tumhara manual check
- [ ] Chrome + Edge (ya Incognito) dono me same agent login
- [ ] Chrome me Logout → Chrome sign-in page par; **Edge ka inbox chalta rahe**
- [ ] Postman: Chrome wali purani cookie se `GET /v1/auth/me` → 401
- [ ] Edge me Profile → Change password → dusre browser ka session logout, Edge chalta rahe
- [ ] Postman (admin): `GET /v1/team/agents/<id>/sessions` → list, koi hash nahi

## Commit
chatbot-server: `git commit -am "feat(auth): logout revokes the session; admin can list and revoke agent sessions"`
chatbot-react: `git commit -am "feat(auth): logout disconnects socket and stops refresh timer"`
