# 05 — Invitation Email & Resend (Doc §5) — VERIFY step

**Tumhare liye:** Ye poora feature already bana hua hai (`sendInvitation`, `invitationService`, resend = `send-code`).
AI ka kaam: har requirement ko ek test se prove karna, aur sirf jo test missing hai wo likhna. Feature ka code tabhi chhedna jab koi test fail ho.

===== PROMPT START =====

You are working in the Vartiq repo (chatbot-ai). chatbot-server: Express 5, ES modules, Mongoose 8; tests `npm test` (node:test + supertest + mongodb-memory-server, fixtures in tests/helpers/testServer.js).

RULES
1. This is a VERIFY step. Do not change feature code unless a requirement below is actually not met; if so, explain why before changing it.
2. Read the files named below first.
3. New tests follow the style of tests/invitationFlow.test.js.
4. Never log or return a raw token outside the existing dev-only console line (SMTP not configured, not production).
5. Run `npm test`; all green.
6. Finish with: the requirement → test-name map, changed files, diff, test summary.

ALREADY IMPLEMENTED (confirm): services/teamService.js sendInvitation (32-byte token, SHA-256 in User.inviteTokenHash, inviteExpiresAt = constant.invitation.expiresHours = 168 h, link {CLIENT_URL}/accept-invitation?token=..., a resend replaces the hash, failure deletes the account unless keepAccount); services/invitationService.js (findInvitee answers the same 404 'invitation.invalid' for unknown/expired/used; setPassword claims the token atomically); POST /v1/team/agents/:id/send-code (resend; cooldown 429 'team.code_wait'; 409 for inactive); view/template/email.ejs (shared email layout).

REQUIREMENTS — for each one, name the existing test that proves it (tests/invitationFlow.test.js, tests/agentInvitation.test.js, tests/agentCreation.test.js) or write a new test in tests/invitationEmail.test.js:
1. The invitation email is sent automatically right after the agent is created (no extra admin action).
2. The email contains the agent's name, the Vartiq brand (template header / name), the secure link and the expiry ("works for 7 days").
3. Only the SHA-256 hash is stored; the raw token is nowhere in the users collection.
4. Expired link → 404 'invitation.invalid' on /v1/invitations/status, /send-code, /verify and /set-password.
5. Used link (after a successful set-password) → 404 on all four.
6. Resend: the old link → 404, the new link works; resend inside the cooldown → 429; resend for an inactive agent → 409; resend for an active agent sends a reset code, not a link.
7. Email failure on CREATE → account deleted and 502; email failure on RESEND → account kept and 502.
8. The raw token never appears in any API response.

If the shared email template shows no Vartiq name/brand in its header, add the brand name as text (no new image hosting). Nothing else.

DONE WHEN: every requirement maps to a passing test.

===== PROMPT END =====

## Tumhara manual check
- [ ] Server `.env` me SMTP set karo (Mailtrap/Ethereal best hai dev ke liye) → naya agent banao → email aata hai: naam, button, "7 days"
- [ ] Compass: `inviteTokenHash` dikhta hai, link wala token **match nahi** karta (hash hai)
- [ ] Team → agent Edit → "Resend invitation" → naya email; **purana link kholo → "invalid or expired"**
- [ ] Resend turant dobara → "wait" message (429)
- [ ] SMTP password galat karke naya agent banao → error aata hai, aur Team list me wo agent **nahi** dikhta (rollback)

## Commit (chatbot-server)
`git commit -am "test(invitation): cover expiry, reuse, resend and email failure"`
