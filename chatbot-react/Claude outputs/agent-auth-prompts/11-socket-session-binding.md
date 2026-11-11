# 11 — Socket.IO ko Session se bandhna (Doc §11, server)

**Tumhare liye:** Abhi server socket ko **JWT expiry par band** karta hai, aur har inbox action par wahi purana token check karta hai.
15 min access token ke saath iska matlab: har 15 min socket band → client logout.

Fix: socket ki zindagi **session** jitni ho, access token jitni nahi. Handshake par access token valid chahiye. Uske baad har action
par check hoga: session zinda hai? user active hai?
Session revoke ho (logout / deactivate / admin) → wahi socket band.

===== PROMPT START =====

You are working in the Vartiq repo (chatbot-ai). chatbot-server: Express 5, ES modules, socket.io 4 with optional Redis adapter/emitter; tests `npm test` (node:test + supertest + socket.io-client; tests/helpers/testServer.js has connectAgent). Existing: services/sessionService.js (findUsableSession, revokeSession, revokeUserSessions), access tokens carry { id, sid } and expire in JWT_ACCESS_EXPIRES_IN (15m).

RULES
1. Do only what this prompt asks. Keep visitor (website widget) sockets exactly as they are.
2. Read the files named below first; list files you will change; then proceed.
3. Match the existing style and keep the multi-process design (fetchSockets / Redis adapter / emitter) working.
4. Never log tokens.
5. Add tests; run `npm test`; all green.
6. If the code does not match this prompt, STOP and report.
7. Finish with: changed files, full diff, test summary.

CURRENT (confirm in socket/index.js): authenticate() verifies the token with findActiveUser, stores it in `sessionTokens`, sets socket.data.sessionExpiresAt = JWT exp; watchSessionExpiry closes the socket at that time; runAgentAction calls findActiveUser(sessionTokens.get(socket)) for every action (this fails once the 15-minute token expires); agent sockets join AGENTS_ROOM and userRoom(id); disconnectUser(userId) closes them on every process.

GOAL: an agent socket lives as long as its SESSION (not the 15-minute access token) and can be closed per session.

CHANGE:
1. Handshake (authenticate): still require a valid, unexpired access token (cookie or auth.token) for an active user with a usable session (findActiveUser). Then set socket.data.sessionId = payload.sid and socket.data.sessionExpiresAt = the session's expiresAt (ms). On connection also join `session:<sid>` (add a sessionRoom() helper next to userRoom()).
2. Per-action check: add `findActiveSessionUser(userId, sessionId)` (export from middleware/verifyToken.js or services/sessionService.js) = user exists, active, not demo-expired AND findUsableSession(sessionId, userId). runAgentAction uses it with socket.data.user._id and socket.data.sessionId; on failure reply unauthorized and socket.disconnect(true) as today. Remove `sessionTokens` if nothing else needs it.
3. watchSessionExpiry: use socket.data.sessionExpiresAt (keep the MAX_TIMER_MS re-arm). When it fires, close the socket.
4. New export disconnectSession(sessionId): `(io ?? emitter)?.in(sessionRoom(sessionId)).disconnectSockets(true)`. Keep disconnectUser.
5. Update the file header comment and JSDoc ("A socket lives as long as its session; it is closed when the session ends, is revoked, or the account is deactivated").

TESTS: tests/socketSession.test.js (use testServer.connectAgent)
- mint an access token with expiresIn '1s' for a usable session, connect, wait 1.5 s: the socket is still connected and an inbox action (for example the 'conversation:read' AGENT_ACTIONS event on a conversation the agent can access) still succeeds.
- set the session's revokedAt in the DB → the next action is refused and the socket disconnects.
- disconnectSession(sid) closes only that session's sockets; the same user's other session stays connected.
- a NEW connection with an expired access token is refused.
- disconnectUser still closes every socket of the user.

===== PROMPT END =====

## Tumhara manual check
- [ ] Abhi bhi `JWT_ACCESS_EXPIRES_IN=1d` rakho (frontend Step 12 me banega)
- [ ] Test ke liye ek baar `.env` me `JWT_ACCESS_EXPIRES_IN=2m` karo → inbox kholo → 3 minute baad customer ko reply bhejo (socket se) → **reply jaana chahiye, socket band nahi hona chahiye**
- [ ] Compass me us session ka `revokedAt` set karo → agla reply fail, socket disconnect
- [ ] Wapas `1d` kar do

## Commit (chatbot-server)
`git commit -am "feat(socket): bind agent sockets to the session, not the access token"`
