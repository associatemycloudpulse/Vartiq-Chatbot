# 10 — Refresh Token Endpoint + Rotation (Doc §10, server)

**Tumhare liye:** `POST /v1/auth/refresh` banega. Iska kaam:
- refresh cookie se naya access token dena
- **har baar refresh token badalna** (rotation)
- purana refresh token dobara aaye to samjhna ki token chori hua hai → poora session band

Ek important detail: do tabs ek saath refresh karein to dusre tab ke paas purana token hoga. Iske liye **30 second ka grace window** hai,
taaki tumhara apna user galti se logout na ho.

===== PROMPT START =====

You are working in the Vartiq repo (chatbot-ai). chatbot-server: Express 5, ES modules, Mongoose 8; tests `npm test` (node:test + supertest + mongodb-memory-server). Existing: models/session.model.js, services/sessionService.js (startSession, accessTokenFor, findUsableSession, revokeSession, revokeUserSessions), helpers/authCookie.js (chatbot_session access cookie, chatbot_refresh refresh cookie on path /v1/auth), constant.session.rotationGraceSeconds = 30.

RULES
1. Do only what this prompt asks. Do not touch socket/index.js or the client.
2. Read the files named below first; list files you will change; then proceed.
3. Match the existing style (JSDoc "Used in:", helper.httpError, i18n keys in server locales/, limiter() helper).
4. Never put a token in JSON or logs; audit entries carry no token values.
5. Add tests; run `npm test`; all green.
6. If the code does not match this prompt, STOP and report.
7. Finish with: changed files, full diff, test summary.

GOAL: POST /v1/auth/refresh returns a new access token from the refresh cookie, rotates the refresh token on every use, and treats re-use of an old refresh token as theft.

READ FIRST: services/sessionService.js, models/session.model.js, helpers/authCookie.js, middleware/csrfGuard.js, middleware/rateLimiter.js, routes/auth/authRouter.js, controllers/authController.js, services/auditService.js, middleware/verifyToken.js.

IMPLEMENT sessionService.refresh(rawToken, { ip, userAgent }):
1. hash = Session.hashToken(rawToken). Find a session with refreshTokenHash = hash (select '+refreshTokenHash +previousRefreshTokenHash').
2. Not found → find one with previousRefreshTokenHash = hash:
   a. found, isUsable(), and rotatedAt within constant.session.rotationGraceSeconds → a second tab refreshing at the same time: return a new ACCESS token for that session only. Do not rotate again and do not return a refresh token (the browser already holds the new cookie).
   b. found in any other case → reuse detected: revokeSession(id, 'reuse_detected'), audit 'auth.refresh_reuse' (user id only), throw 401 'auth.session_revoked'.
   c. not found → 401 'auth.session_invalid'.
3. Session revoked or expired → 401 'auth.session_expired'.
4. Load the user: must exist, be active and not demo-expired. Otherwise revokeSession(id, 'inactive') and throw 401 'auth.account_inactive'.
5. Rotate ATOMICALLY: Session.updateOne({ _id, refreshTokenHash: hash, revokedAt: null }, { $set: { refreshTokenHash: newHash, previousRefreshTokenHash: hash, rotatedAt: now, lastUsedAt: now, ip, userAgent } }). If modifiedCount is 0, another request rotated first → apply rule 2a/2b.
6. The session lifetime is absolute: never extend expiresAt.
7. Return { token, refreshToken (only when rotated), refreshExpiresAt, accessExpiresAt, user: user.toSession() }.

ROUTE + CONTROLLER:
- routes/auth/authRouter.js: `.post('/auth/refresh', refreshLimiter, authController.refresh)` — NO verifyToken (the access token may be expired). New refreshLimiter in middleware/rateLimiter.js: 60 per 15 minutes per IP (env/constant like the other limits).
- authController.refresh: read readRefreshCookie(req); missing → 401 'auth.session_missing' and clearAllAuthCookies. Success → set the access cookie (and the refresh cookie when rotated); JSON { user, accessExpiresAt }. Any 401 → clearAllAuthCookies.
- middleware/csrfGuard.js: a request that carries the refresh cookie (even with no access cookie) counts as cookie-authenticated, so a browser POST to /auth/refresh needs X-Requested-With: XMLHttpRequest and an allowed Origin.
- Add every new i18n key to the server locales.

TESTS: tests/refreshToken.test.js
- valid refresh → 200; new access cookie; new refresh cookie; DB refreshTokenHash changed; previousRefreshTokenHash = old hash.
- the access token from a refresh works on GET /v1/auth/me.
- old refresh token within 30 s → 200 with an access cookie and NO new refresh cookie.
- old refresh token after 30 s (set rotatedAt back in the DB) → 401, the session is revoked with reason 'reuse_detected', and the NEW refresh token also fails now.
- two parallel refreshes with the same token → both 200, exactly one rotation in the DB.
- revoked session → 401; expired session → 401; deactivated user → 401 and session revoked ('inactive').
- no cookie → 401. Cookie request without X-Requested-With → 403 (CSRF).
- Set-Cookie for chatbot_refresh has Path=/v1/auth (so it is not sent to /v1/team etc.).

===== PROMPT END =====

## Tumhara manual check (Postman — cookies on)
- [ ] Login → phir `POST /v1/auth/refresh` (header `X-Requested-With: XMLHttpRequest`) → 200, dono cookies nayi
- [ ] Compass: `refreshTokenHash` badal gaya, `previousRefreshTokenHash` me purana
- [ ] Purani refresh cookie copy karke 1 minute baad bhejo → 401, aur session `revokedReason: reuse_detected`
- [ ] Header ke bina → 403
- [ ] Agent deactivate karo → uski refresh → 401

## Commit (chatbot-server)
`git commit -am "feat(auth): refresh endpoint with rotation, grace window and reuse detection"`
