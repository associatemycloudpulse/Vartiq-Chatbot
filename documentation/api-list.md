# Vartiq API list

Base URL (production): `https://chatbot-server-rst2.onrender.com/v1`
Base URL (local): `http://localhost:5000/v1`

Source of truth: `chatbot-server/routes/*/*Router.js`. React paths: `chatbot-react/src/services/apiPath.js`.

## 1. How requests work

| Topic | Detail |
|---|---|
| Auth | httpOnly cookie `chatbot_session` set on login (7 days, `JWT_EXPIRES_IN`). `Authorization: Bearer <jwt>` also works for API clients. No refresh-token API: sign in again after expiry. |
| Required header (browser) | `X-Requested-With: XMLHttpRequest` (CSRF guard). Axios sends it already. |
| CORS | Origin must be in `CLIENT_URL`. Credentials are allowed. |
| Optional headers | `Idempotency-Key` (create/save/send endpoints), `language` (response language), `X-Visitor-Token` (website live chat visitors) |
| Body | JSON, max 100 kb. Keys containing `$` are rejected with 400. |
| Response shape | `{ "success": true/false, "message": "...", "data": ... }` |
| Timeout | 30 s per request |
| Status codes | 400 invalid input, 401 not signed in / token invalid, 403 role not allowed, 404 route not found, 409 conflict, 429 rate limited |

Roles: `admin`, `agent`, `demo` (customer demo account). "Auth" below means signed in with the permission shown.

## 2. Health (no /v1 prefix)

| Method | Path | Auth | Use |
|---|---|---|---|
| GET | `/health` | public | Liveness check |
| GET | `/health/ready` | public | Readiness (MongoDB / Redis state), 503 while MongoDB is down |

## 3. Auth

| Method | Path | Auth | Use |
|---|---|---|---|
| POST | `/auth/admin/login` | public, rate-limited | Admin / agent login `{ email, password }`. Sets the cookie, returns `{ user }` |
| POST | `/auth/agent/login` | public, rate-limited | Agent-only login. Sets the access cookie (15 min) and the refresh cookie (7 days) |
| POST | `/auth/refresh` | refresh token (cookie, or `refreshToken` in the body) | Renews an agent session: new access token + new refresh token (rotation); the old refresh token stops working. Any failure: 401 |
| POST | `/auth/customer/login` | public, rate-limited | Approved demo account login |
| POST | `/auth/forgot-password` | public, rate-limited | Email a 6-digit reset code |
| POST | `/auth/verify-reset-code` | public, rate-limited | Check the emailed code |
| POST | `/auth/reset-password` | public, rate-limited | New password with email + code |
| POST | `/auth/logout` | any signed-in | Logout (clears cookie) |
| GET | `/auth/me` | any signed-in | Current user (used to check the session) |

## 4. Invitations (invited agent, public, token in body)

| Method | Path | Use |
|---|---|---|
| POST | `/invitations/status` | Who is invited, what is verified |
| POST | `/invitations/send-code` | Send code to email or mobile |
| POST | `/invitations/verify` | Check one code |
| POST | `/invitations/set-password` | Choose password after both verified |

## 5. Profile (own account, admin / agent / demo)

| Method | Path | Use |
|---|---|---|
| GET | `/profile` | Own profile |
| PUT | `/profile/update` | Update details |
| PUT | `/profile/preferences` | Signature, sounds, etc. |
| PUT | `/profile/availability` | Online / busy / offline (inbox staff only) |
| PUT | `/profile/avatar` | Profile picture |
| POST | `/profile/change-password` | Change password |
| GET | `/profile/verify` | Email / mobile verification state |
| POST | `/profile/verify/send` | Send verification code |
| POST | `/profile/verify/confirm` | Confirm verification code |

## 6. Team

| Method | Path | Who | Use |
|---|---|---|---|
| GET | `/team` | admin, agent | Team list (for assigning chats) |
| POST | `/team/invite` | admin | Invite an agent by email |
| POST | `/team/remove` | admin | Remove a team member |
| GET | `/team/agents?status=active\|inactive` | admin | List agents |
| POST | `/team/agents` | admin | Invite an agent `{ name, email, countryCallingCode, mobileNumber, maxActiveConversations? }`. Always an emailed invitation: there is no password field, and a `password` sent anyway is ignored |
| GET | `/team/agents/:id` | admin | One agent |
| PATCH | `/team/agents/:id` | admin | Update name, email, phone, open-conversation limit. Never the password |
| POST | `/team/agents/:id/send-code` | admin | Email a new setup code |
| POST | `/team/agents/:id/deactivate` | admin | Deactivate (cannot sign in) |
| POST | `/team/agents/:id/delete` | admin | Permanently delete |

## 7. Conversations (inbox)

| Method | Path | Who | Use |
|---|---|---|---|
| GET | `/conversations/list` | admin, agent | List conversations (query filters) |
| GET | `/conversations/messages` | admin, agent | Messages of one conversation |
| GET | `/conversations/attachment` | admin, agent | Download an attachment |
| GET | `/conversations/overview` | admin, agent | Inbox counts |
| POST | `/conversations/send-message` | agent | Reply to a customer |
| POST | `/conversations/retry-message` | agent | Retry a failed message |
| POST | `/conversations/status` | admin, agent | Open / resolve etc. |
| POST | `/conversations/snooze` | admin, agent | Snooze |
| POST | `/conversations/labels` | admin, agent | Set tags |
| POST | `/conversations/priority` | admin, agent | Set urgency |
| POST | `/conversations/assign` | admin, agent | Assign to an agent |
| POST | `/conversations/read` | admin, agent | Mark read |

## 8. Contacts

| Method | Path | Who | Use |
|---|---|---|---|
| GET | `/contacts/list` | admin | List contacts |
| POST | `/contacts/save` | admin | Create / update |
| POST | `/contacts/delete` | admin | Delete |
| POST | `/contacts/history` | admin | Contact history |
| POST | `/contacts/import/check` | admin | Preview a bulk import chunk |
| POST | `/contacts/import` | admin | Import a chunk |
| GET / POST | `/contacts/unsubscribe` | public | Campaign email unsubscribe page / button |

## 9. Campaigns and ad sets (admin)

| Method | Path | Use |
|---|---|---|
| GET | `/campaigns/list` | List campaigns |
| GET | `/campaigns/report` | All campaign numbers |
| POST | `/campaigns/report/detail` | One campaign report `{ id }` |
| POST | `/campaigns/detail` | One campaign |
| POST | `/campaigns/save` | Create / update |
| POST | `/campaigns/delete` | Delete |
| POST | `/campaigns/import/check` | Preview bulk upload |
| POST | `/campaigns/import` | Bulk import (creates drafts) |
| POST | `/ad-sets/audience` | Audience size / preview |
| POST | `/ad-sets/save` | Create / update ad set |
| POST | `/ad-sets/delete` | Delete ad set |
| POST | `/ad-sets/launch` | Start sending (heavy limit) |
| POST | `/ad-sets/progress` | Sending progress |
| POST | `/ad-sets/cancel` | Cancel sending |
| GET | `/track/open/:token.gif` | Public: email open tracking pixel |
| GET | `/track/click/:token` | Public: email link click tracking |

## 10. Channels / inboxes (admin)

| Method | Path | Use |
|---|---|---|
| GET | `/channels` | Connection status of all channels |
| POST | `/channels/messenger/connect` / `disconnect` | Facebook Messenger |
| POST | `/channels/instagram/connect` / `disconnect` | Instagram |
| POST | `/channels/whatsapp/connect` / `disconnect` | WhatsApp |
| POST | `/channels/email/connect` / `disconnect` | Email inbox (IMAP/SMTP) |
| GET | `/channels/whatsapp/templates` | List WhatsApp templates |
| POST | `/channels/whatsapp/templates` | Create template |
| POST | `/channels/whatsapp/templates/sync` | Refresh from Meta |
| POST | `/channels/whatsapp/templates/:id/delete` | Delete template |

## 11. Webhooks (called by Meta, public, POST signed with `X-Hub-Signature-256`)

| Method | Path |
|---|---|
| GET / POST | `/webhooks/messenger` |
| GET / POST | `/webhooks/instagram` |
| GET / POST | `/webhooks/whatsapp` |

Webhook URL to give Meta: `<PUBLIC_SERVER_URL>/v1/webhooks/<channel>`.

## 12. Website live chat widget (public visitors)

| Method | Path | Auth | Use |
|---|---|---|---|
| POST | `/widget/chat/start` | public | Start chat `{ name, email, message }` |
| GET | `/widget/chat` | visitor token | Restore chat |
| POST | `/widget/chat/messages` | visitor token | Send a message |
| POST | `/widget/chat/rating` | visitor token | Rate a resolved chat |

## 13. Help center

| Method | Path | Auth | Use |
|---|---|---|---|
| GET | `/help-center/articles` | public (drafts for admin) | List articles |
| POST | `/help-center/articles/view` | public | Count a view |
| POST | `/help-center/articles/feedback` | public | "Was this helpful?" |
| POST | `/help-center/articles/save` | admin | Create / update article |
| POST | `/help-center/articles/delete` | admin | Delete article |
| POST | `/help-center/articles/status` | admin | Publish / draft |
| POST | `/help-center/categories/save` | admin | Create / update category |
| POST | `/help-center/categories/delete` | admin | Delete category |

## 14. Quick replies

| Method | Path | Who | Use |
|---|---|---|---|
| GET | `/quick-replies` | admin, agent | List |
| POST | `/quick-replies/save` | admin | Create / update |
| POST | `/quick-replies/delete` | admin | Delete |

## 15. Reports, workspace, system, marketing, demo

| Method | Path | Who | Use |
|---|---|---|---|
| GET | `/reports/overview?from&to&tzOffset` | admin | Workspace numbers |
| GET | `/reports/export?from&to&tzOffset` | admin | CSV download (heavy limit) |
| GET | `/workspace` | admin | Workspace settings |
| PUT | `/workspace/update` | admin | Update settings |
| POST | `/workspace/delete` | admin | Delete workspace (asks for password) |
| GET | `/system/metrics` | admin | Requests, queues, alerts |
| GET | `/audit/list` | admin | Activity log (read-only) |
| POST | `/marketing/demo-request` | public, rate-limited | "Book a demo" form |
| GET | `/demo-requests/list` | admin | Demo requests |
| POST | `/demo-requests/status` / `approve` / `reject` / `revoke` / `history` / `delete` | admin | Handle a demo request (approve creates the demo account) |
| GET | `/customer/overview`, `/customer/inbox`, `/customer/inbox/:id`, `/customer/insights` | demo | Read-only sample data |

## 16. Socket.IO (live updates)

Same host as the API without `/v1`, for example `https://chatbot-server-rst2.onrender.com`. Agents connect with the sign-in cookie. Website visitors connect with their visitor token.

## 17. Keys and environment variables

### Backend (Render web service)

| Variable | Use |
|---|---|
| `NODE_ENV` | `production` on Render |
| `PORT` | Set by Render, do not set |
| `CLIENT_URL` | Exact front-end origin(s), comma separated. CORS, cookie and Socket.IO depend on it |
| `PUBLIC_SERVER_URL` | Public HTTPS address of the API, used in Meta webhook URLs and email links |
| `MONGO_URI` | MongoDB Atlas connection string (database `vartiq`) |
| `JWT_SECRET` | Signs login tokens. Rotate if exposed |
| `JWT_EXPIRES_IN` | Login lifetime, default `7d` |
| `VISITOR_TOKEN_EXPIRES_IN` | Website chat visitor token, default `30d` |
| `COOKIE_SAMESITE` | `lax` (same site), `none` (different sites, needs https) |
| `COOKIE_SECURE` | `true` in production |
| `ENCRYPTION_KEY` | 64 hex chars, encrypts Messenger / Instagram / WhatsApp tokens |
| `META_GRAPH_VERSION` | Meta Graph API version, default `v23.0` |
| `BREVO_API_KEY` | Email over HTTPS (Brevo). Use this on Render free, where SMTP is blocked. Needs `EMAIL_FROM` to be a sender verified in Brevo |
| `EMAIL_REPLY_TO` | Optional address that answers to system emails go to |
| `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASS`, `EMAIL_FROM` | SMTP alternative (blocked on Render free); `EMAIL_FROM` is the sender in both modes |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`, `SMS_COUNTRY` | SMS verification codes |
| `REDIS_URL`, `REDIS_PREFIX` | Optional Redis (rate limits, queues, socket scaling) |
| `DNS_SERVERS` | Optional DNS servers when MongoDB SRV lookup fails |
| `AUDIT_RETENTION_DAYS` | Activity log retention, default 365 |
| `ALERT_WEBHOOK_URL` | Optional Slack / Teams alert webhook |
| `RATE_LIMIT_*` | Optional request limits |

### Front end (Render static site, set before build)

| Variable | Use |
|---|---|
| `VITE_API_BASE_URL` | API address, for example `https://chatbot-server-rst2.onrender.com/v1` |
| `VITE_CONTACT_EMAIL` | Address shown on the Contact us page |

Values are baked into the JavaScript at build time, so redeploy after changing them. Never put secrets in `VITE_*` variables.
