# Vartiq – API server

Express 5 + MongoDB (Mongoose) backend for the `chatbot-react` app.

Replies are manual: the server never generates an answer. Customer messages (website chat, Messenger, Instagram, WhatsApp, Email) are stored
and pushed to the team's inbox; a teammate writes every reply.

## Setup

```bash
npm install
cp .env.example .env   # then fill MONGO_URI and JWT_SECRET
npm run dev            # http://localhost:5000/v1
```

In `chatbot-react/.env` set `VITE_API_BASE_URL=http://localhost:5000/v1` and restart Vite.

**MongoDB must be a replica set.** A message and its conversation preview are saved in one transaction, which a standalone
`mongod` cannot do. Atlas clusters are replica sets already. For a local database start `mongod --replSet rs0`, run
`rs.initiate()` once in `mongosh`, and add `?replicaSet=rs0` to `MONGO_URI`. The server refuses to start on a standalone
server and says so (`config/db.js`); the tests use an in-memory one-node replica set.

The database starts empty (only the default help-center categories are created). There is no public sign-up
endpoint: create the first administrator in the database (below), then that admin invites agents.

### First administrator

Run once from `chatbot-server/` (uses `MONGO_URI` from `.env`; change the name, email, password and workspace). It goes
through the User model, so the password is hashed; inserting a plain document with `mongosh` would store it unhashed and
the login would fail.

```bash
node --env-file=.env --input-type=module -e "
import mongoose from 'mongoose'
import User from './models/user.model.js'
await mongoose.connect(process.env.MONGO_URI)
await User.create({ name: 'Admin', email: 'you@example.com', password: '<choose-a-strong-password>', role: 'admin', workspace: 'Your company' })
await mongoose.disconnect()"
```

The admin signs in at `/admin/login` (`POST /v1/auth/admin/login`). Agents are never self-registered: the admin invites
them from Team (`POST /v1/team/invite`, or `POST /v1/team/agents`). With no password given, the agent gets an emailed
6-digit code (valid 10 minutes) to choose a password, and signs in at `/agent/login`. If email is not configured the code
is printed in the server log instead. Forgotten passwords use `/forgot-password`.

| Script               | What it does                                   |
| -------------------- | ---------------------------------------------- |
| `npm run dev`        | Start with auto-restart on file changes        |
| `npm start`          | Start for production                           |
| `npm test`           | API + socket tests on an in-memory MongoDB (never touches `MONGO_URI`) |
| `npm run migrate:roles` | One-time: rewrites old capitalised roles (`Administrator`, `Agent`, `User`) to `admin`, `agent`, `user`. Run it once before deploying this version; safe to run again |
| `npm run migrate:messages` | One-time: moves messages saved inside conversations into the `messages` collection (see Messages) |

## Troubleshooting

- **"Could not connect to any servers in your MongoDB Atlas cluster"** – your current public IP is not on the
  Atlas allowlist. Add it in Atlas → Network Access.
- **`querySrv ECONNREFUSED`** – Node is using a DNS server that cannot resolve Atlas SRV records. Set
  `DNS_SERVERS=8.8.8.8,1.1.1.1` in `.env`.

## Structure

```
app.js                 Express app, middleware, health checks, startup and graceful shutdown
worker.js              background-job worker process (npm run worker; needs REDIS_URL)
config/                env.js (the only place that reads process.env), MongoDB and optional Redis connections
routes/index.js        list of every feature router, mounted under /v1 (also used by the tests)
routes/<feature>/      Express routers: path → authorize → (limiter) → yupValidator → (idempotent) → duplicate guard → controller
controllers/           HTTP only: read req, call one service method, sendResponse
services/              Business logic and database access (no req/res)
models/                Mongoose models (toClient plugin: _id → id, dates → ms timestamps)
validations/           yup request schemas (schemas.js) and the middleware that runs them
middleware/            verifyToken, requireRole, rate limiters, timeout, idempotency keys, duplicate guard, error handler
queues/                BullMQ queues and workers with an in-process fallback; queue monitoring
jobs/                  what each background job does (campaign sends, emails)
helpers/               constants, conversation access rules, Messenger, JWT/email helpers, metrics and alerts
socket/                Socket.IO: live inbox updates, presence and inbox actions
utils/sendResponse.js  the shared { success, message, data } reply
locales/en.json        response messages (i18n)
view/template/         email templates
tests/                 node:test suites on an in-memory MongoDB
docs/                  request-protection.md: rate limits, idempotency, queues and monitoring per route
```

Every response has the shape `{ success, message, data }`.

### Adding an endpoint

1. Schema in `validations/schemas.js`, permission in `helpers/constant.js` if it is a new kind of action.
2. Service method in `services/<feature>Service.js`: throw `helper.httpError(status, 'i18n.key')` for expected
   failures. Anything else becomes a logged 500 in `middleware/errorHandler.js`.
3. Controller method that calls it and replies with `sendResponse`; Express 5 forwards async errors on its own.
4. Route in `routes/<feature>/<feature>Router.js`. A new feature router is added to `routes/index.js`.
5. Message keys in `locales/en.json`, then a test in `tests/`.

## Endpoints (prefix `/v1`)

🔒 = requires a signed-in session: the httpOnly `chatbot_session` cookie (the browser app) or `Authorization: Bearer <token>` (API clients, tests) · 👤 = requires the visitor's `X-Visitor-Token` (returned by `/widget/chat/start`)

Live updates use Socket.IO on the same host and port: agents connect with their sign-in cookie (the browser app, from an allowed origin) or `auth: { token }` (API clients) and receive
`conversation:upsert` (only for conversations they may access) and `conversation:remove` (one was reassigned away
from them); website visitors connect with `auth: { visitorToken }` and receive `widget:message` / `widget:status`
(`{ status, canRate }`).

Live presence while a conversation is open: an agent emits `conversation:join` / `conversation:leave` and
`conversation:typing` (`{ conversationId, typing, isPrivate }`); the agents viewing it get `conversation:presence`
(`{ conversationId, viewers: [{ id, name, typing: 'reply' | 'note' | null }] }`) and `conversation:visitor-typing`.
The visitor emits `visitor:typing` (boolean) and gets `widget:typing` (`{ typing }`, public replies only, no names).
Typing events are limited to 8 per second per socket.

Team availability: an agent switches online / busy / offline with `PUT /profile/availability`. Every signed-in dashboard gets
`team:presence` (`{ members: [{ id, availability, presence }] }`, the whole team each time) when anyone connects, leaves or
switches or a conversation starts, moves or ends: `availability` is what the agent chose and `presence` is what the team sees.
It follows the work: an agent who chose online shows `busy` while they have an open conversation and `online` when they have
none; `busy` stays busy; `offline`, or no live inbox connection, shows `offline`. Automatic assignment only picks agents who
are connected and chose online (an agent with chats is still picked, so new chats are shared out by load).

Assignment rules (`services/agentCapacity.js`, `services/assignmentService.js`), enforced on the server for automatic and manual
assignment alike:
- **Heartbeat:** the server pings every dashboard connection (`SOCKET_PING_INTERVAL_MS` / `SOCKET_PING_TIMEOUT_MS`, 10 s + 10 s by
  default) and closes one that stops answering, so a dead browser or network shows offline within about 20 s.
- **Limit:** an agent holds at most `maxActiveConversations` open conversations: their own value (Team → edit agent), else the
  workspace's (Settings → General, `PUT /workspace/update` `assignment.maxActiveConversations`, default 10, 1 - 100). Only open
  conversations count.
- **Automatic** (new Messenger / Instagram / WhatsApp / email conversations, and the "no reply" timer): only agents who are
  connected, chose Online and are below their limit. The lightest load (open ÷ limit) wins; equal loads take turns, the agent given
  one longest ago first (`lastAssignedAt`). Nobody eligible: the conversation stays in the unassigned inbox.
- **Manual** (`POST /conversations/assign`, by an admin or an agent): the assignee must be connected and not Offline (409
  `assignment.agent_offline`) and below their limit (409 `assignment.agent_full`). A Busy agent may be given one by hand. An agent
  assigning to themselves needs no live socket but cannot be Offline or full. A conversation that is not open does not count
  against the limit, and handing it to the agent who already holds it changes nothing.
- **No duplicates / races:** the write only applies while the assignment is still what was checked (409
  `conversation.assignment_changed`), automatic decisions run one at a time in a process, and after every write the agent's open
  conversations are counted again in a fixed order (`assignedAt`, then id), so two requests for the last free place cannot both
  succeed on any API process; the one that does not fit is taken back.

Inbox actions over the socket (the dashboard uses them while connected, REST otherwise): an agent emits
`conversation:send-message` (`{ conversationId, text, isPrivate? }`) or `conversation:read` (`{ conversationId }`) with an
acknowledgement callback, and gets `{ ok: true, data }` (the same `data` as the REST endpoint) or
`{ ok: false, error, message }` with `error` one of `invalid`, `unauthorized`, `forbidden`, `not_found`, `conflict`,
`failed`. Each action re-checks the session, the role permission (`conversation:reply` / `conversation:view`) and the
conversation access rules below, so a foreign conversation answers `not_found` like the REST 404.

Socket sessions: an agent socket is closed by the server (`io server disconnect`) when its JWT expires, when the
account is deactivated, or when an action finds the session no longer valid; the dashboard then signs out. `widget:*`
events go to the visitor only; agents always get changes through the per-agent `conversation:upsert`.

With `REDIS_URL` set, the Socket.IO Redis adapter links the API processes: `conversation:upsert` / `remove`, `widget:*`,
presence, typing and session disconnects reach clients connected to any process, and `worker.js` can push the same
events through the Redis emitter. Without `REDIS_URL` all of this stays inside the one process, as before. While Redis
is unreachable each process still serves its own clients; presence and "who is online" then cover only that process.
On shutdown the API drops its sockets without signing anyone out, and the browsers reconnect.

### Messages

Messages are in their own `messages` collection (one document per message, indexed by conversation and time), not
inside the conversation, so a long chat never nears MongoDB's 16 MB document limit. The conversation keeps a short
summary (`messageCount`, `firstMessage`, `lastMessage`, `lastPublicMessage`; text cut to 200 characters) that
the inbox list shows without reading the messages. Always save a message through `saveMessage` in
`services/messageService.js`: it stores the message and the updated conversation (count, first / last message, and the
changes you pass: unread, status, ...) in ONE MongoDB transaction, so the thread and its preview never disagree. Saves of
the same conversation take turns (and retry if another writer got in first), so two replies at once both land and the count
stays right.

Inbox search (`q`) matches contact name / email and tags as typed (any part of the text), and message text (notes included)
through a MongoDB text index on `messages.text`, so it no longer tests every message with a pattern. Message text is matched
as whole words and as one phrase (`ticket #4521` needs both, in that order; `invoi` does not find `invoice`). At most
`inboxPaging.searchLimit` (2000) matching contacts / conversations are used, as before.

Data saved before this change has its messages inside the conversation. Move them once, after deploying:

```bash
npm run migrate:messages   # uses MONGO_URI from .env; safe to run again
```

Until it has run, those conversations show no history. Back up the database first.

A Messenger, Instagram or WhatsApp reply is saved first with `delivery: 'pending'`, then sent to Meta in the background and marked
`'sent'` or `'failed'` (with a readable `deliveryError`); agents get each change as a `conversation:upsert` push, so a failed
reply is never lost and can be retried. A reply stuck in `pending` for over a minute (the server stopped mid-send) can be
retried too. Website replies and private notes are always `'sent'`.

WhatsApp then reports back through its webhook (`messages` field, `statuses`): a reply moves on to `'delivered'` (reached the
customer's phone) and `'read'`, and a `failed` report marks it `'failed'` with WhatsApp's reason, so it can be retried. The state
only moves forward (`sent` → `delivered` → `read`), so a late or repeated report changes nothing. No new Meta setting is needed.

### Instagram and WhatsApp inboxes

Both work like Messenger: Meta calls a public webhook, the server checks `X-Hub-Signature-256` with the app secret, and every
customer message becomes a message of that customer's latest conversation (`services/inboundService.js`, shared by the three
channels), assigned to the online agent with the fewest open chats and pushed live to the agents. An ad the customer came from
(Click-to-message) is kept on the conversation (`adReferral`) and shows as the "Ad:" badge and filter. Agents reply by hand.

| | Instagram | WhatsApp |
| --- | --- | --- |
| Webhook (callback URL + verify token shown in Settings → Inboxes) | `/v1/webhooks/instagram`, subscribe to `messages` | `/v1/webhooks/whatsapp`, subscribe to `messages` |
| You paste | Page access token of the Page linked to the Instagram account, app secret | Phone number ID, WhatsApp Business Account ID, a permanent system-user token, app secret |
| Customer is identified by | `Contact.instagramId` (IGSID) | `Contact.whatsappId` (phone number, digits) |
| Reply window | 24 hours after the customer's last message | 24 hours after the customer's last message |

- Instagram needs a professional account linked to a Facebook Page and "Allow access to messages" turned on in the Instagram app.
- A reply outside the 24-hour window is refused by Meta; it stays in the thread as `failed` with the reason.
- **WhatsApp templates** (the only way to write first or after 24 hours): an admin creates them in Settings → Inboxes → WhatsApp →
  Templates. A text template (message with `{{1}}` variables, optional footer, a sample value per variable) is sent to Meta for
  approval and saved as `PENDING`; **Sync with Meta** copies the review state (`APPROVED`, `REJECTED` with the reason ...) back and
  also lists templates made in Meta Business Manager (those with a header or buttons are marked `supported: false`). Meta owns the
  list: a template deleted there disappears here at the next Sync. Creating and listing need the `whatsapp_business_management`
  permission on the token. Meta's rules are checked before it is asked (`helpers/whatsappTemplate.js`): numbered variables 1..n,
  none at the start or end, a sample for each, body up to 1024 characters, footer up to 60.
- **Not built yet:** sending a template from the inbox (agents), starting a chat with a number that never wrote, template headers /
  buttons, images / files / voice notes (a label like "[image attachment]" is saved), and several accounts per channel.
- Ids and field names used here follow Meta's Graph API at the time of writing; check them against the current Meta docs
  when you set up (Meta renames dashboard labels and permissions often).

### Email inbox

Settings → Inboxes → Email connects ONE support mailbox (for example support@yourcompany.com):

- **Reading:** every `EMAIL_POLL_SECONDS` (default 60) `services/emailService.js` signs in over IMAP and imports the mail that
  arrived after connecting (tracked by IMAP UID; nothing is marked read, moved or deleted, and older mail is not imported). A mail
  that answers an earlier one (`In-Reply-To` / `References`, matched with the `externalId` of our saved messages) joins that
  conversation and reopens it; any other mail opens a new conversation (inbox `Email`, the subject kept on it), assigned like a
  Messenger chat. Quoted earlier mails are cut from the text. Auto-replies, bulk / list mail and mail from the mailbox itself are
  skipped, and a mail seen twice (same `Message-ID`) is saved once.
- **Replying:** an agent's public reply is saved as `pending` and sent in the background from the same mailbox over SMTP as
  `Re: <subject>`, threaded under the customer's latest mail, then marked `sent` or `failed` (with a reason, and a retry
  button), exactly like a Messenger reply. Private notes are never mailed.
- **Settings:** IMAP host / port and SMTP host / port, the address, an optional separate login and the password (Gmail and
  Outlook need an app password). Both sign-ins are checked before anything is saved; the password is stored encrypted
  (`ENCRYPTION_KEY`) and never returned. A host that is, or resolves to, a private address (127.x, 10.x, 192.168.x, 172.16-31.x,
  link-local) is refused unless `ALLOW_PRIVATE_MAIL_HOSTS=true`, so "Connect email" cannot aim the server at its own network.
- **Not built yet:** attachments and HTML (only the text part is read; a mail is cut at 2 MB), several mailboxes, IMAP IDLE
  (push instead of a one-minute check) and OAuth sign-in.

### Conversation access

Every conversation endpoint first checks the role permission (401 without a valid token, 403 without the permission),
then limits the query to what the user may access (`helpers/conversationAccess.js`):

- **Admin** – every conversation in the workspace. Admins run the dashboard but never answer customers: sending a public
  reply or retrying a failed one is refused (403, `conversation:public_reply` is agent-only), private notes, status, tags,
  urgency and assigning to an agent are allowed. Only agents can be assignees, and automatic routing only picks agents.
- **Agent** – conversations assigned to them, plus the unassigned queue (`conversation:queue` permission). They can
  reply, add private notes, change status, tag, set urgency, mark read and assign (claim from the queue or hand their
  own over). They can use quick replies but not edit them; Insights is admin only.

A conversation outside the user's access answers 404, exactly like a missing one. Socket room joins use the same rule.

| Method | Path                            | Notes                                         |
| ------ | ------------------------------- | --------------------------------------------- |
| POST   | `/auth/admin/login`             | Admin, agent or an approved demo account (no public sign-up, no user accounts); rate limited. Replies `{ user }`; the session is the httpOnly cookie, the JWT is never in the JSON |
| POST   | `/auth/forgot-password`         | Emails (or logs) a 6-digit code, 10 min       |
| POST   | `/auth/verify-reset-code`       | `{ email, code }`, 5 wrong tries max          |
| POST   | `/auth/reset-password`          | `{ email, code, password }`                   |
| POST   | `/auth/logout` 🔒               |                                               |
| GET    | `/auth/me` 🔒                   | Signed-in user `{ user }` (any role); the dashboard checks its saved role with it |
| GET    | `/profile` 🔒                   |                                               |
| PUT    | `/profile/update` 🔒            | `{ name, email, workspace? }`; `workspace` is applied for an admin only (ignored for an agent) |
| PUT    | `/profile/availability` 🔒      | `{ availability: 'online' \| 'busy' \| 'offline' }`; busy and offline agents get no automatic assignments |
| PUT    | `/profile/preferences` 🔒       | `{ messageSignature, signatureEnabled, notificationSound: { enabled, tone, when } }`; the signature is added under the agent's public replies |
| PUT    | `/profile/avatar` 🔒            | `{ avatar }`: `''` removes it, else a JPEG/PNG/WebP data URL up to 70,000 characters |
| POST   | `/profile/change-password` 🔒   | `{ currentPassword, newPassword }`; signs the account out on every other device. Replies `{ user }` and sets a fresh cookie |
| POST   | `/marketing/demo-request`       | Public form, rate limited. Always answers `{ received: true }`; a repeat (open request, existing account, rejected within 30 days) is ignored without saying so |
| GET    | `/demo-requests/list` 🔒        | Admin: `?status=&q=&before=&limit=`, paged newest first |
| POST   | `/demo-requests/approve` 🔒     | Admin: `{ id }`. Creates a time-limited `demo` account (14 days) and emails a password-setup code (72 h) |
| POST   | `/demo-requests/reject` 🔒      | Admin: `{ id, reason? }` |
| POST   | `/demo-requests/revoke` 🔒      | Admin: `{ id }`. Ends an approved demo at once |
| POST   | `/demo-requests/status` 🔒      | Admin: `{ id, status: new | contacted }`, open requests only |
| POST   | `/demo-requests/history` 🔒     | Admin: `{ id }`. The audit trail of the request |
| POST   | `/demo-requests/delete` 🔒      | Admin: `{ id }` |
| GET    | `/audit/list` 🔒                | Admin only, read-only: `?action=&actor=&target=&targetType=&from=&to=&tzOffset=&before=&limit=`, newest first, paged by cursor |
| POST   | `/widget/chat/start`            | Visitor starts a live chat (name, email, text) |
| GET    | `/widget/chat` 👤               | Visitor's chat, restored after a refresh      |
| POST   | `/widget/chat/messages` 👤      | Visitor sends a message to the team           |
| POST   | `/widget/chat/rating` 👤        | `{ score: 1–5, comment? }` once per resolution; 409 otherwise |
| GET    | `/channels` 🔒                  | Inbox status + the Meta webhook URL / verify token of Messenger, Instagram and WhatsApp |
| POST   | `/channels/messenger/connect` 🔒 | `{ pageAccessToken, appSecret }`, checked with Meta |
| POST   | `/channels/instagram/connect` 🔒 | Admin: `{ pageAccessToken, appSecret }`; finds the linked Instagram account and subscribes the Page |
| POST   | `/channels/instagram/disconnect` 🔒 | Admin: forget the account and its secrets |
| POST   | `/channels/whatsapp/connect` 🔒 | Admin: `{ accessToken, appSecret, phoneNumberId, wabaId }`, checked with Meta |
| POST   | `/channels/whatsapp/disconnect` 🔒 | Admin: forget the number and its secrets |
| GET    | `/channels/whatsapp/templates` 🔒 | Admin: the saved templates, newest first |
| POST   | `/channels/whatsapp/templates` 🔒 | Admin: `{ name, language, category: MARKETING \| UTILITY, body, footer?, examples? }`, sent to Meta for approval (400 with Meta's reason when refused, 409 when the name + language exist) |
| POST   | `/channels/whatsapp/templates/sync` 🔒 | Admin: reload every template and its review state from Meta |
| POST   | `/channels/whatsapp/templates/:id/delete` 🔒 | Admin: delete the template at Meta and here (424 when Meta does not delete it) |
| GET / POST | `/webhooks/instagram`, `/webhooks/whatsapp` | Called by Meta (verification, signed deliveries) |
| POST   | `/channels/email/connect` 🔒    | Admin: `{ address, user?, password, imapHost, imapPort?, imapSecure?, smtpHost, smtpPort?, smtpSecure? }`; checks both sign-ins first (400 with the reason) |
| POST   | `/channels/email/disconnect` 🔒 | Admin: forget the mailbox and its password; imported conversations stay |
| POST   | `/channels/messenger/disconnect` 🔒 |                                            |
| GET    | `/webhooks/messenger`           | Meta webhook verification (`hub.challenge`)   |
| POST   | `/webhooks/messenger`           | Meta message events, `X-Hub-Signature-256` checked |
| GET    | `/conversations/list` 🔒        | One page, filtered on the server: `?status&tab&tag&priority&q&sort&before&limit` (defaults: all statuses, 30 per page, max 100). Admin: all; agent: assigned to them + unassigned queue. Pages follow a cursor: send the `nextCursor` of the last answer as `before` (none = first page; a made-up cursor is a 400). Returns `{ conversations, hasMore, nextCursor }`, no messages; the first page also carries `counts` (per tab, one query) |
| GET    | `/conversations/messages` 🔒    | One thread page, oldest first: `?conversationId&before&limit` (`before` = id of the oldest message already loaded). Returns `{ messages, hasMore }` |
| GET    | `/conversations/overview` 🔒    | Dashboard numbers over every conversation: open / pending / unassigned / unattended, longest waits, per-teammate workload, tags |
| POST   | `/conversations/send-message` 🔒 | Reply or private note                        |
| POST   | `/conversations/retry-message` 🔒 | `{ messageId }`: send a Messenger reply again that failed (409 if it is not failed / stuck) |
| POST   | `/conversations/status` 🔒      | `{ conversationId, status: open/pending/resolved }` |
| POST   | `/conversations/assign` 🔒      | `{ conversationId, assigneeId }`; 409 if someone else assigned it first |
| POST   | `/conversations/read` 🔒        | Clear unread count                            |
| POST   | `/conversations/labels` 🔒      | `{ conversationId, labels: [] }` (≤ 10 tags, replaces them) |
| POST   | `/conversations/priority` 🔒    | `{ conversationId, priority: none/low/medium/high/urgent }` |
| GET    | `/quick-replies` 🔒             | Saved replies for the composer ("/" picker)   |
| POST   | `/quick-replies/save` 🔒        | Admin: `{ id?, shortcut, text }`              |
| POST   | `/quick-replies/delete` 🔒      | Admin: `{ id }`                               |
| GET    | `/reports/overview` 🔒          | Admin: Insights for `?from&to` (YYYY-MM-DD) `&tzOffset`; default last 30 days. Besides the totals, timings, ratings and breakdowns it returns `previous` (the same headline numbers for the period of equal length just before, to show change), `daily` (with the median first reply per day), `hours` (7 weekday rows, Sunday first, of 24 hourly counts of new chats in the viewer's time zone) and `generatedAt` (ms). The dashboard re-reads it every 30 s and after live inbox pushes while "Live" is on |
| GET    | `/reports/export` 🔒            | Admin: same range as a CSV download           |
| GET    | `/team` 🔒                      | Active admins and agents (inbox assign menu)  |
| POST   | `/team/invite` 🔒               | Admin: invite an agent by email               |
| POST   | `/team/remove` 🔒               | Admin: deactivate an agent `{ userId }`       |
| GET    | `/team/agents` 🔒               | Admin: human agents, `?status=active/inactive` |
| POST   | `/team/agents` 🔒               | Admin: `{ name, email, phone?, password? }`; no password = emailed setup code |
| GET    | `/team/agents/:id` 🔒           | Admin: one human agent                        |
| PATCH  | `/team/agents/:id` 🔒           | Admin: `{ name?, email?, phone?, password? }` |
| POST   | `/team/agents/:id/deactivate` 🔒 | Admin: agent can no longer sign in           |
| POST   | `/team/agents/:id/delete` 🔒    | Admin: permanently delete an agent; their open conversations return to the unassigned queue, resolved ones keep the name |
| GET    | `/contacts/list` 🔒             | One page: `?q&before&limit` (default 50, max 100; `before` = the `nextCursor` of the last answer); returns `{ contacts, hasMore, nextCursor }`, and `total` on the first page only |
| GET/POST | `/contacts/unsubscribe`       | Public: the link in every campaign email (a confirm page, then the button / one-click POST) |
| POST   | `/contacts/save` 🔒             | Create, or update when `id` is sent           |
| GET    | `/help-center/articles`         | Drafts included only when signed in           |
| POST   | `/help-center/articles/save` 🔒 |                                               |
| POST   | `/help-center/articles/status` 🔒 | `{ articleId, status: draft/published/archived }` |
| POST   | `/help-center/articles/delete` 🔒 | `{ articleId }`                             |
| POST   | `/help-center/articles/view`    | Public: counts a view (once per visitor per hour) |
| POST   | `/help-center/articles/feedback` | Public: `{ slug, helpful }` for "Was this helpful?" |
| POST   | `/help-center/categories/save` 🔒 | `{ id?, name, description? }`               |
| POST   | `/help-center/categories/delete` 🔒 | `{ id }`; 409 while it has articles      |
| GET    | `/health`                       | No `/v1` prefix                               |

## Production notes

- **One deployment is one company.** Every collection (users, contacts, conversations, messages, settings, campaigns,
  help-center articles) belongs to the one company that runs this deployment, and nothing in a query is scoped by company.
  The `workspace` field on a user is only a display name. This is a decision: do not point a second company at the same
  database, because each of them would see and could change the other's customers and conversations. If a second company
  must ever share a database, add a real `workspaceId` to EVERY collection (and to every index, query, socket room and
  limiter key) before building any more features; running a second deployment with its own database is the other option.
- **One API process.** Run exactly one Node process of the API (`ecosystem.config.cjs` is set to `instances: 1`). This is a
  decision, not an oversight: the following live in the memory of that process, so a second process would disagree with
  the first or repeat its work. Background-job workers (`worker.js`, with `REDIS_URL`) are different: run as many as
  you like, every job is safe to run twice (see the notes at the top of `queues/queue.js`).
  - **Settings caches:** workspace language (`workspaceService.js`), the SLA policy (`helpers/sla.js`) and the auto-resolve
    on/off flag. A change saved through process A is not seen by process B until it restarts.
  - **Timers:** auto-resolve and reassignment (`setInterval`), the Email inbox check (`setInterval`) and snooze
    (`helpers/wakeTimer.js`). Two processes would each fire them, so a conversation could be closed or reassigned twice
    and one mail imported twice. Campaigns are already safe: launching and the scheduler claim an ad set atomically, and
    each contact has a CampaignDelivery row that is claimed before its email goes out, so nobody is emailed twice.
  - **Guards:** the duplicate-submit guard for requests sent without an Idempotency-Key, the rate limiters when
    `REDIS_URL` is not set, and help-center view counts. With two processes those limits double. (Idempotency keys
    are kept in MongoDB, and rate-limit counters in Redis when it is set, so those already hold across processes.)
  - **Live updates (Socket.IO)** no longer stand in the way when `REDIS_URL` is set: the Redis adapter delivers pushes,
    presence and disconnects across processes (see "Live updates" above). Without `REDIS_URL` a push reaches only the
    clients connected to the process that handled the request. Per-socket state (the open conversation, typing, the
    socket's own rate limits, its session timer) lives in the process that holds the socket, which is all it needs.

  Scaling up for load or zero-downtime deploys is therefore a separate piece of work, not a setting. Before running more
  than one process: keep language, SLA and the auto-resolve flag in MongoDB and read them (or invalidate the cache on
  change); make the remaining timers claim their work atomically (`findOneAndUpdate` on a status / `nextRunAt` field, or a
  lock document) so only one process closes a given item, as the campaign scheduler already does; and set `REDIS_URL`
  for the rate limiters and live updates. A restart of the single process loses nothing durable: the timers rebuild from
  MongoDB at startup, and a brief gap means a deploy pauses live pushes for a few seconds.

- Nobody can register through the API. Create the first administrator in the database right after deploying (see
  "First administrator"); the admin then invites agents under `/v1/team/invite` or `/v1/team/agents`. Configure SMTP
  (`.env.example`) so invite and password-reset codes are emailed instead of only logged.
- Use a long random `JWT_SECRET` and restrict the Atlas IP allowlist to your server.
- Set `ENCRYPTION_KEY` (see `.env.example`): the Messenger / Instagram / WhatsApp tokens and app secrets are then saved encrypted in MongoDB
  (`helpers/secretBox.js`) and anything saved earlier is encrypted at the next start. The server warns at startup in
  production while it is missing. Losing the key means reconnecting the Page.
- The browser app signs in with an httpOnly cookie (`chatbot_session`, `helpers/authCookie.js`) and is never given the token:
  login and password change reply `{ user }` only, so a script on the page cannot read or store it. (A request may still
  send a token it minted itself as `Authorization: Bearer`; the tests do.) The cookie session is counted by the write rate
  limit (120 writes a minute per session) like a Bearer one. Set `CLIENT_URL` to the web app's exact
  origin and, when the app and the API are on different sites, `COOKIE_SAMESITE=none` (https only). A request that changes
  data and relies on the cookie must send `X-Requested-With: XMLHttpRequest` from an allowed origin
  (`middleware/csrfGuard.js`), and the socket accepts the cookie only from an allowed origin. Everyone signs in again once
  after this change.
- **Email in production.** With `NODE_ENV=production` and no SMTP settings, password-reset and invite requests fail with 503
  ("Email is not set up on this server") and no code is created. The code is printed in the server log only outside
  production. Set `EMAIL_HOST`, `EMAIL_USER` and `EMAIL_PASS` before going live.
- **Roles and the profile picture.** Run `npm run migrate:roles` once when upgrading: the server now reads the stored role as
  it is and no longer rewrites old ones on every request. The auth check no longer reads the profile picture; only
  `GET /auth/me` and the `/profile` routes load it.
- Requests with a MongoDB operator key (`$ne`, `$gt` ...) in the body, query or URL are refused with 400
  (`middleware/rejectOperatorKeys.js`), on top of the yup validation every route has.
