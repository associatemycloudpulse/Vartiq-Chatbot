// Socket.IO client for live chat updates from chatbot-server (same host as VITE_API_BASE_URL, without the /v1 path).
// Imported by: layouts/AdminLayout.jsx (agents), store/thunks/conversationThunk.js (inbox actions) and components/chatWidget/ChatWidget.jsx (website visitors).
import { io } from 'socket.io-client'
import { getAuthToken } from './authToken'
import { SESSION_EXPIRED_EVENT } from './errorHandler'
import { onSessionRenewed, refreshSession } from './tokenRefresh'
import { BASE_URL } from './path'

// Module-level sockets (Socket.IO + React Strict Mode): connect/disconnect in effects, never recreate per render.
let agentSocket = null
let visitorSocket = null

// ===== Connection state, for the screens =====
// 'idle' (no socket wanted), 'connecting' (first attempt), 'connected', 'reconnecting' (dropped, retrying) or 'offline' (the browser has no network).
// Read through helpers/useConnection.js. Used in: this file (watch, connect and disconnect functions).
const connection = { agent: 'idle', visitor: 'idle' }
const connectionListeners = new Set()

// Whether each socket should be connected right now (set by connect*Socket, cleared by disconnect*Socket). The wake-up below only revives wanted sockets.
const wanted = { agent: false, visitor: false }

const setConnection = (kind, next) => {
  if (connection[kind] === next) return
  connection[kind] = next
  connectionListeners.forEach((listener) => listener())
}

/**
 * The connection state of the 'agent' or 'visitor' socket. Used in: helpers/useConnection.js.
 */
export const getConnection = (kind) => connection[kind]

/**
 * Calls `listener` whenever either connection state changes; returns the unsubscribe function. Used in: helpers/useConnection.js.
 */
export const subscribeConnection = (listener) => {
  connectionListeners.add(listener)
  return () => connectionListeners.delete(listener)
}

// True while revive() closes a socket itself, so that close is not mistaken for "closed on purpose". Used in: this file (watch, revive).
let reviving = false

// Why a dropped connection is down: no network at all, or the server / network path is not answering yet. Used in: this file (watch, wake-up listeners).
const downState = () => (typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'reconnecting')

/**
 * Keeps `connection[kind]` in step with the socket's own events. Called once when the socket is created.
 * Used in: this file (connectAgentSocket, connectVisitorSocket).
 */
const watch = (kind, socket) => {
  socket.on('connect', () => {
    clearRetry(kind)
    setConnection(kind, 'connected')
  })
  socket.on('disconnect', (reason) => {
    if (reason === 'io client disconnect') {
      if (!reviving) setConnection(kind, 'idle')
      return
    }
    setConnection(kind, downState())
    // The server closed the socket itself: Socket.IO never retries that. An agent socket is looked after by AdminLayout (it renews the session);
    // for a visitor, try again, which is bounded (see scheduleRetry).
    if (reason === 'io server disconnect' && kind === 'visitor') scheduleRetry(kind)
  })
  socket.on('connect_error', () => {
    setConnection(kind, downState())
    // Socket.IO retries by itself only when the connection could not be opened at all. When the server answered and refused the handshake (the
    // access token ended while the tab slept, the account was switched off, the chat is gone) it gives up for good (the socket is no longer
    // "active"), so this takes over.
    if (!socket.active) scheduleRetry(kind)
  })
  socket.io.on('reconnect_attempt', () => setConnection(kind, downState()))
}

// ===== Retrying a refused handshake =====
// Waits 2 s, 4 s, 8 s ... (never more than 30 s) between tries. The agent socket renews the session first (a refused handshake is almost always an expired
// access token); once renewed, onSessionRenewed below opens the socket with the new token. The visitor socket just tries again, a few times: if the
// chat is gone the widget finds that out on its own and starts over. Used in: this file (watch, disconnect functions).
const RETRY_FIRST_MS = 2000
const RETRY_MAX_MS = 30000
const VISITOR_RETRIES = 6
const retry = { agent: { timer: null, attempt: 0 }, visitor: { timer: null, attempt: 0 } }

const clearRetry = (kind) => {
  clearTimeout(retry[kind].timer)
  retry[kind] = { timer: null, attempt: 0 }
}

const scheduleRetry = (kind) => {
  const state = retry[kind]
  if (state.timer || !wanted[kind]) return
  if (kind === 'visitor' && state.attempt >= VISITOR_RETRIES) return
  const delay = Math.min(RETRY_FIRST_MS * 2 ** state.attempt, RETRY_MAX_MS)
  state.attempt += 1
  state.timer = setTimeout(async () => {
    state.timer = null
    const socket = kind === 'agent' ? agentSocket : visitorSocket
    if (!wanted[kind] || !socket || socket.connected) return
    if (kind === 'visitor') {
      socket.connect()
      return
    }
    const outcome = await refreshSession()
    // The server refuses to renew: signed out, like an API 401 (main.jsx listens for this).
    if (outcome === 'denied') window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
    // Renewed: onSessionRenewed has already opened the socket again. No answer: try again later.
    else if (outcome === 'error') scheduleRetry(kind)
  }, delay)
}

// Socket.IO retries on its own timer (up to 8 s apart), and a browser slows the timers of a hidden tab to a crawl, so after a drop the screen can sit
// "reconnecting" for a long while although the network is back. Coming back online or showing the tab again therefore closes the stuck attempt and
// opens a new one now, at most once every few seconds. Used in: this file (wake-up listeners).
const REVIVE_GAP_MS = 3000
const lastRevive = { agent: 0, visitor: 0 }
const revive = (kind) => {
  const socket = kind === 'agent' ? agentSocket : visitorSocket
  if (!wanted[kind] || !socket || socket.connected) return
  // The server closed an agent socket because its access token ended: the session renewal below opens it again with the new token, not this.
  if (kind === 'agent' && closedByServer) return
  if (Date.now() - lastRevive[kind] < REVIVE_GAP_MS) return
  lastRevive[kind] = Date.now()
  reviving = true
  socket.disconnect()
  reviving = false
  if (kind === 'agent') socket.auth = agentAuth()
  setConnection(kind, downState())
  socket.connect()
}

// Sockets that were connected when the page was frozen into the browser's back/forward cache, so they can be reopened
// when the person comes back. Used in: this file (pagehide / pageshow listeners below).
const pausedSockets = []

// Chrome refuses to freeze a page that has an open WebSocket and closes it by force, logging "WebSocket connection ...
// failed: Page entered Back-Forward Cache". Closing the sockets ourselves first avoids that error and lets the page be
// restored instantly; AdminLayout's connect handler then refreshes the inbox after the reconnect.
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', (event) => {
    if (!event.persisted) return
    for (const socket of [agentSocket, visitorSocket]) {
      if (socket?.connected) {
        pausedSockets.push(socket)
        socket.disconnect()
      }
    }
  })
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return
    for (const socket of pausedSockets.splice(0)) socket.connect()
  })

  // No network: say so at once instead of waiting for the next failed attempt. Network back: try again straight away.
  window.addEventListener('offline', () => {
    for (const kind of ['agent', 'visitor']) if (wanted[kind] && connection[kind] !== 'idle') setConnection(kind, 'offline')
  })
  window.addEventListener('online', () => {
    for (const kind of ['agent', 'visitor']) {
      // The browser said "offline" but the socket may never have dropped (its heartbeat had not failed yet): then it is simply connected again.
      if (connection[kind] === 'offline') setConnection(kind, (kind === 'agent' ? agentSocket : visitorSocket)?.connected ? 'connected' : 'reconnecting')
      revive(kind)
    }
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return
    revive('agent')
    revive('visitor')
  })
}

/**
 * Socket.IO server origin derived from the API base URL (e.g. http://localhost:5000/v1 → http://localhost:5000).
 * Used in: this file (connectAgentSocket, connectVisitorSocket).
 */
const socketOrigin = () => new URL(BASE_URL).origin

/**
 * Shared client options: reconnect after network drops; callers call connect() explicitly.
 * Used in: this file (connectAgentSocket, connectVisitorSocket).
 */
const socketOptions = (auth) => ({
  auth,
  // Lets the browser send the httpOnly sign-in cookie that logs an agent in (website visitors use their visitor token).
  withCredentials: true,
  autoConnect: false,
  // Deployed build: long-polling only, because Render's free plan drops the WebSocket upgrade ("closed before the connection is established").
  // Local development keeps both transports.
  ...(import.meta.env.PROD && { transports: ['polling'] }),
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 8000,
})

// The handshake data of the agent socket: the saved access token in the cross-site setup, else nothing (the sign-in cookie identifies the agent).
// Used in: this file (connectAgentSocket, the renewal listener).
const agentAuth = () => (getAuthToken() ? { token: getAuthToken() } : {})

// True after the server closed the agent socket because its access token ended. Used in: this file.
let closedByServer = false

// After the session was renewed the server still knows the old, short-lived token: open the connection again with the new one (the new cookie, or the
// new saved token). Used in: this file (runs once, when the module loads).
onSessionRenewed(() => {
  if (!agentSocket || !(agentSocket.connected || closedByServer || wanted.agent)) return
  agentSocket.auth = agentAuth()
  if (agentSocket.connected) agentSocket.disconnect()
  closedByServer = false
  agentSocket.connect()
})

/**
 * Returns the shared agent socket (creating it once) and connects. The server recognises the agent by the sign-in cookie
 * sent with the handshake. Returns null when nobody is signed in.
 * Used in: layouts/AdminLayout.jsx.
 */
export function connectAgentSocket(signedIn) {
  if (!signedIn) return null
  // `token` is only present in the cross-site setup (services/authToken.js); otherwise the sign-in cookie identifies the agent.
  wanted.agent = true
  if (!agentSocket) {
    agentSocket = io(socketOrigin(), socketOptions(agentAuth()))
    watch('agent', agentSocket)
    // The server closes the socket when the access token ends; remember that, so the renewal below opens it again (and a socket closed on purpose stays closed).
    agentSocket.on('disconnect', (reason) => {
      closedByServer = reason === 'io server disconnect'
    })
  }
  // A socket kept from an earlier sign-in must not reconnect with that sign-in's token.
  if (!agentSocket.connected) {
    agentSocket.auth = agentAuth()
    if (connection.agent === 'idle') setConnection('agent', 'connecting')
    agentSocket.connect()
  }
  return agentSocket
}

/**
 * Returns the shared visitor socket for `visitorToken` (creating it once). When the token changes
 * (new chat), forces a fresh handshake so the server joins the new conversation room.
 * Returns null without a visitor token.
 * Used in: components/chatWidget/ChatWidget.jsx.
 */
export function connectVisitorSocket(visitorToken) {
  if (!visitorToken) return null
  wanted.visitor = true
  if (!visitorSocket) {
    visitorSocket = io(socketOrigin(), socketOptions({ visitorToken }))
    watch('visitor', visitorSocket)
  } else {
    const previous = visitorSocket.auth?.visitorToken
    visitorSocket.auth = { visitorToken }
    if (previous && previous !== visitorToken) {
      visitorSocket.disconnect()
    }
  }
  if (!visitorSocket.connected) {
    if (connection.visitor === 'idle') setConnection('visitor', 'connecting')
    visitorSocket.connect()
  }
  return visitorSocket
}

/**
 * Asks the server to put this agent into `conversation:${id}` (permission-checked server-side).
 * Used in: layouts/AdminLayout.jsx.
 */
export function joinConversation(socket, conversationId) {
  if (!socket || !conversationId) return
  if (socket.connected) socket.emit('conversation:join', conversationId)
}

/**
 * Leaves a conversation room on the server.
 * Used in: layouts/AdminLayout.jsx.
 */
export function leaveConversation(socket, conversationId) {
  if (!socket || !conversationId) return
  socket.emit('conversation:leave', conversationId)
}

/**
 * Tells the teammates viewing the conversation (and, for public replies, the visitor) whether this agent is typing.
 * The server ignores it unless the agent joined that conversation. No-op while disconnected.
 * Used in: pages/admin/inbox/ConversationThread.jsx (composer).
 */
export function sendAgentTyping(conversationId, typing, isPrivate) {
  if (agentSocket?.connected && conversationId) agentSocket.emit('conversation:typing', { conversationId, typing, isPrivate })
}

// How long an inbox action waits for the server's acknowledgement. Used in: this file (emitAgentAction).
const ACTION_TIMEOUT_MS = 10000

/**
 * Sends an inbox action (e.g. 'conversation:send-message') over the agent socket. The server checks the session,
 * role permission and conversation access, then acknowledges with the same data the REST endpoint returns.
 * Resolves with that data; rejects with an Error carrying the server's message (or a translation key) and `code` ('invalid', 'not_found',
 * 'forbidden', ...). While disconnected it rejects with code 'offline' without sending, so callers can use REST instead.
 * Used in: store/thunks/conversationThunk.js (sendMessage, markConversationRead).
 */
export async function emitAgentAction(event, payload) {
  if (!agentSocket?.connected) throw Object.assign(new Error('errors.offline'), { code: 'offline' })
  let result
  try {
    result = await agentSocket.timeout(ACTION_TIMEOUT_MS).emitWithAck(event, payload)
  } catch {
    throw Object.assign(new Error('errors.noResponse'), { code: 'timeout' })
  }
  if (!result?.ok) {
    throw Object.assign(new Error(result?.message ?? 'common.somethingWrong'), { code: result?.error })
  }
  return result.data
}

/**
 * Tells the agents viewing the visitor's chat whether the visitor is typing. No-op while disconnected.
 * Used in: components/chatWidget/ChatWidget.jsx (composer).
 */
export function sendVisitorTyping(typing) {
  if (visitorSocket?.connected) visitorSocket.emit('visitor:typing', typing)
}

/**
 * Soft-disconnects the agent socket (keeps the instance so Strict Mode remounts can call connect() again).
 * Used in: layouts/AdminLayout.jsx.
 */
export function disconnectAgentSocket() {
  wanted.agent = false
  clearRetry('agent')
  agentSocket?.disconnect()
}

/**
 * Soft-disconnects the visitor socket (keeps the instance for reconnect-friendly remounts).
 * Used in: components/chatWidget/ChatWidget.jsx.
 */
export function disconnectVisitorSocket() {
  wanted.visitor = false
  clearRetry('visitor')
  visitorSocket?.disconnect()
}
