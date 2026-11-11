# 06 — Agent Password Setup Page (Doc §6) — VERIFY + chhote fixes

**Tumhare liye:** `/accept-invitation?token=...` page already hai: pehle email OTP verify (mobile optional), phir New Password + Confirm,
strength rules ki list. Is step me sirf gaps bharne hain: show/hide, galat link ka saaf message, success ke baad login page par bhejna.

Note: Doc me OTP step nahi likha. Existing code me hai aur zyada secure hai — rakha hai (README decision #3).

===== PROMPT START =====

You are working in the Vartiq repo (chatbot-ai). chatbot-react: React 19 + Vite + Redux Toolkit + axios; `npm test` (vitest), `npm run lint`, `npm run build`; text via t() with keys in src/locales/en.json. chatbot-server: tests `npm test`.

RULES
1. Mostly a VERIFY step: change only what is missing for the checklist below, and say which item each change is for.
2. Read the files named below first; list files you will change; then proceed.
3. Match the existing style (file header comment, JSDoc "Used in:", t() keys).
4. Never put the password or token in a URL, storage, log or toast.
5. Run chatbot-react `npm test`, `npm run lint`, `npm run build` (and chatbot-server `npm test` if you touch it). All pass.
6. Finish with: checklist with ✅ (already there, file:line) / 🔧 (fixed), changed files, diff, results.

READ FIRST: src/pages/auth/acceptInvitation/AcceptInvitation.jsx, src/components/shared/Form/PasswordInput.jsx, src/utils/constants/regexVariables.js (PASSWORD_REGEX), src/routes/url.js, src/routes/index.jsx, src/pages/auth/signIn/LoginForm.jsx; chatbot-server validations/schemas.js (strongPassword, invitationSetPassword) and services/invitationService.js.

CHECKLIST:
1. Separate page reached from the email link (/accept-invitation?token=...).
2. New Password and Confirm Password fields, each with an accessible Show/Hide toggle (type="button", aria-label, aria-pressed or equivalent).
3. Password strength rules shown live (each rule ticks while typing). The client regex and the server rule (strongPassword) must be identical — compare them and report.
4. Confirm mismatch shown live and blocks submit.
5. Invalid / expired / already-used token: a clear full-page state "This invitation link is invalid or has expired. Ask your admin to send a new one." — no form and no technical error text.
6. Submit: loading state and disabled while the request runs; a double click sends one request.
7. Success: confirmation "Your password is set. Your account is active." with a button to the agent sign-in page (see routes/url.js, /dashboard/agent/login). If LoginForm can take a prefilled email (router state or query param), pass the email; never the password.
8. The page loads no third-party scripts/images (the token must not leak through a Referer header) — just confirm.

TESTS: vitest for any pure helper you add or change (for example a rule checker). Server tests already cover set-password in tests/invitationFlow.test.js — add one only if a server rule above is not covered.

===== PROMPT END =====

## Tumhara manual check (browser)
- [ ] Invitation link kholo → email code daalo → password step khulta hai
- [ ] Password type karte waqt rules ek-ek karke tick hote hain
- [ ] Eye icon se show/hide dono fields me chalta hai
- [ ] Confirm alag type karo → mismatch turant dikhta hai, submit nahi hota
- [ ] Success → message + "Sign in" button → agent login page (email pehle se bhara ho to bonus)
- [ ] Wahi link dobara kholo → "invalid or expired" page, koi form nahi
- [ ] Compass: agent `status: active`, `password` `$2` se shuru, `inviteTokenHash` gayab
- [ ] Doc ka completion check: agent ne khud password banaya, DB me sirf hash ✅

## Commit (chatbot-react)
`git commit -am "fix(invitation): clearer invalid-link state and sign-in handoff on password setup"`
