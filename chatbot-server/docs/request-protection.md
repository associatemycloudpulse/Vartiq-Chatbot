# Request protection, background jobs and monitoring

How the API stays correct and responsive when many people press the same button at once: what each layer does, where
it is applied, and how to watch it. Code references are relative to `chatbot-server/`.

## The layers, in request order

| Layer | Where | What it stops |
|---|---|---|
| Button lock + 35 s client timeout | React (`ButtonSpinner`, `services/axiosInstance.js`) | Double clicks from one browser; a button spinning forever |
| Read cache + cancellation | React (`services/httpServices.js` `maxAge`, `useLatestRequest`) | Re-asking for the team list / quick replies on every page visit (reused for 60 s, forgotten after any successful write); a slow old answer replacing a newer one |
| `requestMetrics` | `helpers/metrics.js`, first in `app.js` | Nothing: it measures every request |
| Body size limit (100 kB) | `app.js` (`express.json`), Socket.IO `maxHttpBufferSize` | Oversized payloads |
| `requestTimeout(30 s)` | `middleware/requestTimeout.js` | Requests hanging on a slow database or mail server (503) |
| `apiLimiter` | `middleware/rateLimiter.js`, all of `/v1` | Floods from one IP (600/min) |
| `writeLimiter` | same, all of `/v1` | Too many writes from one session (120/min) |
| `rejectOperatorKeys`, `csrfGuard` | `routes/index.js` | MongoDB operator injection, cross-site writes |
| `authorize(permission)` | each route | Signed-out or under-privileged callers |
| `heavyLimiter` and friends | each heavy / auth route | Expensive actions repeated (10/min/session), reset-code abuse |
| `yupValidator(schema)` | each route | Malformed input; trims, lowercases, caps lengths and array sizes |
| `idempotent(scope)` | each create / save / send route | The same request saved twice (retries, lost answers, two processes) |
| `preventDuplicateSubmit` | each sensitive write | Identical requests in flight in this process (requests without a key) |
| Atomic claims + unique indexes | services, models | Two copies racing past every layer above |
| Background jobs | `queues/queue.js`, `jobs/processors.js` | Slow work (campaign sends, emails) holding a request open |

All counters (rate limits, idempotency keys, queues) work without Redis. With `REDIS_URL` set, rate-limit counters and
job queues move to Redis and are shared by every process, and Socket.IO pushes reach clients on every API process
(Redis adapter; `worker.js` pushes through the Redis emitter); idempotency keys are always in MongoDB.

## Route checklist

Every `/v1` route also passes `requestTimeout`, `apiLimiter`, `rejectOperatorKeys` and `csrfGuard`; every signed-in
write also passes `writeLimiter`. The table lists what each route adds. Idempotency scopes are in quotes.

| Route | Extra rate limit | Idempotency | Duplicate guard | Background job / other |
|---|---|---|---|---|
| POST /auth/admin/login | auth (30/15 min/IP) | | | |
| POST /auth/forgot-password | auth + 5/hour per email | | yes | email queued (`emails`) |
| POST /auth/verify-reset-code | auth + 20/15 min per email | | | code locks after wrong tries |
| POST /auth/reset-password | auth + 20/15 min per email | | yes | |
| POST /profile/change-password | auth | | yes | |
| POST /workspace/delete | auth | | yes | |
| POST /marketing/demo-request | public form (20/min/IP) | "demo-request-create" | yes | one open request per email (unique index); repeats are ignored silently; audit |
| POST /widget/chat/start | public form | "widget-chat-start" | yes | |
| POST /widget/chat/messages | widget chat (60/min/IP) | "widget-message-send" (server only) | yes | |
| POST /widget/chat/rating | widget chat | | yes | |
| POST /webhooks/* (Meta) | skipped (Meta bursts) | unique message `externalId` | | not queued yet (see "Still open") |
| POST /campaigns/save | | "campaign-save" | yes | |
| POST /campaigns/delete | | | yes | removes delivery rows |
| POST /ad-sets/save | | "ad-set-save" | yes | |
| POST /ad-sets/launch | heavy (10/min/session) | "ad-set-launch" | yes | atomic draft → running; job `campaigns` (one id per ad set); 202 |
| POST /ad-sets/progress | | | | status of a launched ad set |
| POST /ad-sets/cancel | | | yes | atomic scheduled → draft |
| POST /ad-sets/delete | | | yes | removes delivery rows |
| POST /channels/*/connect | heavy | | yes | calls Meta / mail server (timeouts 10–15 s) |
| POST /channels/whatsapp/templates | heavy | "whatsapp-template-create" | yes | calls Meta |
| POST /channels/whatsapp/templates/sync | heavy | | | calls Meta |
| POST /contacts/save | | "contact-save" | yes | unique email / Messenger / Instagram / WhatsApp id |
| POST /contacts/delete | | | yes | |
| POST /conversations/send-message | | "message-send" (REST and socket share it) | yes | |
| POST /help-center/articles/save | | "article-save" | yes | clears the public-list cache |
| POST /help-center/categories/save | | "category-save" | yes | clears the public-list cache |
| GET /help-center/articles (public) | | | | cached 30 s per process |
| GET /demo-requests/list | | | | admin only; paged by cursor (30, at most 100 per page), filtered by status and search on the server; closes expired open requests first |
| POST /demo-requests/approve | heavy (10/min/session) | "demo-request-approve" | yes | atomic claim of the request, then demo account + emailed setup code; undone if the email fails; audit |
| POST /demo-requests/reject | | | yes | atomic claim; audit |
| POST /demo-requests/revoke | | | yes | request → revoked, demo account inactive at once; audit |
| POST /demo-requests/status, /history, /delete | | | status, delete | open requests only (status); audit |
| POST /quick-replies/save | | "quick-reply-save" | yes | unique shortcut |
| GET /reports/export | heavy | | | synchronous CSV (bounded by the 366-day range) |
| POST /team/invite | | "team-invite" | yes | unique user email; email queued |
| POST /team/agents | | "agent-create" | yes | unique user email |
| GET /system/metrics | | | | admin only |
| GET /audit/list | | | | admin only (`audit:view`); read-only, paged by cursor (50, at most 100 per page); filters: action, actor, target, type, day |

Not every write needs a key: status changes, labels, assignment, deletes and toggles set a value, so repeating them
gives the same result.

## Idempotency keys (client side)

`chatbot-react/src/helpers/idempotencyKey.js` gives each form a random nonce when it opens; the key for a submit is the
nonce plus a hash of the body. Resending the same content reuses the key, and the server replays the first answer
(header `Idempotent-Replayed: true`); edited content gets a new key. Forms call `renew()` after a success, so the
same content sent again later on purpose (a relaunch after cancelling) is a new request. Server outcomes are listed at
the top of `middleware/idempotency.js`.

## Background jobs

| Queue | Job | Retries | Repeat-safe because |
|---|---|---|---|
| `campaigns` | `send-ad-set` `{ adSetId }`, id `adset-<id>` | 5, exponential from 30 s | one `CampaignDelivery` row per contact, claimed before its email goes out |
| `emails` | `send` (mail fields), id `reset-…` / `invite-…` | 5, exponential from 10 s; 10/s | fixed job id per code; finished jobs are not kept (they hold the code) |

Without Redis (or while it is unreachable) jobs run in the process that asked for them. With Redis they run in the API
process (default) or in `worker.js` (`QUEUE_WORKERS_IN_API=false`, `npm run worker`, pm2 app `chatbot-worker`), and
any number of workers may run. A job that fails for the last time runs its clean-up (`onFinalFailure`): a campaign is
closed with the unreached contacts counted as failed.

## Demo access

How a visitor gets a demo account, and why a client cannot skip a step. There is no sign-up: an account exists only after an
admin approved a request. Code references are relative to `chatbot-server/`.

| Step | Where | Rule |
|---|---|---|
| Visitor submits the form | `marketingService.createDemoRequest` | Only the validated form fields are stored; status, expiry, account and openKey are set by the server. One open request per email (unique `openKey` index, so two submissions at the same moment still make one). A repeat, an email that already has an account, or one rejected in the last 30 days is not saved; the answer is the same `{ received: true }`, so the form reveals nothing. |
| Admin approves | `approveDemoRequest` | Needs the `demoRequest:manage` permission (admin). The request is claimed in one atomic update (two admins or clicks create one account). Creates a user with role `demo`, `demoExpiresAt` 14 days ahead and a random password nobody knows, then emails a setup code (valid 72 h, stored only as a hash). If the account or the email fails, everything is undone and the request is open again. |
| Requester sets a password | `/forgot-password` with the emailed code | The existing reset flow: 6 digits, 5 wrong tries lock it. |
| Sign-in | `authService.authenticate` | Role must be admin, agent or demo; a demo account must be active and inside `demoExpiresAt` (no end date = never works). |
| Every request | `verifyToken.findActiveUser` | Loads the user from the database (the role is never read from the token or the client): an expired, revoked or inactive demo account is refused at once, with a valid token too. |
| What a demo account can do | `constant.rolePermissions.demo` | Only its own profile. Not listed as a teammate, never assigned a conversation, no live inbox connection. |
| Admin rejects / revokes | `rejectDemoRequest`, `revokeDemoRequest` | Reject keeps an optional reason (admins only); no account is created. Revoke makes the demo account inactive and ends older sessions. |

Statuses: `new` and `contacted` (open), then `approved`, `rejected`, `expired` (an open request nobody decided in 30 days; closed
the next time anyone lists or touches it, or submits the same email) or `revoked`. Only open requests can be decided; a decided
request never changes again except `approved` → `revoked`. Requests saved before expiry existed expire by their age.
The numbers are in `constant.demoRequest` (`helpers/constant.js`).

Every step is written to the audit trail (`models/auditLog.model.js`, `services/auditService.js`): submitted, repeat ignored,
status changed, approved, rejected, revoked, expired, deleted, demo account created, and every demo sign-in (allowed or
refused). An entry holds who did it (the admin's email, or `visitor` / `system`), the target, the client IP and small facts;
never passwords, codes or tokens. A failed audit write is logged but never blocks the action. The admin page shows the trail
of each request (`POST /v1/demo-requests/history`).

Open points: audit entries are not deleted or exported by any job; the unique `openKey` index is created when the server
starts (Mongoose `autoIndex`), and requests saved before it existed have no `openKey`, so they are matched by the duplicate check
in the service instead.

## Audit trail

An append-only record of important administrative and security actions (`models/auditLog.model.js`, written only by
`services/auditService.js`). Each entry has: the actor (the signed-in user, or `visitor` / `system`), the action, the target
(type, id and a short label such as an email or an inbox name), the time, the client IP and a few non-secret facts.

| Area | Actions |
|---|---|
| Demo access | `demo_request.created`, `duplicate_ignored`, `status_changed`, `approved`, `rejected`, `revoked`, `expired`, `deleted`; `demo_account.created`, `login`, `login_denied` |
| Agents | `agent.invited`, `created`, `updated` (field names only), `password_changed`, `deactivated`, `deleted` |
| Conversations | `conversation.assigned`, `reassigned` (by a person), `auto_reassigned` (by the no-reply timer) |
| Sign-in and passwords | `auth.login_failed`, `login_denied`, `password_reset_requested`, `password_reset`, `reset_code_locked`, `password_changed`, `password_change_failed` |
| Workspace and channels | `workspace.updated` (setting names only), `deleted`, `delete_refused`; `channel.connected`, `disconnected` |
| Retention | `audit.pruned` (actor `system`): how many old entries the retention timer deleted, and how old they were |

Never recorded: passwords, reset codes, tokens, app secrets, the values that changed, customer names, emails, phone numbers or
message text. An entry is written after the action succeeded (a refused or failed action leaves none, except where the refusal is
itself the event, such as a wrong password or a refused workspace delete). A failed write is logged and never blocks the action.
Not recorded on purpose: successful staff sign-ins, sign-ins with an email that has no account (it would store text the caller
chose), and the first routing of a brand-new conversation (every inbound message would add a row).

Who can read it: only an admin (`audit:view`, `GET /v1/audit/list`). There is no route, and no permission, to add, change or
delete an entry, and reading is not itself recorded. Deleting the workspace does not delete the trail.

Retention: entries older than `AUDIT_RETENTION_DAYS` (default 365; `0` keeps them for ever) are deleted by a timer in the API
process (`auditService.startAuditPrune`: once at start, then every 6 hours, up to 5,000 per batch until none is left). That
timer is the only thing that deletes entries; each pass that deleted something adds one `audit.pruned` entry (how many, how old),
and that entry is itself kept for the full period. The deletion is permanent: export entries first if they must be kept longer.
Changing the setting applies from the next start; shortening it deletes the older entries at once.

Open points: there is no export of the trail yet (so a long-term copy has to be taken from the database before the retention
period ends); the actor / target text filters scan the matching rows, so use a day range on a very large trail; role changes will need an entry once an API to change a role exists (today a role
can only be set in the database or by the invite / approve flows, which are recorded).

## Errors and logging

Every reply, success or failure, is `{ success, message, data }` (`utils/sendResponse.js`); failures have `data: null`.

| Failure | Status | Message the client gets |
|---|---|---|
| Bad input (yup, bad id or cursor, invalid JSON) | 400 | The first validation message |
| Not signed in / session over | 401 | `auth.*` message; the React app signs out, redirects to sign-in and says why once |
| Not allowed (role, CSRF) | 403 | `auth.forbidden` / `auth.csrf_blocked` |
| Not found, duplicate | 404, 409 | The route's own message |
| Body over 100 kB | 413 | `common.payload_too_large` |
| Rate limited, duplicate submit | 429, 409 | The limiter's message |
| Slow handler | 503 | `common.request_timeout` |
| Anything unexpected | 500 | Always `common.something_went_wrong`; no stack, query or secret leaves the server |

An unexpected 5xx is logged once by `middleware/errorHandler.js` (`logError`) as `[error <id>] METHOD /path -> status user=<id>`
plus the stack. The query string, body, headers and cookies are never logged, and `redactSecrets` blanks tokens, passwords,
bearer headers and database passwords in the text. The same id is sent as the `X-Error-Id` response header, so a report can be
matched to its log line. Errors raised on purpose (`helper.httpError`) carry their own message and are not logged as crashes.

In the React app `getErrorMessage` (`services/errorHandler.js`) turns any failed request into a message: the server's text when
it sent one, else a translated one for timeout, lost connection or the status (401, 403, 413, 429, 5xx), else a generic one;
axios' own texts are never shown. `utils/toastMessage.js` shows one toast per message at a time, and a global
`unhandledrejection` handler (`main.jsx`) turns a missed failure into a toast instead of silence.

## Monitoring

- `GET /health`: liveness (always 200 while the process answers).
- `GET /health/ready`: 503 while MongoDB is not connected; reports Redis as up / down / off without failing on it.
- `GET /v1/system/metrics` (admin): request counts by status, error rate, latency p50/p95/p99, slowest routes,
  rate-limit hits per limiter, duplicate-key errors, duplicate submissions, idempotent replays, timeouts, stalled jobs,
  memory / CPU / event-loop delay, queue counts (waiting, active, delayed = waiting to retry, failed, workers) and the
  alerts firing now. Numbers are per process, for the last 5 and 15 minutes.
- Alerts (`helpers/alerts.js`): checked every minute; logged as `[alert] …` / `[alert resolved] …` and posted to
  `ALERT_WEBHOOK_URL` when set. Thresholds: 5xx rate above 5 % (20+ requests), p95 above 2 s, event-loop p99 above
  500 ms, heap above 85 %, more than 300 rate-limited requests, 5+ request timeouts, any stalled job, Redis
  unreachable, more than 1000 jobs waiting in a queue, 10+ jobs failing for good within a minute.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `REDIS_URL` | empty | Redis for rate limits, job queues and live updates across API processes; empty = memory / in-process |
| `REDIS_PREFIX` | `vartiq:` | Start of every Redis key |
| `QUEUE_WORKERS_IN_API` | `true` | `false` when `worker.js` runs the jobs |
| `WORKER_CONCURRENCY_CAMPAIGNS` / `_EMAILS` | 1 / 5 | Jobs per worker at once |
| `RATE_LIMIT_API_PER_MINUTE` | 600 | Per IP |
| `RATE_LIMIT_WRITES_PER_MINUTE` | 120 | Per signed-in session |
| `RATE_LIMIT_HEAVY_PER_MINUTE` | 10 | Per session, heavy actions |
| `RATE_LIMIT_AUTH_PER_15_MINUTES` | 30 | Per IP, sign-in and reset |
| `RATE_LIMIT_RESET_EMAILS_PER_HOUR` | 5 | Per email address |
| `ALERT_WEBHOOK_URL` | empty | Where alerts are posted |
| `AUDIT_RETENTION_DAYS` | 365 | Days an audit-trail entry is kept; older ones are deleted (`0` = keep for ever) |

## Still open

- **One API process.** Settings caches (language, SLA policy, auto-resolve flag), the auto-resolve / reassignment /
  snooze / mailbox timers and the duplicate-submit guard live in the API process (README, "One API process"). Workers
  scale; the API does not yet. Socket.IO is no longer a reason: with `REDIS_URL` set, live updates work across API
  processes.
- **Meta webhooks on the queue.** A worker can now push the saved message to agents (Redis emitter). What still keeps
  webhooks in the API: new conversations are auto-assigned to an online agent (`onlineAgentIds`), which only a process
  with a Socket.IO server can see, so a queued webhook would assign nobody. Move that check behind the adapter (for
  example a server-side request answered by the API processes) or a Redis presence set before queuing webhooks.
- **Live Redis.** The Redis-backed paths (rate-limit store, BullMQ queues and workers, queue events, Socket.IO adapter
  and emitter) were written against the libraries' APIs and checked with Redis unreachable, but not yet run against a
  live Redis. The Socket.IO paths are also covered by `tests/socketCluster.test.js`, which links two API copies and a
  worker copy through an in-memory pub/sub, not Redis. Try one launch, one password reset and a reply seen from two
  API processes with `REDIS_URL` set before relying on them.
