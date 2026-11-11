# 17 — Complete QA, Security & Regression (Doc §15, §16, §17)

**Tumhare liye:** Aakhri step. AI har checkbox ko ek automated test se map karega. Jo test se cover nahi hota wo "MANUAL" list me
aayega — wo tum browser me karoge. Kuch fail ho to AI pehle report karega, chupchaap fix nahi karega.

===== PROMPT START =====

You are working in the Vartiq repo (chatbot-ai): chatbot-server (`npm test`, `npm start`) and chatbot-react (`npm test`, `npm run lint`, `npm run build`, `npm run preview`). Branch feature/agent-auth contains the Agent Management & Authentication work (invitation-only agents, sessions with 15-minute access + 7-day rotating refresh tokens, socket bound to session, logout/session revoke, activate/deactivate, agent table, role checks).

RULES
1. Do NOT fix anything silently. Report every failure with its cause first; fix only after the report, in a separate commit, and re-run everything.
2. Do not weaken or delete a test to make it pass.
3. Finish with the tables below.

DO:
1. Run chatbot-server `npm test`; chatbot-react `npm test`, `npm run lint`, `npm run build`. Paste the summaries and compare with the step-01 baseline (new failures vs pre-existing).
2. Map every item to the automated test that covers it (file + test name) or mark MANUAL:
   FUNCTIONAL: admin can create an agent; duplicate email rejected; agent created as Pending; invitation email sent; valid invitation link opens; expired link rejected; reused link rejected; password confirmation validated; password stored hashed; agent becomes Active; agent can sign in; refresh works after the access token expires; logout works.
   SECURITY: pending agent cannot sign in; inactive agent cannot sign in; inactive agent's old access token rejected; inactive agent's refresh token rejected; inactive agent's live socket disconnected; inactive agent cannot call protected APIs; expired tokens rejected; revoked tokens rejected; agent cannot call admin APIs; password never stored in plain text; invitation token cannot be reused; multiple sessions handled separately; reactivation does not revive old tokens; refresh-token reuse revokes the session.
   REGRESSION: admin login; admin dashboard; agent CRUD; agent inbox; real-time messaging; Socket.IO authentication; email notifications; token refresh; logout; frontend production build; backend production server; MongoDB data saved correctly (sessions TTL, no raw tokens).
3. Production-like smoke: start the API with NODE_ENV=production and the real .env (if SMTP is missing, the expected 503 on agent create is fine — note it), and the client with `npm run build && npm run preview`. Check: login sets both cookies (Secure when production/COOKIE_SECURE says so; refresh cookie Path=/v1/auth); a refresh works from the built app; the agent socket connects; logout clears both cookies.
4. Docs: chatbot-server/.env.example documents JWT_ACCESS_EXPIRES_IN and REFRESH_TOKEN_DAYS; chatbot-server README.md describes access token + refresh token + sessions + logout + deactivate/reactivate. Update the README auth section if it is out of date.

OUTPUT:
- Table 1: checklist item → covered by (test) or MANUAL → result.
- Table 2: MANUAL items with exact steps for the developer.
- Open risks (anything you are not sure about).

===== PROMPT END =====

## Tumhara manual QA script (2 browser: Chrome = Admin, Incognito = Agent)

| # | Kya karna hai | Expected |
|---|---|---|
| 1 | Admin: naya agent create (Mailtrap on) | Pending, email aaya |
| 2 | Incognito: link → email code → password set | Active, "Sign in" button |
| 3 | Wahi link dobara | invalid / expired page |
| 4 | Agent login → inbox | chalta hai |
| 5 | 20 min idle, phir reply | refresh hua, reply gaya |
| 6 | Admin: Deactivate (agent ka inbox khula) | agent turant bahar |
| 7 | Agent dobara login | "inactive" |
| 8 | Admin: Activate → agent purane password se login | chalta hai |
| 9 | Agent: `/admin/team` URL | inbox par redirect |
| 10 | Agent: Logout → Back button | sign-in page, data nahi |
| 11 | `npm run build` (client) | success |

Sab ✅ → dono repos me PR banao, description me Table 1 paste karo.

## Commit
Sirf agar fix hua: `git commit -am "fix: <jo fix hua>"`. Phir `git push -u origin feature/agent-auth` (dono repos).
