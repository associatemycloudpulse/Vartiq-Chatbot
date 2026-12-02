// Real-time layer (Socket.IO): pushes new messages to signed-in agents and to the website visitor of a conversation,
// plus live presence while a conversation is open: which teammates are viewing / typing (agents only) and
// "the team is typing" / "the visitor is typing" indicators. Agents can also reply and mark conversations read over
// the socket (AGENT_ACTIONS), with the same role permission, validation and conversation access as the REST API.
// A socket lives only as long as its session: it is closed when the JWT expires or the account is deactivated.
//
// Several API processes: with REDIS_URL set, the Socket.IO Redis adapter links every API process, so a room emit,
// a presence snapshot (fetchSockets) or a disconnect reaches the sockets of every process. Conversation pushes are
// sent to every process as one server-side event (CONVERSATION_CHANGED) and each process checks access for its own
// sockets. Per-socket state (open conversation, typing, rate-limit windows, session timer) lives on the socket in
// the process that holds it; other processes only read it through fetchSockets. A process without a Socket.IO server
// (worker.js) can push through the Redis emitter (initSocketEmitter). Without Redis everything stays in this process.
// Imported by app.js (initSocket, closeSocket), worker.js (initSocketEmitter, closeSocket), services/* (emit helpers).
import { createAdapter } from '@socket.io/redis-adapter'
import { Emitter } from '@socket.io/redis-emitter'
import i18n from 'i18n'
import jwt from 'jsonwebtoken'
import { Server } from 'socket.io'
import { env } from '../config/env.js'
import { createRedis } from '../config/redis.js'
import constant from '../helpers/constant.js'
import { canAccessConversation, conversationAccessFilter } from '../helpers/conversationAccess.js'
import helper from '../helpers/helper.js'
import validation from '../validations/schemas.js'
import { actionKey, claimAction, releaseAction } from '../middleware/duplicateGuard.js'
import { claimKey, hashRequest, isValidKey, recordOutcome } from '../middleware/idempotency.js'
import { hasPermission } from '../middleware/requireRole.js'
import { AUTH_COOKIE, readCookie } from '../helpers/authCookie.js'
import { findActiveUser } from '../middleware/verifyToken.js'
import Conversation from '../models/conversation.model.js'
import User from '../models/user.model.js'
import { limitOf, workspaceLimit } from '../services/agentCapacity.js'
import { conversationService } from '../services/conversationService.js'

const { permission } = constant

// Room every signed-in agent joins. Used in: this file (connection handler, emitConversationToAgents, disconnectUser).
const AGENTS_ROOM = 'agents'

// Socket.IO server, set by initSocket. Used in: this file (emit helpers).
let io = null

// Redis emitter of a process without a Socket.IO server (worker.js), set by initSocketEmitter; null otherwise.
// Used in: this file (emit helpers).
let emitter = null

// Redis connections of the adapter (pub + sub) or of the emitter; empty without Redis. Used in: this file.
let redisClients = []

// Key prefix of the adapter's and emitter's Redis channels, under the app's Redis prefix. Used in: this file.
const CHANNEL_KEY = `${env.redis.prefix}socket.io`

// Server-side event carrying one conversation change to every API process. Used in: this file.
const CONVERSATION_CHANGED = 'conversation:changed'

// Sign-in token of each agent socket, for re-checking the account on every action. Kept off socket.data, which
// fetchSockets copies to other processes through Redis. Used in: this file (authenticate, runAgentAction).
const sessionTokens = new WeakMap()

/**
 * Room name for one user's sockets (all tabs, every process). Used in: this file (connection handler, disconnectUser).
 */
const userRoom = (userId) => `user:${String(userId)}`

/**
 * True while presence snapshots can include the other processes: always without Redis (there are none), else only
 * while the adapter's Redis connection is up. Used in: this file (fetchAllSockets).
 */
const clusterReachable = () => redisClients.every((client) => client.status === 'ready')

/**
 * Sockets in `room` on every API process. While Redis is down, or when another process does not answer in time
 * (the adapter waits up to 5 s), only this process's sockets are returned, so a Redis problem degrades presence
 * instead of failing the caller. Used in: this file (broadcastPresence, onlineAgentIds).
 */
const fetchAllSockets = (room) => {
  if (!clusterReachable()) return io.in(room).local.fetchSockets()
  return io.in(room).fetchSockets().catch(() => io.in(room).local.fetchSockets())
}

/**
 * Room name for one conversation (visitor always; agents join while viewing it).
 * Used in: this file (connection handler, join/leave, emitToVisitor).
 */
const conversationRoom = (conversationId) => `conversation:${String(conversationId)}`

/**
 * Team-only room for one conversation: the agents viewing it, never the visitor. Carries live presence
 * ("who is viewing / typing") and the visitor's typing state.
 * Used in: this file (join/leave, broadcastPresence, visitor typing, emitConversationToAgents).
 */
const staffRoom = (conversationId) => `staff:conversation:${String(conversationId)}`

/**
 * Tells the agents viewing a conversation who else is there (`conversation:presence`: one entry per teammate,
 * with `typing` 'reply' / 'note' / null), and tells the visitor whether someone is typing a public reply
 * (`widget:typing`, no names). Private-note typing never reaches the visitor.
 * The viewers come from every API process (their socket.data is a snapshot), so whichever process sees a change
 * sends the full list; a later change sends a fresh one.
 * Used in: this file (join, leave, typing, disconnect, deliverConversationChange).
 */
const broadcastPresence = async (conversationId) => {
  if (!io) return
  const sockets = await fetchAllSockets(staffRoom(conversationId))
  const viewers = new Map()
  for (const { data } of sockets) {
    const id = String(data.user._id)
    const entry = viewers.get(id) ?? { id, name: data.user.name, typing: null }
    const typing = data.typing?.conversationId === conversationId ? data.typing.mode : null
    // A teammate with two tabs counts once; a public reply wins over a note.
    if (typing === 'reply' || (typing && !entry.typing)) entry.typing = typing
    viewers.set(id, entry)
  }
  const list = [...viewers.values()]
  // Closed (closeSocket) while the snapshot was being collected.
  if (!io) return
  io.to(staffRoom(conversationId)).emit('conversation:presence', { conversationId, viewers: list })
  io.to(conversationRoom(conversationId))
    .except(staffRoom(conversationId))
    .emit('widget:typing', { typing: list.some((viewer) => viewer.typing === 'reply') })
}

// Origin check for the cookie login, set by initSocket. Used in: this file (authenticate).
let allowOrigin = () => true

/**
 * Socket login: an agent's browser is recognised by its httpOnly sign-in cookie (the handshake carries it; the page
 * must come from an allowed origin) and an API client sends `auth.token` (their normal JWT); a website visitor sends
 * `auth.visitorToken`.
 * Sets socket.data.user ({ _id, name }) for agents or socket.data.conversationId for visitors; rejects anything else.
 * Used in: this file (io.use in initSocket).
 */
const authenticate = async (socket, next) => {
  const { token: sentToken, visitorToken } = socket.handshake.auth ?? {}
  const { cookie, origin } = socket.handshake.headers
  const cookieToken = sentToken ? null : readCookie(cookie, AUTH_COOKIE)
  const token = sentToken || cookieToken
  try {
    if (token) {
      // A cookie is sent by the browser on any socket it opens, even from another site, so only our own pages may use it.
      if (cookieToken && !allowOrigin(origin)) throw new Error('Unauthorized')
      const user = await findActiveUser(token)
      // Inbox socket streams conversations — same permission as GET /v1/conversations/list (admins and agents).
      if (!user || !hasPermission(user, permission.conversationView)) throw new Error('Unauthorized')
      // Plain values only: other processes read socket.data through Redis.
      socket.data.user = { _id: String(user._id), name: user.name, role: user.role }
      sessionTokens.set(socket, token)
      // JWT `exp` is in seconds; the socket is closed at that moment (watchSessionExpiry).
      const { exp } = jwt.decode(token) ?? {}
      if (exp) socket.data.sessionExpiresAt = exp * 1000
      return next()
    }
    if (visitorToken) {
      const conversationId = helper.readVisitorToken(visitorToken)
      if (!(await Conversation.exists({ _id: conversationId }))) throw new Error('Conversation not found')
      socket.data.conversationId = String(conversationId)
      return next()
    }
    next(new Error('unauthorized'))
  } catch {
    next(new Error('unauthorized'))
  }
}

// 24-character hex string (MongoDB ObjectId). Used in: this file (joinConversationRoom).
const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i

/**
 * Lets an authenticated agent join a conversation room when the conversation exists and they may access it
 * (helpers/conversationAccess.js); a conversation they may not see answers 'not_found', like the REST API.
 * Visitors are denied (they are already locked to their own room via the visitor token).
 * Used in: this file (connection handler).
 */
const joinConversationRoom = async (socket, conversationId, ack) => {
  const reply = typeof ack === 'function' ? ack : () => {}
  try {
    if (!socket.data.user) return reply({ ok: false, error: 'forbidden' })
    const id = typeof conversationId === 'string' ? conversationId : ''
    if (!OBJECT_ID_REGEX.test(id)) return reply({ ok: false, error: 'not_found' })
    const canAccess = () => Conversation.exists({ $and: [{ _id: id }, conversationAccessFilter(socket.data.user)] })
    if (!(await canAccess())) return reply({ ok: false, error: 'not_found' })
    // One open conversation per socket: switching threads leaves the previous one.
    const previous = socket.data.activeConversationId
    if (previous && previous !== id) await leaveConversationRoom(socket, previous)
    await socket.join([conversationRoom(id), staffRoom(id)])
    // Checked again once joined: a reassignment saved between the first check and the join may have already run its
    // clean-up (deliverConversationChange), so it could not take this socket out of the room.
    if (!(await canAccess())) {
      socket.leave(conversationRoom(id))
      socket.leave(staffRoom(id))
      return reply({ ok: false, error: 'not_found' })
    }
    socket.data.activeConversationId = id
    reply({ ok: true })
    await broadcastPresence(id)
  } catch {
    reply({ ok: false, error: 'failed' })
  }
}

/**
 * Removes an agent from a conversation's rooms (or their currently tracked one), clears their typing state there
 * and updates the presence of the agents still viewing it.
 * Used in: this file (connection handler, joinConversationRoom).
 */
const leaveConversationRoom = async (socket, conversationId, ack) => {
  const reply = typeof ack === 'function' ? ack : () => {}
  const id = typeof conversationId === 'string' ? conversationId : socket.data.activeConversationId
  if (id) {
    socket.leave(conversationRoom(id))
    socket.leave(staffRoom(id))
    if (socket.data.activeConversationId === id) socket.data.activeConversationId = undefined
    if (socket.data.typing?.conversationId === id) socket.data.typing = null
  }
  reply({ ok: true })
  if (id) await broadcastPresence(id)
}

// At most this many typing events per socket per second; extra ones are dropped (clients only send on changes,
// and their idle timers send a later "stopped" that gets through). Used in: this file (allowTypingEvent).
const TYPING_EVENTS_PER_SECOND = 8

/**
 * Simple per-socket rate limit for typing events, so a visitor (anyone can start a chat) or an agent cannot
 * flood the team with presence updates. Returns false when the event should be ignored.
 * Used in: this file (setAgentTyping, setVisitorTyping).
 */
const allowTypingEvent = (socket) => {
  const now = Date.now()
  const bucket = socket.data.typingWindow
  if (!bucket || now - bucket.start >= 1000) {
    socket.data.typingWindow = { start: now, count: 1 }
    return true
  }
  bucket.count += 1
  return bucket.count <= TYPING_EVENTS_PER_SECOND
}

/**
 * Agent typing state for the conversation they are viewing: `{ conversationId, typing, isPrivate }`.
 * Ignored unless the socket joined that conversation (so access was already checked) and the state changed.
 * Used in: this file (connection handler, 'conversation:typing').
 */
const setAgentTyping = async (socket, payload) => {
  const { conversationId, typing, isPrivate } = payload ?? {}
  if (typeof conversationId !== 'string' || !socket.rooms.has(staffRoom(conversationId))) return
  if (!allowTypingEvent(socket)) return
  const next = typing ? { conversationId, mode: isPrivate ? 'note' : 'reply' } : null
  const current = socket.data.typing
  if (current?.conversationId === next?.conversationId && current?.mode === next?.mode) return
  socket.data.typing = next
  await broadcastPresence(conversationId)
}

/**
 * Visitor typing state, forwarded to the agents viewing the conversation (`conversation:visitor-typing`).
 * Only state changes are forwarded, within the typing rate limit (`force` skips it, for the disconnect clean-up).
 * Used in: this file (connection handler, 'visitor:typing' and disconnect).
 */
const setVisitorTyping = (socket, typing, { force = false } = {}) => {
  const next = Boolean(typing)
  if (socket.data.visitorTyping === next) return
  if (!force && !allowTypingEvent(socket)) return
  socket.data.visitorTyping = next
  const { conversationId } = socket.data
  io?.to(staffRoom(conversationId)).emit('conversation:visitor-typing', { conversationId, typing: next })
}

// setTimeout cannot wait longer than this (about 24.8 days); longer sessions re-arm. Used in: this file (watchSessionExpiry).
const MAX_TIMER_MS = 2 ** 31 - 1

/**
 * Closes an agent socket when its JWT expires, so a session that has ended stops receiving conversations even if
 * the connection stays up. The client treats a server-side disconnect as "signed out".
 * Used in: this file (connection handler).
 */
const watchSessionExpiry = (socket) => {
  const { sessionExpiresAt } = socket.data
  if (!sessionExpiresAt) return
  const wait = sessionExpiresAt - Date.now()
  if (wait <= 0) {
    socket.disconnect(true)
    return
  }
  const timer = setTimeout(() => watchSessionExpiry(socket), Math.min(wait, MAX_TIMER_MS))
  socket.once('disconnect', () => clearTimeout(timer))
}

/**
 * Inbox actions an agent may send over the socket instead of the REST API. Each one uses the same permission,
 * validation schema and service method as its route in routes/conversation/conversationRouter.js, and the service
 * limits it to conversations the user may access (helpers/conversationAccess.js). Services are called lazily
 * because services/conversationService.js imports this file. `dedupe` actions get the same duplicate-submission
 * guard as their REST route (middleware/duplicateGuard.js). `idempotency` actions accept an `idempotencyKey` in the
 * payload and share its record with the REST route of the same scope (middleware/idempotency.js), so a send whose
 * acknowledgement was lost and that the app retries — over the socket or over REST — is not saved twice; `status` and
 * `message` are what that REST route answers, so either path can replay the other's result.
 * Used in: this file (connection handler, runAgentAction).
 */
const AGENT_ACTIONS = Object.freeze({
  'conversation:send-message': {
    permission: permission.conversationReply,
    schema: validation.sendMessage,
    dedupe: true,
    idempotency: { scope: 'message-send', status: 201, message: 'conversation.message_sent' },
    run: (user, body) => conversationService.sendMessage(user, body),
  },
  'conversation:read': {
    permission: permission.conversationView,
    schema: validation.conversationId,
    run: (user, body) => conversationService.markRead(user, body),
  },
})

// Ack error code for each HTTP status a service error can carry; anything else is 'failed'.
// Used in: this file (runAgentAction).
const ACTION_ERRORS = Object.freeze({ 400: 'invalid', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found', 409: 'conflict', 422: 'invalid' })

// At most this many inbox actions per socket per minute — the same budget as REST writes (middleware/rateLimiter.js
// writeLimiter), which socket actions do not pass through. Used in: this file (allowAgentAction).
const ACTIONS_PER_MINUTE = 120

/**
 * Per-socket rate limit for AGENT_ACTIONS. Returns false when the action should be refused.
 * Used in: this file (runAgentAction).
 */
const allowAgentAction = (socket) => {
  const now = Date.now()
  const bucket = socket.data.actionWindow
  if (!bucket || now - bucket.start >= 60 * 1000) {
    socket.data.actionWindow = { start: now, count: 1 }
    return true
  }
  bucket.count += 1
  return bucket.count <= ACTIONS_PER_MINUTE
}

/**
 * Runs one AGENT_ACTIONS entry (`event` is its name) and acknowledges `{ ok: true, data }` (same data as the REST
 * response) or `{ ok: false, error, message }`. The user is loaded again for every action, so an expired token or a
 * deactivated account is refused (and the socket closed) even before watchSessionExpiry / disconnectUser get to it.
 * Used in: this file (connection handler).
 */
const runAgentAction = async (socket, event, action, payload, ack) => {
  const reply = typeof ack === 'function' ? ack : () => {}
  if (!allowAgentAction(socket)) {
    return reply({ ok: false, error: 'rate_limited', message: i18n.__('common.too_many_requests') })
  }
  // The idempotency record this action holds, once claimed (see AGENT_ACTIONS).
  let claimed = null
  try {
    const user = await findActiveUser(sessionTokens.get(socket)).catch(() => null)
    if (!user) {
      reply({ ok: false, error: 'unauthorized', message: i18n.__('auth.token_invalid') })
      socket.disconnect(true)
      return
    }
    if (!hasPermission(user, action.permission)) {
      return reply({ ok: false, error: 'forbidden', message: i18n.__('auth.forbidden') })
    }
    let body
    try {
      body = await action.schema.validate(payload ?? {}, { abortEarly: false, stripUnknown: true })
    } catch (error) {
      return reply({ ok: false, error: 'invalid', message: error.errors?.[0] ?? error.message })
    }
    const idempotencyKey = action.idempotency ? payload?.idempotencyKey : undefined
    if (idempotencyKey !== undefined) {
      if (!isValidKey(idempotencyKey)) return reply({ ok: false, error: 'invalid', message: i18n.__('idempotency.invalid_key') })
      const { scope } = action.idempotency
      const outcome = await claimKey({ caller: `user:${user._id}`, scope, key: idempotencyKey, requestHash: hashRequest({}, body) })
      if (outcome.reply?.body) return reply({ ok: true, data: outcome.reply.body.data })
      if (outcome.reply) {
        return reply({ ok: false, error: ACTION_ERRORS[outcome.reply.status] ?? 'failed', message: i18n.__(outcome.reply.message) })
      }
      claimed = outcome.record
    }
    const key = action.dedupe ? actionKey(`user:${user._id}`, event, body) : null
    if (key && !claimAction(key)) {
      // Same text already being sent without this key: free the key so this send can be retried with it.
      if (claimed) await recordOutcome(claimed, 409, null)
      return reply({ ok: false, error: 'conflict', message: i18n.__('common.duplicate_submission') })
    }
    let succeeded = false
    try {
      const data = await action.run(user, body)
      succeeded = true
      if (claimed) {
        const { status, message } = action.idempotency
        // Written before the acknowledgement, so a retry that follows at once finds the stored response.
        await recordOutcome(claimed, status, { success: true, message: i18n.__(message), data })
      }
      reply({ ok: true, data })
    } finally {
      if (key) releaseAction(key, succeeded)
    }
  } catch (err) {
    const status = err.name === 'CastError' ? 400 : (err.status ?? 500)
    if (claimed) await recordOutcome(claimed, status, null)
    if (status >= 500) console.error(err)
    const message = status >= 500 ? i18n.__('common.something_went_wrong') : i18n.__(err.message)
    reply({ ok: false, error: ACTION_ERRORS[status] ?? 'failed', message })
  }
}

// ioredis options of the adapter and emitter connections: commands wait for a reconnect instead of failing, so the
// subscriptions come back by themselves after a Redis restart. Used in: this file (initSocket, initSocketEmitter).
const REDIS_OPTIONS = Object.freeze({ maxRetriesPerRequest: null })

/**
 * Attaches Socket.IO to the HTTP server, using the same origin rules as the REST API. With REDIS_URL set it also
 * attaches the Redis adapter, so several API processes share rooms and live pushes. `redis` ({ pub, sub }) replaces
 * the connections made from REDIS_URL (tests pass in-memory ones).
 * Used in: app.js (after creating the HTTP server).
 */
export function initSocket(httpServer, isAllowedOrigin, redis = null) {
  allowOrigin = isAllowedOrigin
  io = new Server(httpServer, {
    // Heartbeat: a connection that stops answering pings is closed, which also shows its agent as offline (see env.socket).
    pingInterval: env.socket.pingIntervalMs,
    pingTimeout: env.socket.pingTimeoutMs,
    cors: { origin: (origin, callback) => callback(null, isAllowedOrigin(origin)), credentials: true },
    // Same size cap as the REST JSON body (app.js express.json limit).
    maxHttpBufferSize: 100 * 1024,
  })
  const pub = redis?.pub ?? createRedis('socket-pub', REDIS_OPTIONS)
  if (pub) {
    const sub = redis?.sub ?? createRedis('socket-sub', REDIS_OPTIONS)
    io.adapter(createAdapter(pub, sub, { key: CHANNEL_KEY }))
    redisClients = [pub, sub]
    // A conversation change saved by another process (or by worker.js): deliver it to this process's agents.
    io.on(CONVERSATION_CHANGED, (change) => deliverConversationChange(change).catch((err) => console.error(err)))
    // A conversation changed in a process without Socket.IO (worker.js): the team's busy / online state may have changed.
    io.on(TEAM_PRESENCE_CHANGED, () => broadcastTeamPresence().catch(() => {}))
  }
  io.use(authenticate)
  io.on('connection', (socket) => {
    if (socket.data.user) {
      socket.join([AGENTS_ROOM, userRoom(socket.data.user._id)])
      watchSessionExpiry(socket)
      // This teammate just came online: everyone (this socket included, now that it is in the room) gets the new snapshot.
      broadcastTeamPresence().catch(() => {})
      socket.on('conversation:join', (conversationId, ack) => joinConversationRoom(socket, conversationId, ack))
      socket.on('conversation:leave', (conversationId, ack) => leaveConversationRoom(socket, conversationId, ack))
      socket.on('conversation:typing', (payload) => setAgentTyping(socket, payload).catch(() => {}))
      for (const [event, action] of Object.entries(AGENT_ACTIONS)) {
        socket.on(event, (payload, ack) => runAgentAction(socket, event, action, payload, ack))
      }
      // Rooms are already left here, so the remaining viewers' presence can be rebuilt.
      socket.on('disconnect', () => {
        const id = socket.data.activeConversationId
        if (id) broadcastPresence(id).catch(() => {})
        // Their last tab may have closed: the team sees them go offline.
        broadcastTeamPresence().catch(() => {})
      })
    } else {
      // Visitor may only occupy the conversation room granted by their token.
      socket.join(conversationRoom(socket.data.conversationId))
      socket.on('visitor:typing', (typing) => setVisitorTyping(socket, typing))
      // A visitor leaving always clears their typing dots, whatever the rate limit says.
      socket.on('disconnect', () => setVisitorTyping(socket, false, { force: true }))
    }
  })
}

/**
 * The assignment fields that decide who may see a conversation, as plain values that can travel between processes.
 * Used in: this file (emitConversationToAgents).
 */
const accessOf = (conversation) => {
  const assignee = conversation?.assignee?._id ?? conversation?.assignee
  return { assignee: assignee == null ? null : String(assignee), assigneeName: conversation?.assigneeName ?? null }
}

/**
 * Delivers one conversation change to the agent sockets of THIS process: `conversation:upsert` to those allowed to
 * see it (`payloads.byUser[their id]` when there is one, else `payloads.all`), and `conversation:remove` to those who
 * could see it before (`previous`) but no longer can; they also leave its rooms and lose their typing state there.
 * Used in: this file (emitConversationToAgents, the CONVERSATION_CHANGED handler in initSocket).
 */
const deliverConversationChange = async ({ conversationId, access, previous, payloads }) => {
  if (!io) return
  const sockets = await io.in(AGENTS_ROOM).local.fetchSockets()
  let revoked = false
  for (const socket of sockets) {
    const { user } = socket.data
    if (canAccessConversation(user, access)) {
      socket.emit('conversation:upsert', payloads.byUser[user._id] ?? payloads.all)
    } else if (canAccessConversation(user, previous)) {
      socket.emit('conversation:remove', { id: conversationId })
      socket.leave(conversationRoom(conversationId))
      socket.leave(staffRoom(conversationId))
      if (socket.data.activeConversationId === conversationId) socket.data.activeConversationId = undefined
      if (socket.data.typing?.conversationId === conversationId) socket.data.typing = null
      revoked = true
    }
  }
  if (revoked) await broadcastPresence(conversationId)
}

/**
 * Pushes a changed conversation to the connected agents allowed to see it (`conversation:upsert`), on every API
 * process. `payloads` is `{ all, byUser }`: the payload most agents get, and the ones of the few users who see their
 * own version ("me" / "You"), by user id. Agents who could see it before the change (`previous`, a snapshot of
 * { assignee, assigneeName }) but no longer can get `conversation:remove` and leave its room. Everyone else gets
 * nothing, so conversations outside an agent's access never reach their browser.
 * Used in: services/conversationService.js (broadcastToAgents).
 */
export async function emitConversationToAgents(conversation, previous, payloads) {
  const change = { conversationId: String(conversation.id), access: accessOf(conversation), previous: accessOf(previous), payloads }
  if (io) {
    if (redisClients.length) io.serverSideEmit(CONVERSATION_CHANGED, change)
    await deliverConversationChange(change)
    // A chat started, moved or ended: an agent may now be busy or free, so the team gets a fresh snapshot.
    broadcastTeamPresence().catch(() => {})
  } else {
    emitter?.serverSideEmit(CONVERSATION_CHANGED, change)
    emitter?.serverSideEmit(TEAM_PRESENCE_CHANGED)
  }
}

/**
 * Disconnects every live inbox socket of one user, on every API process, so a removed teammate stops receiving
 * conversations at once (a new connection is refused because their account is inactive).
 * Used in: services/teamService.js (remove) and services/workspaceService.js.
 */
export async function disconnectUser(userId) {
  const target = io ?? emitter
  target?.in(userRoom(userId)).disconnectSockets(true)
}

/**
 * Ids (strings) of the teammates who are online: signed in with at least one live inbox socket (any tab, any API
 * process). Only an API process can tell: in worker.js this is always empty.
 * Used in: services/assignmentService.js (who may be assigned a conversation).
 */
export async function onlineAgentIds() {
  if (!io) return new Set()
  const sockets = await fetchAllSockets(AGENTS_ROOM)
  return new Set(sockets.map((socket) => String(socket.data.user?._id)))
}

// A burst of changes (a page reload is two connects, a busy inbox is a change per message) is merged into one team presence
// snapshot sent after this delay. Used in: this file (broadcastTeamPresence).
const PRESENCE_DELAY_MS = 500

// Pending snapshot timer of this process. Used in: this file (broadcastTeamPresence, closeSocket).
let presenceTimer = null

// Server-side event that asks every API process to send a fresh team presence snapshot; a process without a Socket.IO
// server (worker.js) uses it when it changes a conversation. Used in: this file (initSocket, emitConversationToAgents).
const TEAM_PRESENCE_CHANGED = 'team:presence-changed'

/**
 * One entry per active agent: the `availability` they chose and the `presence` everybody sees:
 * - 'offline' while the agent has no live inbox connection (any tab, any API process), or chose Offline;
 * - 'busy' when they chose Busy, or chose Online and have at least one open conversation (they are in a chat);
 * - 'online' when they chose Online and have no open conversation.
 * Each entry also carries `open` (their open conversations) and `limit` (the most they may hold).
 * Used in: this file (broadcastTeamPresence).
 */
const teamPresence = async () => {
  const [agents, online, loads, workspaceMax] = await Promise.all([
    User.find({ role: constant.role.agent, status: constant.userStatus.active }).select('availability maxActiveConversations').lean(),
    onlineAgentIds(),
    // Open conversations per assigned teammate (uses the assignee + status index).
    Conversation.aggregate([
      { $match: { status: constant.conversationStatus.open, assignee: { $ne: null } } },
      { $group: { _id: '$assignee', open: { $sum: 1 } } },
    ]),
    workspaceLimit(),
  ])
  const openBy = new Map(loads.map((row) => [String(row._id), row.open]))
  const { online: ONLINE, busy: BUSY, offline: OFFLINE } = constant.availability
  return agents.map((agent) => {
    const id = String(agent._id)
    const availability = agent.availability || ONLINE
    let presence = OFFLINE
    if (online.has(id) && availability !== OFFLINE) presence = availability === BUSY || openBy.get(id) > 0 ? BUSY : ONLINE
    // `open` and `limit` let the dashboards show "3 / 10" and grey out an agent who cannot be given another conversation.
    return { id, availability, presence, open: openBy.get(id) ?? 0, limit: limitOf(agent, workspaceMax) }
  })
}

/**
 * Sends the whole team's presence (`team:presence` { members }) to every signed-in dashboard, on every API process. It is
 * always a complete snapshot, so a client that missed an event is right again after the next one. Unless `immediate` (an
 * agent just changed their availability), it waits a moment and calls made meanwhile are covered by that one send.
 * Used in: this file (connection handler, emitConversationToAgents) and services/profileService.js (updateAvailability).
 */
export async function broadcastTeamPresence({ immediate = false } = {}) {
  if (!io) return
  if (!immediate) {
    if (presenceTimer) return
    presenceTimer = setTimeout(() => {
      presenceTimer = null
      broadcastTeamPresence({ immediate: true }).catch(() => {})
    }, PRESENCE_DELAY_MS)
    presenceTimer.unref?.()
    return
  }
  io.to(AGENTS_ROOM).emit('team:presence', { members: await teamPresence() })
}

/**
 * Sends `event` with `payload` to the website visitor of a conversation (all their tabs, any API process). Agents
 * viewing it are left out: they get the same change through `conversation:upsert`, which is access-checked per agent
 * at send time. Used in: services/conversationService.js (agent replies, status changes), services/widgetService.js
 * (visitor messages) and services/autoResolveService.js.
 */
export function emitToVisitor(conversationId, event, payload) {
  const target = io ?? emitter
  target?.to(conversationRoom(conversationId)).except(staffRoom(conversationId)).emit(event, payload)
}

/**
 * Sends `event` with `payload` to every open tab of one user (any API process). Used in: services/notificationService.js.
 */
export function emitToUser(userId, event, payload) {
  const target = io ?? emitter
  target?.to(userRoom(userId)).emit(event, payload)
}

/**
 * Lets a process without a Socket.IO server (worker.js) push live updates through Redis: emitToVisitor,
 * emitConversationToAgents and disconnectUser then reach the clients of every API process. Does nothing without
 * REDIS_URL. `client` replaces the connection made from REDIS_URL (tests).
 * Used in: worker.js (startup).
 */
export function initSocketEmitter(client = null) {
  const redis = client ?? createRedis('socket-emitter', REDIS_OPTIONS)
  if (!redis) return
  emitter = new Emitter(redis, { key: CHANNEL_KEY })
  redisClients = [redis]
}

/**
 * Drops every open browser connection of this process. The browsers see a lost connection, not a sign-out, and
 * reconnect (to another API process when there is one). Open sockets would otherwise keep the HTTP server from
 * closing. Emits keep working, so requests still running can push their changes.
 * Used in: app.js (shutdown).
 */
export function dropSocketConnections() {
  io?.engine.close()
}

/**
 * Detaches the Redis adapter or emitter and closes its Redis connections; emits after this are ignored.
 * Used in: app.js and worker.js (shutdown).
 */
export async function closeSocket() {
  const adapter = io?.of('/').adapter
  const clients = redisClients
  clearTimeout(presenceTimer)
  presenceTimer = null
  io = null
  emitter = null
  redisClients = []
  if (clients.length) await adapter?.close()
  // quit() would wait for a reconnect that may never come (REDIS_OPTIONS), so a connection that is down is just dropped.
  await Promise.all(
    clients.map((client) => (client.status === 'ready' ? client.quit().catch(() => client.disconnect()) : client.disconnect())),
  )
}
