// Socket.IO client for live chat updates from chatbot-server (same host as VITE_API_BASE_URL, without the /v1 path).
// Imported by: layouts/AdminLayout.jsx (agents), store/thunks/conversationThunk.js (inbox actions) and components/chatWidget/ChatWidget.jsx (website visitors).
import { io } from 'socket.io-client'
import { getAuthToken } from './authToken'
import { onSessionRenewed } from './tokenRefresh'
import { BASE_URL } from './path'

// Module-level sockets (Socket.IO + React Strict Mode): connect/disconnect in effects, never recreate per render.
let agentSocket = null
let visitorSocket = null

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
  if (!agentSocket || !(agentSocket.connected || closedByServer)) return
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
  if (!agentSocket) {
    agentSocket = io(socketOrigin(), socketOptions(agentAuth()))
    // The server closes the socket when the access token ends; remember that, so the renewal below opens it again (and a socket closed on purpose stays closed).
    agentSocket.on('disconnect', (reason) => {
      closedByServer = reason === 'io server disconnect'
    })
  }
  // A socket kept from an earlier sign-in must not reconnect with that sign-in's token.
  if (!agentSocket.connected) {
    agentSocket.auth = agentAuth()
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
  if (!visitorSocket) {
    visitorSocket = io(socketOrigin(), socketOptions({ visitorToken }))
  } else {
    const previous = visitorSocket.auth?.visitorToken
    visitorSocket.auth = { visitorToken }
    if (previous && previous !== visitorToken) {
      visitorSocket.disconnect()
    }
  }
  if (!visitorSocket.connected) visitorSocket.connect()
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
  agentSocket?.disconnect()
}

/**
 * Soft-disconnects the visitor socket (keeps the instance for reconnect-friendly remounts).
 * Used in: components/chatWidget/ChatWidget.jsx.
 */
export function disconnectVisitorSocket() {
  visitorSocket?.disconnect()
}
