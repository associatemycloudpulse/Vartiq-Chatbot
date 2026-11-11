# 12 — Frontend: Silent Refresh + Socket Reconnect (Doc §10, client)

**Tumhare liye:** Ab client ko seekhna hai:
- 401 aaye to chupchaap ek baar refresh karo, phir wahi request dobara bhejo
- refresh bhi fail ho tabhi logout
- 10 requests ek saath 401 paayein to bhi refresh **sirf ek** baar ho
- expiry se 60 sec pehle khud hi refresh kar lo
- socket server ne band kiya to pehle refresh try karo, phir reconnect

**Is step ke baad** `JWT_ACCESS_EXPIRES_IN=1d` hata do (default 15m), server restart karo, aur 20 min inbox khula chhod ke check karo.

===== PROMPT START =====

You are working in the Vartiq repo (chatbot-ai). chatbot-react: React 19 + Vite + Redux Toolkit + axios + socket.io-client; `npm test` (vitest + jsdom), `npm run lint`, `npm run build`; text via t() in src/locales/en.json. Server facts: POST /v1/auth/refresh (needs header X-Requested-With: XMLHttpRequest; uses the httpOnly refresh cookie; returns { user, accessExpiresAt }; may answer 401); access token 15 min in the httpOnly cookie chatbot_session; the server closes an agent socket only when its session ends/is revoked or the account is deactivated.

RULES
1. Do only what this prompt asks. Do not change how the website visitor (chat widget) authenticates.
2. Read the files named below first; list files you will change; then proceed.
3. Match the existing style (file header comment, JSDoc "Used in:").
4. Tokens are httpOnly cookies — never try to read or store them in JS.
5. Add tests; run `npm test`, `npm run lint`, `npm run build`; all pass. If you change the server (item 2), run chatbot-server `npm test` too.
6. If the code does not match this prompt, STOP and report.
7. Finish with: changed files, full diff, results.

GOAL: while the session is valid the dashboard never signs the user out. An expired access token → one silent refresh → the request is retried. Refresh fails → the existing "session expired" sign-out.

READ FIRST: src/services/axiosInstance.js, src/services/errorHandler.js (axiosError, SESSION_EXPIRED_EVENT), src/services/session.js, src/services/httpServices.js, src/services/path.js, src/services/apiPath.js, src/store/thunks/authThunk.js, src/store/slices/authSlice.js, src/store/store.js, src/main.jsx (session-expired listener), src/layouts/AdminLayout.jsx (socket handlers onDisconnect / onConnectError), src/services/socket.js, src/pages/auth/signIn/loginApi.js, src/pages/logout/Logout.jsx. Server: controllers/authController.js.

IMPLEMENT:
1. New src/services/authRefresh.js:
   - refreshSession(): single-flight. If a refresh is running, return the same promise. Use a bare axios call (NOT axiosInstance, to avoid interceptor loops): POST `${BASE_URL}auth/refresh` with withCredentials: true and header X-Requested-With: XMLHttpRequest. Resolve with { user, accessExpiresAt }. Clear the shared promise when it settles.
   - scheduleRefresh(accessExpiresAt): keeps ONE timer; fires 60 s before expiry (at least 5 s from now) and calls refreshSession(); on success re-schedules with the new expiry; on failure fires SESSION_EXPIRED_EVENT. cancelRefresh() clears it.
2. Server change allowed in this step: add accessExpiresAt (ms) to the JSON of GET /v1/auth/me (from the request's access token exp) — login and refresh already return it. Add a server test for it.
3. axiosInstance response interceptor (before axiosError): on 401 when isSessionActive() is true AND the URL is not auth/refresh, not a login (auth/admin/login, auth/customer/login), not auth/logout, not widget/..., AND config._retried is not set → await refreshSession() → retry the original request once with config._retried = true. If the refresh fails → fire SESSION_EXPIRED_EVENT once and reject the original error. Every other error goes to axiosError exactly as today.
4. Call scheduleRefresh(accessExpiresAt) after a successful login (loginApi.js / where the user is stored), after fetchSession, and after every successful refreshSession. Call cancelRefresh() on logout and on SESSION_EXPIRED_EVENT.
5. Socket (AdminLayout.jsx):
   - onDisconnect: reason 'io server disconnect' → refreshSession(); success → socket.connect(); failure → SESSION_EXPIRED_EVENT. At most one such attempt per 10 s (otherwise sign out), so it can never loop.
   - onConnectError: err.message === 'unauthorized' → the same refresh-then-connect logic; other errors keep the current warning.
6. Page reload: the existing fetchSession (GET auth/me) gets 401 when the access cookie has expired → the interceptor refreshes and retries → the user stays signed in. Make sure this path works and the ProtectedRoute loader does not flash a sign-out.
7. Two tabs: rely on the server's 30-second grace window; do not add BroadcastChannel.

TESTS: src/services/authRefresh.test.js (vitest, mock axios)
- two parallel requests that both get 401 trigger exactly ONE refresh call and both are retried once.
- a retried request that gets 401 again is not retried a second time.
- refresh failure fires SESSION_EXPIRED_EVENT once.
- a 401 from auth/refresh or a login URL is never retried.
- scheduleRefresh fires ~60 s before expiry (fake timers) and re-schedules after success.

===== PROMPT END =====

## Tumhara manual check (sabse important test)
- [ ] `chatbot-server/.env` se `JWT_ACCESS_EXPIRES_IN=1d` **hata do**, server restart
- [ ] Agent login → inbox khula chhodo **20 minute** → DevTools Network me har ~14 min par `auth/refresh` 200 dikhe, logout nahi hua
- [ ] Is dauraan dusre browser se customer message bhejo → real-time aata hai
- [ ] Page reload (F5) 20 min baad → logout nahi hota
- [ ] Do tabs khule hon → koi tab achanak logout nahi hota
- [ ] Compass me session revoke karo → agli request par sign-in page + "session expired" notice

## Commit
chatbot-react: `git commit -am "feat(auth): silent token refresh with single-flight retry and socket reconnect"`
chatbot-server (agar /auth/me badla): `git commit -am "feat(auth): return accessExpiresAt from /auth/me"`
