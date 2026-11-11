# 01 — Baseline & Existing System Check (Doc §1)

**Tumhare liye:** Is step me koi code nahi badlega. AI branch banayega, saare tests chalayega, aur confirm karega ki audit (00-README) sahi hai.
Ye "pehle ki photo" hai — baad me kuch toota to isi se compare karoge.

===== PROMPT START =====

You are working in the Vartiq repo (chatbot-ai), two separate git repos:
- chatbot-server: Express 5, ES modules, Mongoose 8. Tests: `npm test` (node:test + supertest + mongodb-memory-server; fixtures in tests/helpers/testServer.js).
- chatbot-react: React 19 + Vite + Redux Toolkit + axios. `npm test` (vitest), `npm run lint` (oxlint), `npm run build`.

GOAL: record a baseline before the "Agent Management & Authentication" work. DO NOT CHANGE ANY CODE in this step.

DO:
1. In chatbot-server and chatbot-react: run `git status` (report if not clean), then create and switch to branch `feature/agent-auth` from the current branch.
2. chatbot-server: run `npm test`. chatbot-react: run `npm test`, `npm run lint`, `npm run build`. Record pass/fail counts. Any failure now is PRE-EXISTING: list the test name and the first error line. Do not fix it.
3. Read the code and confirm each statement with ✅ or ❌ plus the file:line that proves it:
   a. Agents are documents in the User model with role "agent" (no Agent collection). Status values are active | inactive | pending_verification (helpers/constant.js userStatus, models/user.model.js).
   b. POST /v1/team/agents WITH `password` creates an ACTIVE agent; WITHOUT it creates a pending_verification agent with no password and emails an invitation link (services/teamService.js createAgent + sendInvitation).
   c. Invitation token = 32 random bytes; only its SHA-256 is stored (User.inviteTokenHash); expiry = constant.invitation.expiresHours; the token is claimed atomically in services/invitationService.js setPassword.
   d. Sign-in is POST /v1/auth/admin/login for admin + agent. It issues ONE JWT { id } signed with JWT_SECRET, lifetime JWT_EXPIRES_IN (default 7d), stored in the httpOnly cookie `chatbot_session` (helpers/authCookie.js). There is no refresh token and no session collection.
   e. middleware/verifyToken.js findActiveUser loads the user on every request, rejects non-active users and tokens issued before passwordChangedAt.
   f. POST /v1/auth/logout only clears the cookie (controllers/authController.js logout).
   g. socket/index.js: authenticate() uses findActiveUser; agent sockets join `user:<id>`; disconnectUser() closes them on every process; watchSessionExpiry closes a socket at the JWT exp; and chatbot-react/src/layouts/AdminLayout.jsx onDisconnect treats reason 'io server disconnect' as "signed out".
   h. routes/team/teamRouter.js has a deactivate route but NO activate/reactivate route.
   i. chatbot-react/src/pages/admin/team/Team.jsx: list the table columns and the row actions.
   j. chatbot-react/src/pages/admin/team/AgentFormModal.jsx still offers "Set a password" in create and edit mode.
4. Output ONE report: (1) test baseline table per repo, (2) the a–j answers, (3) anything that does not match or looks risky.

===== PROMPT END =====

## Tumhara manual check
- [ ] Dono repos me `git branch` → `* feature/agent-auth`
- [ ] Report me server aur client dono ke test counts hain
- [ ] a–j me koi ❌ aaya → mujhe batao, aage ke prompts usi hisaab se badalne padenge
- [ ] Browser me ek baar normal flow chala ke dekho: admin login → Team page → inbox khulta hai. Ye "pehle" ki state hai.

## Commit
Kuch commit nahi karna (code nahi badla).
