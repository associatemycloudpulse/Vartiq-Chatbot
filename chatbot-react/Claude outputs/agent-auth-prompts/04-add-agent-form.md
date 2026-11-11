# 04 — Add Agent Form (Doc §3)

**Tumhare liye:** `AgentFormModal.jsx` me abhi "Email setup code / Set a password" ka toggle aur Password + Confirm fields hain.
Ye sab hatana hai. Button "Create & Send Invitation" banega. Validation, loading spinner aur double-click protection (idempotency key)
already hain — unhe rakhna hai.

**Pehle Step 03 complete hona chahiye** (warna form password bhejega aur server 400 dega — jo sahi hai, lekin confusing).

===== PROMPT START =====

You are working in the Vartiq repo (chatbot-ai). chatbot-react: React 19 + Vite + Redux Toolkit + axios; `npm test` (vitest), `npm run lint` (oxlint), `npm run build`. Translations live in chatbot-react/src/locales/en.json and are used with t().
The server (chatbot-server) no longer accepts `password` on POST/PATCH /v1/team/agents (400 'team.password_not_allowed').

RULES
1. Do only what this prompt asks. No unrelated refactors, renames or formatting changes.
2. First read the files named below, then list every file you will change and why, then proceed.
3. Match the existing style: file header comment, JSDoc "Used in:" lines, all text through t() with keys in src/locales/en.json.
4. Run `npm test`, `npm run lint`, `npm run build` in chatbot-react; all must pass.
5. If the code does not match this prompt, STOP and report.
6. Finish with: changed files, full diff, test/lint/build summary.

GOAL: the admin's Add/Edit Agent form never shows or sends a password. Creating an agent = sending an invitation.

READ FIRST: src/pages/admin/team/AgentFormModal.jsx, src/pages/admin/team/Team.jsx, src/store/thunks/teamThunk.js, src/locales/en.json (team.form.*), src/components/shared/Form/PhoneInput.jsx, src/helpers/phone.js, src/helpers/asyncAction.js, src/helpers/idempotencyKey.js.

CHANGE AgentFormModal.jsx:
1. Remove PASSWORD_OPTIONS, the passwordMode state, choosePasswordMode, withPassword, the segmented password control, the password and confirm fields, passwordHint, and the `password` value in the request body. Remove the PasswordInput / PASSWORD_REGEX imports and LIMITS.passwordMax if nothing else in the file uses them.
2. Create mode is always an invitation: phone required (keep the red * mark), the body sends name, email, the phone parts (phoneParts), maxActiveConversations. Edit mode sends name, email, phone, maxActiveConversations.
3. Submit button: create mode label "Create & Send Invitation" (new key team.form.createAndInvite); edit mode stays "Save changes". Keep the spinner, the disabled fieldset while saving, the `if (saving) return` guard and the idempotency key (withKey/renew), so a double click sends one request.
4. Create mode: add one info line at the top of the form: "The agent gets an email link to verify their email and choose their own password. You never see or set it." (key team.form.inviteInfo).
5. Edit mode: keep the button that calls sendAgentSetupCode. Label "Resend invitation" for pending_verification, "Send password reset code" for active. HIDE it for inactive agents (the server answers 409 for them).
6. Field errors from the server: when the save fails with 'auth.email_exist' show it under Email; 'auth.phone_exist' or 'contact.phone_invalid' under Phone. Every other error stays in the existing serverError line + toast. The modal stays open with the typed values.
7. The maxActive label must read "Most open conversations" (change only the en.json text if it differs).
8. Success toasts: create → existing team.form.addedInvite; edit → team.form.updated. Remove the password-only branches.
9. Remove locale keys that nothing uses any more (for example team.form.options.*, hintPassword, hintNewPassword, addedPassword, updatedPassword) ONLY if a project-wide search shows no other usage.

TESTS: export the pure `validate` function and add src/pages/admin/team/agentForm.test.js (vitest): empty name, name too short, empty email, bad email, missing phone in create mode, maxActive 0 / 101 / 'abc', valid form → {}.

DONE WHEN: npm test, npm run lint and npm run build all pass.

===== PROMPT END =====

## Tumhara manual check (browser)
- [ ] Team → "Add agent": koi password field / toggle nahi dikhta
- [ ] Button text: **Create & Send Invitation**
- [ ] Sab khali chhod ke submit → har field ke neeche error
- [ ] Phone khali → "phone required" error
- [ ] Existing agent ki email daalo → error **Email field ke neeche**, form khula rehta hai, typed data bacha rehta hai
- [ ] DevTools → Network: button pe jaldi-jaldi 3 click → sirf **1** `POST team/agents` request
- [ ] Submit ke dauraan spinner dikhta hai
- [ ] Kisi active agent ko Edit karo → "Send password reset code" button; inactive agent → button nahi dikhta

## Commit (chatbot-react)
`git commit -am "feat(team): Add Agent form only sends invitations; no admin-set passwords"`
