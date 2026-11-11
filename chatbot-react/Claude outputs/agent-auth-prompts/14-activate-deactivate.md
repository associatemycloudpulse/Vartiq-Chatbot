# 14 — Admin Agent Status: Pending / Active / Inactive / Reactivate (Doc §12)

**Tumhare liye:** Manager ki sabse important requirement.
- Deactivate already hai, lekin ab ye saare sessions bhi revoke karega
- **Reactivate naya banana hai**
- Pending agent ko deactivate nahi kar sakte — sirf resend / edit / delete
- Reactivate ke baad purane tokens zinda **nahi** hone chahiye. Session revoke ho chuke hain, isliye nahi honge.

===== PROMPT START =====

You are working in the Vartiq repo (chatbot-ai). chatbot-server: Express 5, ES modules, Mongoose 8; tests `npm test` (testServer has connectAgent). Existing: services/sessionService.js (revokeUserSessions), socket/index.js (disconnectUser), services/teamService.js (deactivate helper, deactivateAgent, remove, sendSetupCode, deleteAgent), routes/team/teamRouter.js.

RULES
1. Do only what this prompt asks.
2. Read the files named below first; list files you will change; then proceed.
3. Match the existing style (JSDoc "Used in:", authorize(permission.teamManage), yupValidator(validation.agentId, 'params'), preventDuplicateSubmit, audit, i18n keys).
4. Never return a password or a hash. Select +password only to check that one exists.
5. Add tests; run `npm test`; all green.
6. If the code does not match this prompt, STOP and report.
7. Finish with: changed files, full diff, test summary.

GOAL: the Pending / Active / Inactive rules from the requirement, and reactivation never revives old tokens.

CHANGE:
1. teamService deactivate(member): status inactive, revokeUserSessions(member._id, 'deactivated'), disconnectUser(member._id). Repeating it is harmless.
2. deactivateAgent and remove: a pending_verification agent → 409 'team.pending_cannot_deactivate' ("A pending invitation can be resent or deleted, not deactivated.").
3. New POST /v1/team/agents/:id/activate → teamController.activateAgent → teamService.activateAgent(actor, id, { ip }):
   - inactive AND a password exists → status active.
   - inactive AND no password (old data: deactivated while still pending) → status pending_verification; the response includes needsInvitation: true so the admin resends the invitation.
   - already active → 200, nothing changes. pending_verification → 409 'team.agent_pending'.
   - Never touch sessions or passwordChangedAt: old sessions stay revoked; the agent signs in again with the same password and gets new tokens.
   - audit 'agent.reactivated'. Return toAgent(agent) (+ needsInvitation when set).
4. Route comment + JSDoc for the new route and the changed functions.

TESTS: tests/agentStatus.test.js — these are the manager's security checks:
- Pending: cannot sign in; admin can resend (send-code 200); deactivate → 409.
- Active: signs in; GET /v1/conversations/list works.
- Deactivate an active agent who has a live session AND a connected socket:
  - the old access token → 401 immediately (REST);
  - the old refresh token → 401;
  - the socket is disconnected;
  - a new login → 403;
  - every session row has revokedReason 'deactivated'.
- Reactivate:
  - the old access token is STILL 401;
  - the old refresh token is STILL 401;
  - login with the same password → 200;
  - the new access + refresh tokens work;
  - a new socket connects.
- Reactivating an inactive agent without a password → pending_verification + needsInvitation.
- Agent token on activate / deactivate → 403; no token → 401.

===== PROMPT END =====

## Tumhara manual check (2 browser — Chrome me admin, Incognito me agent)
- [ ] Agent inbox khula hai → admin Deactivate kare → agent ka inbox **turant** band / sign-in page (refresh dabaye bina)
- [ ] Agent dobara login kare → "account inactive"
- [ ] Admin Activate kare → agent **wahi purana password** se login → inbox chalta hai
- [ ] Pending agent par Deactivate → error message aata hai

## Commit (chatbot-server)
`git commit -am "feat(team): reactivate agents; deactivation revokes every session"`
