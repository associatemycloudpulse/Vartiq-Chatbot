# Vartiq

*Conversations made simpler.*

Customer-support platform: marketing site, website live-chat widget, shared inbox for admins and agents,
contacts, help center and reports.

> **Every reply is written by a person.** There is no AI or bot answering customers: a message
> from the website chat or Messenger lands in the shared inbox and a teammate replies by hand. The only automatic
> messages are the optional "closing" message of auto-resolve (Settings) and the routing of new chats to an online
> teammate (`chatbot-server/services/assignmentService.js`); neither generates an answer.

| Folder            | What it is                                                     | Docs                         |
| ----------------- | -------------------------------------------------------------- | ---------------------------- |
| `chatbot-react/`  | Vite + React 19 + Redux Toolkit frontend                       | `chatbot-react/README.md`    |
| `chatbot-server/` | Express 5 + MongoDB API with Socket.IO for live chat           | `chatbot-server/README.md`   |
| `documentation/`  | SRS and work logs                                              |                              |

## Run locally

```bash
cd chatbot-server && npm install && cp .env.example .env   # fill MONGO_URI and JWT_SECRET
npm run dev                                                # http://localhost:5000/v1

cd ../chatbot-react && npm install && cp .env.example .env
npm run dev                                                # http://localhost:5173
```

There is no public sign-up. The first administrator is created directly in the database (command in
`chatbot-server/README.md`, "First administrator") and signs in at `/admin/login`; that admin then invites agents
from Team (`/admin/team`), and each agent sets a password from the emailed code and signs in at `/agent/login`.

## How a request flows

```
Page component ─dispatch→ store/thunks (createApiThunk) → services/httpServices (axios, auth header)
      ↑                                                              │
 useSelector ← store/slices ←──── { success, message, data } ────────┘
                                                                     ↓
                     chatbot-server: routes → middleware (auth, validation) → controllers → services → models
```

Live updates use Socket.IO on the same host: the server pushes conversation changes, the slices merge them in.

## Decisions

- **One deployment is one company** and **one Node process** per deployment. Details and what to do before changing either:
  `chatbot-server/README.md`, "Production notes".
- The sign-in session is an httpOnly cookie only; the API never returns the token in JSON.

## Tests and CI

`npm test` in `chatbot-server/` and in `chatbot-react/` runs each app's tests. `.github/workflows/test.yml` runs both on every push.

## Configuration

Each app reads its settings from its own `.env` (git-ignored). `.env.example` lists every variable with an
explanation. Never commit `.env`.
"# chatbot-ai" 
