# 09 — Login creates a Session: Access token (15 min) + Refresh cookie (7 days) (Doc §9)

**Tumhare liye:** Ye sabse bada server change hai. Har login par:
- ek Session document banega
- browser ko **2 cookies** milengi: `chatbot_session` (access, 15 min) aur `chatbot_refresh` (7 din, sirf `/v1/auth` par jaati hai)
- access token me `sid` (session id) hoga, aur har request par session check hoga → revoke karte hi token turant dead

⚠️ **Is step ke baad local `chatbot-server/.env` me `JWT_ACCESS_EXPIRES_IN=1d` daal do**, aur Step 12 tak wahi rehne do.
Warna socket har 15 min me tumhe logout kar dega (Step 11 + 12 isko theek karenge).
⚠️ Deploy ke baad sabko ek baar dobara login karna padega (purane tokens me `sid` nahi hai). Ye expected hai.

===== PROMPT START =====

You are working in the Vartiq repo (chatbot-ai). chatbot-server: Express 5, ES modules, Mongoose 8, jsonwebtoken; tests `npm test` (node:test + supertest + mongodb-memory-server, fixtures in tests/helpers/testServer.js). models/session.model.js exists (Session: user, refreshTokenHash, previousRefreshTokenHash, rotatedAt, expiresAt TTL, revokedAt, revokedReason, userAgent, ip, lastUsedAt; statics hashToken/newToken; method isUsable).

RULES
1. Do only what this prompt asks. Do NOT change socket/index.js in this step and do not rename the `chatbot_session` cookie.
2. Read the files named below first; list every file you will change and why; then proceed.
3. Match the existing style: file header comment, JSDoc "Used in:", errors via helper.httpError, i18n keys in server locales/.
4. Tokens never go into a JSON body or a log. Only the SHA-256 of the refresh token is stored.
5. Update the tests this changes on purpose; everything else must stay green. Run `npm test`.
6. If the code does not match this prompt, STOP and report.
7. Finish with: changed files, full diff, test summary.

GOAL: every sign-in creates a Session. The browser gets a short access token bound to that session (cookie `chatbot_session`) and a refresh token (cookie `chatbot_refresh`). Every protected request checks the session, so a revoked session's access token is refused at once.

READ FIRST: helpers/helper.js (generateAuthToken), helpers/authCookie.js, middleware/verifyToken.js, services/authService.js, controllers/authController.js, services/profileService.js (changePassword), controllers/profileController.js, config/env.js, .env.example, models/session.model.js, tests/helpers/testServer.js, tests/cookieSession.test.js. Search the whole server for every call of generateAuthToken.

CHANGE:
1. config/env.js: `jwtAccessExpiresIn = process.env.JWT_ACCESS_EXPIRES_IN || '15m'`. Remove JWT_EXPIRES_IN if nothing else uses it (otherwise keep it and say where it is used). Update .env.example with both JWT_ACCESS_EXPIRES_IN and REFRESH_TOKEN_DAYS and a one-line explanation each.
2. New services/sessionService.js:
   - startSession(user, { ip, userAgent }) → refresh = Session.newToken(); create Session { user, refreshTokenHash: Session.hashToken(refresh), expiresAt: now + env.refreshTokenDays days, ip, userAgent (cut to 300) } → return { session, refreshToken: refresh }.
   - accessTokenFor(user, session) → jwt.sign({ id: user.id, sid: session.id }, env.jwtSecret, { expiresIn: env.jwtAccessExpiresIn }).
   - findUsableSession(sid, userId) → Session.findOne({ _id: sid, user: userId, revokedAt: null, expiresAt: { $gt: new Date() } }).
   - revokeSession(sid, reason) and revokeUserSessions(userId, reason, { exceptSid } = {}) → set revokedAt + revokedReason on usable sessions; return the revoked ids.
3. helpers/helper.js generateAuthToken(user, sessionId): signs { id, sid } with env.jwtAccessExpiresIn. A missing sessionId throws (programming error).
4. helpers/authCookie.js: keep AUTH_COOKIE = 'chatbot_session' (access token). Add REFRESH_COOKIE = 'chatbot_refresh'; setRefreshCookie(res, token, expiresAt) — httpOnly, same secure/sameSite as baseOptions, path '/v1/auth', maxAge until expiresAt; readRefreshCookie(req); clearRefreshCookie(res); clearAllAuthCookies(res).
5. services/authService.js authenticate(): after all checks pass, startSession(user, context) and return { token: accessTokenFor(user, session), refreshToken, refreshExpiresAt: session.expiresAt, user: user.toSession() }. Pass userAgent from the controller (req.get('user-agent')).
6. controllers/authController.js adminLogin / customerLogin: set the access cookie AND the refresh cookie. The JSON stays { user } plus accessExpiresAt (ms, from the access token exp). No token in JSON.
7. middleware/verifyToken.js findActiveUser(token): verify the JWT; if the payload has no sid → return null; load the user (as today, '-avatar') and findUsableSession(payload.sid, payload.id) in parallel; return null if the session is missing / revoked / expired; keep the status, demo-expiry and passwordChangedAt checks. verifyToken sets req.sessionId = payload.sid (decode once; do not verify twice). optionalToken unchanged otherwise.
8. services/profileService.js changePassword: keep the CURRENT session. The controller passes req.sessionId; issue the new access token with generateAuthToken(account, sessionId) and set the access cookie as today. (Revoking the OTHER sessions comes in step 13.)
9. tests/helpers/testServer.js: create a Session for every fixture user (startSession) and mint fixture tokens with generateAuthToken(user, session.id); expose fx.sessions. Fix tests that assumed a 7-day cookie or a token without sid (for example tests/cookieSession.test.js "lasts as long as the token").
10. socket/index.js keeps working through findActiveUser — do not edit it.

TESTS: tests/sessionLogin.test.js
- login sets `chatbot_session` (HttpOnly, Path=/) and `chatbot_refresh` (HttpOnly, Path=/v1/auth, Max-Age ≈ 7 days); the JSON has no token.
- one Session document per login; refreshTokenHash ≠ the cookie value and = sha256(cookie value); userAgent and ip saved.
- the access JWT has id + sid and exp ≈ 15 minutes.
- a token whose session is revoked → 401 on GET /v1/auth/me; a token without sid → 401; a token for an expired session → 401.
- two logins = two sessions; both tokens work.
- a deactivated user's token → 401 (existing behaviour).
- change password keeps the current session working.

===== PROMPT END =====

## Tumhara manual check
- [ ] `.env` me `JWT_ACCESS_EXPIRES_IN=1d` daalo, server restart
- [ ] Browser login → DevTools → Application → Cookies: `chatbot_session` **aur** `chatbot_refresh` dono, dono **HttpOnly ✓**; refresh ka Path `/v1/auth`
- [ ] Network → login response me koi token nahi, sirf `user`
- [ ] Compass → `sessions` me 1 document; `refreshTokenHash` cookie value se alag hai
- [ ] Doosre browser se login → 2 sessions
- [ ] Compass me ek session ka `revokedAt` me aaj ki date daalo → us browser me page refresh → logout
- [ ] Inbox, socket, reply sab chalte hain

## Commit (chatbot-server)
`git commit -am "feat(auth): sessions with 15-min access token and 7-day refresh cookie"`
