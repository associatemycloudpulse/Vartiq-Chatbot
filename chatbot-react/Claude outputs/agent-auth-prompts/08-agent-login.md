# 08 — Agent Login System (Doc §8)

**Tumhare liye:** Login ke saare rules already sahi hain:
- pending agent → 401 (uska password hi nahi hai, isliye "galat credentials" jaisa hi jawab — ye secure hai)
- inactive agent → 403, lekin sirf sahi password ke baad
- IP rate limit aur lastLoginAt ✅

Ek gap: rate limit sirf **IP** par hai. Koi 50 alag IPs se ek hi agent ka password guess kare to nahi rukega.
Iske liye per-email limit lagana hai, jo sirf **failed** attempts gine.

===== PROMPT START =====

You are working in the Vartiq repo (chatbot-ai). chatbot-server: Express 5, ES modules; `app.set('trust proxy', 1)`; tests `npm test` (node:test + supertest, fixtures in tests/helpers/testServer.js). chatbot-react: `npm test`, `npm run lint`, `npm run build`; text via t() in src/locales/en.json.

RULES
1. Do only what this prompt asks. Do not change the existing 401/403 answers, the endpoint names or the login response shape.
2. Read the files named below first; list files you will change; then proceed.
3. Match the existing style (limiter() helper, constants/env for limits, i18n keys).
4. Add tests; run `npm test` (server) and client test/lint/build if the client changes. All pass.
5. If the code does not match this prompt, STOP and report.
6. Finish with: changed files, diff, results.

CURRENT (confirm): POST /v1/auth/admin/login → services/authService.js authenticate: unknown email or wrong password → 401 'auth.invalid_credentials' (same answer); a pending agent has no password → 401; inactive → 403 'auth.account_inactive' only after a correct password; lastLoginAt saved on success; authLimiter (per IP). The agent page chatbot-react/src/pages/auth/agentLogin/AgentLogin.jsx uses the same endpoint (role allow-list constant.staffRoles).

READ FIRST: middleware/rateLimiter.js (limiter(), emailKey, resetEmailLimiter), config/env.js (rateLimit), routes/auth/authRouter.js, services/authService.js, tests/sessionHardening.test.js (how limiters are tested), chatbot-react src/pages/auth/agentLogin/AgentLogin.jsx, src/pages/auth/signIn/SignIn.jsx, LoginForm.jsx.

CHANGE:
1. middleware/rateLimiter.js: add `loginEmailLimiter` using limiter(): key = the lower-cased email from the body (reuse emailKey), window 15 minutes, limit from env/constant (default 10), skipSuccessfulRequests: true (only failed sign-ins count), message 'auth.too_many_login_attempts'. Put it after yupValidator(validation.login) on /auth/admin/login and /auth/customer/login.
2. Add the limit to config/env.js rateLimit (LOGIN_FAILS_PER_EMAIL_15MIN or the naming pattern already used) and .env.example.
3. Agent sign-in page only: one hint line under the form: "Invited? Open the link in your invitation email to set your password first." (new key). No API change.
4. Do NOT add a separate agent login endpoint.

TESTS: tests/loginRules.test.js
- pending agent with any password → 401 with the same body as a wrong password for an active agent.
- inactive agent: right password → 403 'auth.account_inactive'; wrong password → 401.
- 10 failed attempts for one email, then the 11th → 429 even from a different IP (X-Forwarded-For, trust proxy is 1); a different email is not affected.
- a successful login does not count toward the limit.
- lastLoginAt changes on success only.

===== PROMPT END =====

## Tumhara manual check
- [ ] Pending agent ki email + koi password → "Invalid email or password"
- [ ] Inactive agent + **sahi** password → "account inactive" type message; galat password → "Invalid email or password"
- [ ] Ek email par 11 baar galat password → "too many attempts"
- [ ] Sahi login → Team page par us agent ka "Last login" update hota hai
- [ ] Agent login page par invitation wali hint line dikhti hai

## Commit
chatbot-server: `git commit -am "feat(auth): per-email limit on failed sign-ins"`
chatbot-react: `git commit -am "feat(auth): invitation hint on agent sign-in page"`
