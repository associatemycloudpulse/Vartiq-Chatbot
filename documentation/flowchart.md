# Vartiq – how the project runs

Open this file with the Markdown preview in VS Code (Mermaid is supported by the "Markdown Preview Mermaid Support" extension) or paste a diagram into https://mermaid.live.

## 1. System overview

```mermaid
flowchart LR
  subgraph Clients
    V[Website visitor<br/>chat widget]
    A[Agent / Admin<br/>chatbot-react app]
    P[Public site<br/>home, pricing, contact us, help center]
  end

  subgraph Channels[External channels]
    FB[Facebook Messenger]
    IG[Instagram]
    WA[WhatsApp]
    EM[Customer mailbox<br/>IMAP / SMTP]
  end

  subgraph Server[chatbot-server - Express + Socket.IO]
    MW[Middleware<br/>helmet, CORS, i18n, rate limit,<br/>timeout, CSRF, verifyToken, requireRole]
    R["/v1 routes<br/>auth, conversation, contact, channel,<br/>campaign, team, report, helpCenter,<br/>widget, webhook, workspace..."]
    C[Controllers + yup validation]
    S[Services<br/>conversation, message, inbound,<br/>assignment, campaign, email...]
    SK[Socket.IO<br/>live updates]
    T[Timers<br/>auto-resolve, reassign, snooze,<br/>campaign scheduler, email poller]
  end

  subgraph Infra
    DB[(MongoDB)]
    RD[(Redis<br/>optional)]
    Q[BullMQ queues<br/>emails, campaigns]
    W[Workers<br/>in API or worker.js]
  end

  V -->|REST + socket| MW
  A -->|REST + socket| MW
  P -->|REST| MW
  FB & IG & WA -->|webhook POST| MW
  MW --> R --> C --> S
  S <--> DB
  S --> SK
  SK -->|real-time| V
  SK -->|real-time| A
  S -->|send reply| FB & IG & WA
  EM <-->|poll IMAP / send SMTP| S
  T --> S
  S -->|add job| Q
  Q <--> RD
  Q --> W
  W --> DB
  W -->|SMTP emails, campaigns| EM
  W -.->|Redis emitter| SK
```

Without `REDIS_URL` the API runs every background job itself and rate limits live in memory.

## 2. Startup (app.js)

```mermaid
flowchart TD
  A[npm start / dev] --> B[Load env + i18n]
  B --> C[Express middleware<br/>metrics, helmet, CORS, no-store, JSON body]
  C --> D[Mount /health and /v1 routes]
  D --> E[Create HTTP server + initSocket]
  E --> F[Connect MongoDB]
  F --> G[Check transactions + sync indexes<br/>Contact, Message, Idempotency, CampaignDelivery]
  G --> H[Default help-center categories<br/>load workspace language<br/>encrypt stored channel secrets]
  H --> I[Start timers<br/>auto-resolve, reassign, audit prune,<br/>snooze watcher, campaign scheduler, email poller]
  I --> J{REDIS_URL set?}
  J -- yes --> K[Start BullMQ workers<br/>or leave them to worker.js]
  J -- no --> L[Jobs run inside the API process]
  K --> M[Listen for requests]
  L --> M
```

## 3. A request through the API

```mermaid
flowchart TD
  R[Browser request /v1/...] --> T[30 s timeout]
  T --> L[IP rate limit, then write limit]
  L --> CS[CSRF guard + idempotency / duplicate guard]
  CS --> AU{Needs sign-in?}
  AU -- yes --> VT[verifyToken - JWT cookie] --> RR[requireRole]
  AU -- widget --> VV[verifyVisitor token]
  AU -- webhook --> SIG[Verify Meta signature<br/>raw body HMAC]
  AU -- public --> CT
  RR --> CT[Controller]
  VV --> CT
  SIG --> CT
  CT --> VAL[yup validation]
  VAL --> SV[Service logic]
  SV --> DB[(MongoDB)]
  SV --> SO[Socket.IO broadcast]
  SV --> RES[sendResponse / errorHandler]
```

## 4. A customer message, end to end

```mermaid
flowchart TD
  subgraph In[Inbound]
    W1[Widget visitor sends chat] --> WS[widgetService]
    W2[Messenger / Instagram / WhatsApp webhook] --> IB[inboundService]
    W3[IMAP poller finds new email] --> IB
  end
  WS --> CV
  IB --> CV[Find or create contact<br/>and conversation]
  CV --> MS[Save message in MongoDB]
  MS --> AS[assignmentService<br/>pick an agent]
  AS --> BR[Socket.IO: broadcast to agents]
  BR --> INB[Agent sees it in Inbox]
  INB --> RP[Agent replies]
  RP --> SM[messageService saves reply]
  SM --> CH{Channel?}
  CH -- widget --> SV2[Socket.IO to visitor]
  CH -- Messenger / IG / WhatsApp --> API[Meta Graph API]
  CH -- Email --> SMTP[SMTP reply]
  INB --> ST[Snooze, resolve, reassign<br/>handled by timers]
```

## 5. Demo request flow (Contact us -> approval)

```mermaid
flowchart TD
  F[Visitor submits Contact us form] --> N[(Saved as new)]
  N --> AD[Admin Demo requests page<br/>auto-refreshes every 10 s]
  AD --> CO[Mark contacted + reply by email]
  CO --> D{Decision}
  D -- approve --> AC[Server creates time-limited demo account<br/>and emails setup code]
  D -- reject --> RJ[Rejected with reason]
  AC --> RV[Can be revoked, or expires]
```

## 6. Frontend (chatbot-react)

```mermaid
flowchart TD
  M[main.jsx -> App.jsx] --> RT[routes/index.jsx - lazy routes]
  RT --> PUB[Public pages<br/>home, features, solutions, pricing,<br/>contact us, help center, legal]
  RT --> AU[Auth pages<br/>login, reset password]
  RT --> LY[AdminLayout / agent layout]
  LY --> PG[Pages: dashboard, inbox, contacts, campaigns,<br/>reports, team, settings, profile,<br/>demo requests, activity log]
  PG --> TH[Redux thunks store/thunks]
  TH --> SVC[services - axios to /v1]
  SVC --> API[chatbot-server]
  PG <-->|live events| SOCK[Socket.IO client]
```
