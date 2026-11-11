# 02 — Session collection (Doc §2: "Agent ke active sessions ko separately manage karna")

**Tumhare liye:** Agent ke saare fields User model me already hain. Sirf "Session" collection missing hai — har login (har device) ka ek record,
jisme refresh token ka **hash** rahega. Is step me sirf model banega, koi login/route nahi badlega.

===== PROMPT START =====

You are working in the Vartiq repo (chatbot-ai). chatbot-server: Express 5, ES modules, Mongoose 8; tests `npm test` (node:test + supertest + mongodb-memory-server, fixtures in tests/helpers/testServer.js).
Agents are Users with role "agent" (models/user.model.js). Status: constant.userStatus = active | inactive | pending_verification.

RULES
1. Do only what this prompt asks. No unrelated refactors, renames or formatting changes.
2. First read the files named below, then list every file you will change/create and why (one line each), then proceed.
3. Match the existing style: file header comment, JSDoc with a "Used in:" line, constants in helpers/constant.js, env in config/env.js + .env.example.
4. Never return, log or store a raw token. Store only hashes.
5. Add tests. Run `npm test` in chatbot-server; everything must pass.
6. If the code does not match this prompt, STOP and report the mismatch.
7. Finish with: changed files, full diff, test summary.

GOAL: add a Session model for later steps (refresh tokens, per-device sign-out). Schema + helpers + tests ONLY. Do not change login, routes, middleware or sockets.

READ FIRST: models/user.model.js, models/otpChallenge.model.js (style of a small model), models/plugins/toClient.js, helpers/constant.js, config/env.js, .env.example, tests/helpers/testServer.js.

CREATE chatbot-server/models/session.model.js ("sessions" collection), one document = one signed-in device:
- user: ObjectId ref 'User', required, indexed.
- refreshTokenHash: String, required, select:false, unique index.
- previousRefreshTokenHash: String, select:false, sparse index. (The hash replaced by the last rotation; used later for a 30-second grace window and reuse detection.)
- rotatedAt: Date, default null.
- expiresAt: Date, required. Absolute end of the session. TTL index { expiresAt: 1 } with expireAfterSeconds: 0.
- revokedAt: Date, default null.
- revokedReason: String, enum from constant (logout, admin, deactivated, password_changed, password_reset, reuse_detected, inactive), default null.
- userAgent: String, trim, maxlength 300, default ''. ip: String, default ''. lastUsedAt: Date, default null.
- timestamps: true. Compound index { user: 1, revokedAt: 1 }.
- static hashToken(raw) → SHA-256 hex (node crypto).
- static newToken() → crypto.randomBytes(32).toString('base64url').
- method isUsable(now = new Date()) → !this.revokedAt && this.expiresAt > now.
- toClient plugin hiding refreshTokenHash and previousRefreshTokenHash.

ALSO:
- helpers/constant.js: `session: { refreshDays: 7, rotationGraceSeconds: 30 }` and `sessionRevokeReason` (frozen map of the enum above).
- config/env.js: read REFRESH_TOKEN_DAYS (default constant.session.refreshDays) as env.refreshTokenDays. Document it in .env.example. Nothing uses it yet.

TESTS: tests/sessionModel.test.js
- the TTL index on expiresAt exists with expireAfterSeconds 0; refreshTokenHash has a unique index.
- hashToken is deterministic, 64 hex chars, never equal to the raw token; newToken gives different values each call.
- refreshTokenHash / previousRefreshTokenHash are not returned by a plain find() and not in toJSON.
- isUsable is false when revoked or expired, true otherwise.
- inserting two sessions with the same refreshTokenHash fails with a duplicate-key error.

DONE WHEN: `npm test` is fully green and no existing behaviour changed.

===== PROMPT END =====

## Tumhara manual check
- [ ] `npm run dev` (server) start hota hai, koi error nahi
- [ ] MongoDB Compass → `sessions` collection abhi khali hogi (index tab mein `expiresAt` TTL aur `refreshTokenHash` unique dikhna chahiye — collection tab banegi jab pehla document aayega; test DB me dikh jayega)
- [ ] Admin login aur inbox pehle jaise chalte hain

## Commit (chatbot-server)
`git commit -am "feat(auth): add Session model for refresh tokens and per-device sessions"`
(nayi file ke liye pehle `git add models/session.model.js tests/sessionModel.test.js`)
