# 15 — Agent Management Table + Details (Doc §13)

**Tumhare liye:** Team page par manager ke columns:
Name, Email, Phone, Account Status, Invitation Status, Last Login, Created, Actions.

Actions status ke hisaab se dikhenge. Details modal me agent ke "Active sessions" dikhenge, revoke button ke saath.

===== PROMPT START =====

You are working in the Vartiq repo (chatbot-ai). chatbot-react: React 19 + Vite + Redux Toolkit; `npm test` (vitest), `npm run lint`, `npm run build`; text via t() in src/locales/en.json; lucide-react icons; shared dialogs in components/shared/ConfirmationModal (useConfirmation). chatbot-server: tests `npm test`. Server routes available: GET/POST /v1/team/agents, PATCH /v1/team/agents/:id, POST /v1/team/agents/:id/{send-code,deactivate,activate,delete}, GET /v1/team/agents/:id/sessions, POST /v1/team/agents/:id/sessions/:sessionId/revoke, POST /v1/team/agents/:id/sessions/revoke-all.

RULES
1. Do only what this prompt asks; keep the page's existing search, filters, auto-refresh and empty/error states.
2. Read the files named below first; list files you will change; then proceed.
3. Match the existing style (file header comment, JSDoc "Used in:", t() keys, team.css classes).
4. Run server `npm test` (for item 1) and client `npm test`, `npm run lint`, `npm run build`. All pass.
5. If the code does not match this prompt, STOP and report.
6. Finish with: changed files, full diff, results.

READ FIRST: server services/teamService.js (toAgent, listAgents, getAgent). Client src/pages/admin/team/Team.jsx, AgentDetailsModal.jsx, AgentStatusBadge.jsx, PresenceBadge.jsx, agentFormat.js, team.css, src/store/thunks/teamThunk.js, src/services/apiPath.js, src/components/shared/ConfirmationModal/useConfirmation.jsx, src/helpers/formatTime.js.

SERVER (small):
1. toAgent adds invitationStatus: status pending_verification → (inviteExpiresAt > now ? 'sent' : 'expired'); any other status → 'accepted'. Also inviteExpiresAt (ISO) for pending agents. listAgents and getAgent select '+inviteExpiresAt'. Add a test.

CLIENT:
2. Table columns in this order: Agent (avatar + name, with PresenceBadge moved in as a small dot), Email, Phone (agent.phone or '—'), Account status (AgentStatusBadge), Invitation status (new InvitationStatusBadge: Sent / Expired / Accepted), Last login (lastSignIn), Created (formatDate), Actions. Keep the responsive hide-* classes sensible on small screens.
3. Put the action rule in agentFormat.js as an exported actionsFor(agent) and use it for the row buttons AND AgentDetailsModal:
   - pending_verification: View, Edit, Resend invitation, Delete
   - active: View, Edit, Deactivate, Delete
   - inactive: View, Edit, Activate, Delete
4. Resend invitation: sendAgentSetupCode(id) → toast "Invitation sent to {email}"; a 429 shows the server message. Refresh the row (invitationStatus may change from expired to sent).
5. Activate: confirmation (useConfirmation, not irreversible) → new thunk activateAgent(id) (POST team/agents/:id/activate) → replace the row; if the response has needsInvitation → info toast "Agent moved to Pending. Resend the invitation."
6. Stat cards: Total, Active, Pending, Inactive, Never signed in.
7. AgentDetailsModal: phone, account status, invitation status + expiry (pending), last login, created; an "Active sessions" section for active agents (fetchAgentSessions) listing device, IP, last used, with "Sign out" per row and "Sign out everywhere" (revokeAgentSession / revokeAllAgentSessions) behind a confirmation; buttons follow actionsFor().
8. All new strings in src/locales/en.json.

TESTS (vitest): src/pages/admin/team/agentFormat.test.js — actionsFor for all three statuses (exact lists), and the invitation status label helper. Existing tests stay green.

===== PROMPT END =====

## Tumhara manual check
- [ ] Table me 8 columns: Name, Email, Phone, Account Status, Invitation Status, Last Login, Created, Actions
- [ ] Pending row: sirf View / Edit / Resend / Delete (Deactivate nahi)
- [ ] Active row: View / Edit / Deactivate / Delete
- [ ] Inactive row: View / Edit / **Activate** / Delete
- [ ] Compass me pending agent ka `inviteExpiresAt` purana karo → "Expired" badge → Resend → "Sent"
- [ ] Active agent ke details → 2 browsers se login hai to 2 sessions → ek "Sign out" → wahi browser logout
- [ ] Mobile width (DevTools) par table toot nahi rahi

## Commit
chatbot-server: `git commit -am "feat(team): invitation status on agents"`
chatbot-react: `git commit -am "feat(team): agent table columns, status-based actions, sessions panel"`
