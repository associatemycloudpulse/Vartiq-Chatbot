# 03 — Agent Creation Backend: sirf invitation (Doc §4)

**Tumhare liye:** Abhi API me ek chhupa hua raasta hai: `POST /v1/team/agents` me `password` bhejo to agent seedha **Active** ban jata hai,
aur `PATCH` se admin kisi ka bhi password badal sakta hai. Doc ke hisaab se ye band hona chahiye. Baaki sab (admin-only, duplicate 409,
pending status, email fail par rollback) already sahi hai — wo nahi chhedna.

===== PROMPT START =====

You are working in the Vartiq repo (chatbot-ai). chatbot-server: Express 5, ES modules, Mongoose 8; tests `npm test` (node:test + supertest + mongodb-memory-server, fixtures in tests/helpers/testServer.js).
Agents are Users with role "agent" (models/user.model.js). Status: constant.userStatus = active | inactive | pending_verification.

RULES
1. Do only what this prompt asks. No unrelated refactors, renames or formatting changes.
2. First read the files named below, then list every file you will change and why, then proceed.
3. Match the existing style: file header comment, JSDoc "Used in:" lines, errors via helper.httpError(StatusCodes.X, 'i18n.key'), messages via req.__() with keys added to the server locales/ files.
4. Never return or log a password or token.
5. Add/update tests. Run `npm test`; all green. If a previously green test fails, fix the cause — change the test only where this prompt changes that behaviour on purpose.
6. If the code does not match this prompt, STOP and report.
7. Finish with: changed files, full diff, test summary.

GOAL: an admin can create an agent ONLY by invitation. The admin can never set or change an agent's password through the API.

CURRENT CODE (verify first):
- validations/schemas.js: createAgent has `password: strongPassword().optional()`; updateAgent also accepts `password`.
- services/teamService.js createAgent: with password → active agent; without → pending_verification + sendInvitation(). updateAgent: a password branch sets a new password and calls disconnectUser.
- controllers/teamController.js; routes/team/teamRouter.js: POST /v1/team/agents (idempotent('agent-create') + preventDuplicateSubmit), PATCH /v1/team/agents/:id.

CHANGE:
1. Validation: remove `password` from the createAgent and updateAgent schemas. If a request still sends `password` or `confirmPassword` to either route, answer 400 with a new key 'team.password_not_allowed' ("An admin cannot set an agent's password. The agent chooses it from the invitation link.") and save nothing. Check how validations/yupValidator.js handles unknown keys and implement this rejection explicitly — do not rely on silent stripping.
2. teamService.createAgent: remove the password branch. Always: phone required (assertRequiredPhone + assertSmsReachable), assertEmailFree, assertPhoneFree, create with status pending_verification and no password, then sendInvitation(agent). Keep today's behaviour when the email cannot be sent (account deleted; 502 'auth.email_send_failed', or 503 'auth.email_not_configured' in production). Audit 'agent.created' without the passwordSetByAdmin meta.
3. teamService.updateAgent: remove the password branch and the disconnectUser call that only served it. Name / email / phone / maxActiveConversations editing stays exactly as today. Update the JSDoc of both functions and the route comments.
4. Keep POST /v1/team/agents/:id/send-code unchanged: it is how the admin helps an agent (pending → new invitation link; active → password-reset code).
5. Duplicates: keep idempotent + preventDuplicateSubmit. Confirm that a MongoDB duplicate-key error (E11000) from a race becomes 409 (middleware/errorHandler.js).
6. Update every existing test that creates or changes an agent password through POST/PATCH /v1/team/agents (search tests/ for "team/agents" near "password"). Create those agents directly in the database instead, so the tests keep checking what they checked.

TESTS: tests/agentCreation.test.js
- admin creates without password → 201, status 'pending_verification', the DB document has no password, inviteTokenHash + inviteExpiresAt are set, the invitation is sent (read the link the same way tests/invitationFlow.test.js does).
- POST with `password` → 400 'team.password_not_allowed', nothing created. PATCH with `password` → 400, stored password hash unchanged.
- agent token → 403; no token → 401; nothing created in both cases.
- same email in different case ('A@x.com' then 'a@x.com') → 409; same phone → 409.
- two parallel POSTs with the same email and DIFFERENT idempotency keys → exactly one 201 and one 409; one document in the DB.
- the new pending agent cannot sign in: POST /v1/auth/admin/login → 401.

DONE WHEN: `npm test` is fully green.

===== PROMPT END =====

## Tumhara manual check (Postman / Thunder Client)
- [ ] Admin login karke `POST /v1/team/agents` body `{ "name":"Test A", "email":"testa@x.com", "countryCallingCode":"+91", "mobileNumber":"98xxxxxxxx" }` → 201, `status: pending_verification`
- [ ] Same body + `"password":"Abc@12345"` → **400**
- [ ] Compass me us agent ke document me `password` field **nahi** hona chahiye
- [ ] Server console me (SMTP nahi hai to) invitation link print hoga
- [ ] Doc ka completion check: admin agent bana saka, lekin agent abhi login nahi kar sakta ✅

## Commit (chatbot-server)
`git commit -am "feat(team): agents are created only by invitation; admin cannot set agent passwords"`
