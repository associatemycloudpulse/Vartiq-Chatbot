# 07 — Password Security (Doc §7) — VERIFY + bcrypt 72-byte fix

**Tumhare liye:** bcrypt, hidden password field, hashed reset code, `passwordChangedAt` — sab already hai.
Ek real gap mila: **bcrypt sirf password ke pehle 72 bytes padhta hai**, lekin validation 128 characters allow karta hai.
Matlab 72 bytes ke baad ka hissa ignore ho sakta hai. Isko fix karna hai.

===== PROMPT START =====

You are working in the Vartiq repo (chatbot-ai). chatbot-server: Express 5, ES modules, Mongoose 8, bcryptjs 3; tests `npm test`. chatbot-react: `npm test`, `npm run lint`, `npm run build`; text via t() in src/locales/en.json.

RULES
1. Mostly VERIFY. Change code only for item 7, or for any item that turns out not to be met (explain first).
2. Read the files named below first; list files you will change; then proceed.
3. Match the existing style; new i18n keys in server locales/ and client en.json.
4. Never log or return a password, hash or reset code.
5. Run server `npm test` and client `npm test` + `npm run lint` + `npm run build`. All pass.
6. Finish with: checklist ✅ (file:line or test name) / 🔧 (fixed), changed files, diff, results.

READ FIRST: chatbot-server models/user.model.js, models/plugins/toClient.js, services/authService.js, services/profileService.js, services/invitationService.js, services/teamService.js, helpers/helper.js (hashResetCode, isResetCodeMatch), middleware/verifyToken.js, validations/schemas.js (strongPassword). chatbot-react src/utils/constants/regexVariables.js and every form with a new-password field (AcceptInvitation.jsx, ForgotPassword.jsx, pages/admin/profile/PasswordSection.jsx).

CHECKLIST (prove each with a test or file:line):
1. Passwords are bcrypt-hashed in the User pre('save') hook (constant.passwordSaltRounds); the stored value starts with "$2".
2. `password` is select:false and hidden by toClient; it is absent from: login response, GET /v1/auth/me, GET /v1/team/agents, GET /v1/team/agents/:id, POST /v1/invitations/status.
3. No password in any email or SMS (invite, activation notice, reset code).
4. Login compares with bcrypt (comparePassword).
5. Password change (POST /v1/profile/change-password) and reset (POST /v1/auth/reset-password) set passwordChangedAt; tokens issued before are refused by middleware/verifyToken.js. (Refresh sessions get revoked in a later step — do NOT add that here.)
6. Reset code: HMAC-hashed, expires (constant.resetCode.expiresMinutes), limited attempts, resend cooldown.
7. FIX: bcrypt uses only the first 72 BYTES. strongPassword() allows 128 characters. First report what bcryptjs 3 does above 72 bytes (throws or truncates). Then make strongPassword() reject a password whose UTF-8 byte length is over 72 (Buffer.byteLength), with a clear message key ('validation.password_too_long'). Login validation keeps max 128, so any existing longer password still signs in. On the client, the new-password fields get maxLength 72 and the same byte check before submit.

TESTS: tests/passwordSecurity.test.js — items 1, 2 and 7 (a 73-byte password made with multibyte characters is refused even though it is < 73 characters; exactly 72 bytes is accepted; login with an existing long password still works). Vitest for the client byte check if it is a helper.

===== PROMPT END =====

## Tumhara manual check
- [ ] Compass: kisi bhi user ka `password` → `$2a$` / `$2b$` se shuru
- [ ] Postman: `GET /v1/team/agents` response me `password`, `inviteTokenHash`, `resetCode` kahin nahi
- [ ] Profile → Change password → **dusre browser** me purani login se koi page refresh karo → logout ho jana chahiye
- [ ] Bahut lamba password (80+ characters) set karne ki koshish → saaf error

## Commit (dono repos me jo badla)
`git commit -am "fix(auth): reject passwords over bcrypt's 72-byte limit; add password security tests"`
