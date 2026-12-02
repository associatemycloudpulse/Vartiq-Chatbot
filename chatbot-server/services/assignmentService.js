// Automatic assignment of customer conversations. Only agents who may take one receive one (rules in services/agentCapacity.js):
// connected to the inbox (see socket/index.js onlineAgentIds), not set to Busy or Offline, and below their limit of open
// conversations. Among those, a new conversation goes to the agent with the lightest load (open conversations compared with their
// limit); agents with the same load take turns, the one who was given a conversation longest ago first (round robin). When
// nobody qualifies it stays in the unassigned queue, which every agent can see. A timer then hands an open conversation to
// another qualifying agent when its customer has waited `reassignAfterMinutes` without a public reply (private notes do not
// count) — also a queued one once someone qualifies.
// Decisions are taken one at a time in this process and every assignment is checked again after it is saved, so two
// conversations that arrive together can never push an agent past their limit, whichever API process saves them.
// Each automatic hand-over is written to the audit trail as 'conversation.auto_reassigned'; the first assignment of a brand-new
// conversation (autoAssign) is routine routing and is not.
// Imported by services/messengerService.js, services/inboundService.js, services/emailService.js (autoAssign),
// app.js (startReassign) and tests/assignment.test.js.
import constant from '../helpers/constant.js'
import Conversation from '../models/conversation.model.js'
import User from '../models/user.model.js'
import { onlineAgentIds } from '../socket/index.js'
import { fitsWithinLimit, inOrder, limitOf, openCounts, putBack, refusalFor, workspaceLimit } from './agentCapacity.js'
import { auditService } from './auditService.js'
import { broadcastToAgents } from './conversationService.js'
import { notificationService } from './notificationService.js'

const { conversationStatus, messageSender, autoAssign: autoAssignRules } = constant

// How many different agents one automatic assignment tries before the conversation stays in the queue (an agent can turn
// out to be full when another request took the last place a moment earlier). Used in: this file (autoAssign).
const MAX_TRIES = 3

/**
 * An agent's open conversations and limit, for comparing agents. Used in: this file (inTurn, hasRoom).
 */
const loadOf = (agent, counts, workspaceMax) => ({ open: counts.get(String(agent._id)) ?? 0, limit: limitOf(agent, workspaceMax) })

/**
 * True while the agent holds fewer open conversations than their limit. Used in: this file (runReassign).
 */
const hasRoom = (agent, counts, workspaceMax) => {
  const { open, limit } = loadOf(agent, counts, workspaceMax)
  return open < limit
}

/**
 * Agents in the order they should be given conversations: the lightest load first (open conversations divided by their
 * limit, compared without dividing), then the one who was given a conversation longest ago (never = first), then the earlier
 * account, so the order is the same every time for the same situation.
 * Used in: this file (pickAgent, autoAssign, runReassign).
 */
const inTurn = (agents, counts, workspaceMax) =>
  [...agents].sort((a, b) => {
    const x = loadOf(a, counts, workspaceMax)
    const y = loadOf(b, counts, workspaceMax)
    return (
      x.open * y.limit - y.open * x.limit ||
      (a.lastAssignedAt?.getTime() ?? 0) - (b.lastAssignedAt?.getTime() ?? 0) ||
      String(a._id).localeCompare(String(b._id))
    )
  })

/**
 * The agents who may be given a conversation automatically right now, except `exclude` (ids), with their open-conversation
 * counts and the workspace limit: connected to the inbox, active, not Busy or Offline, below their limit.
 * Used in: this file (pickAgent, runReassign).
 */
const eligible = async ({ exclude = [] } = {}) => {
  const skip = new Set(exclude.map(String))
  const ids = [...(await onlineAgentIds())].filter((id) => !skip.has(id))
  if (!ids.length) return { agents: [], counts: new Map(), workspaceMax: 0 }
  const [accounts, workspaceMax] = await Promise.all([
    User.find({ _id: { $in: ids }, role: constant.role.agent, status: constant.userStatus.active }).sort({ _id: 1 }),
    workspaceLimit(),
  ])
  const counts = await openCounts(accounts.map((account) => account._id))
  const agents = accounts.filter(
    (agent) => !refusalFor({ agent, connected: true, open: counts.get(String(agent._id)) ?? 0, limit: limitOf(agent, workspaceMax), manual: false }),
  )
  return { agents, counts, workspaceMax }
}

/**
 * The agent who should be given the next conversation (see inTurn), or null when nobody qualifies (the conversation then
 * waits in the unassigned queue). `exclude` lists agent ids to leave out.
 * Used in: this file (autoAssign) and tests/assignment.test.js.
 */
export const pickAgent = async ({ exclude = [] } = {}) => {
  const { agents, counts, workspaceMax } = await eligible({ exclude })
  return inTurn(agents, counts, workspaceMax)[0] ?? null
}

/**
 * Gives a saved, unassigned `conversation` to the agent who should have it (pickAgent) and fills in its assignee on the
 * document, ready for the live push. Returns the agent, or null when it was left in the queue: nobody qualifies, someone
 * assigned it in the meantime (theirs stays), or every agent tried turned out to be full.
 * The write only applies while the conversation is still unassigned. After it, the agent's open conversations are counted
 * again (fitsWithinLimit): if another request took the last free place first, this one is taken back and the next agent is tried.
 * Used in: services/inboundService.js (Messenger, Instagram, WhatsApp) and services/emailService.js (a new email).
 */
export const autoAssign = (conversation) =>
  inOrder(async () => {
    const tried = []
    for (let attempt = 0; attempt < MAX_TRIES; attempt += 1) {
      const agent = await pickAgent({ exclude: tried })
      if (!agent) return null
      const assignedAt = new Date()
      const { matchedCount } = await Conversation.updateOne(
        { _id: conversation._id, assignee: null, assigneeName: null },
        { $set: { assignee: agent._id, assigneeName: agent.name, assignedAt } },
      )
      // Assigned by someone else a moment ago: their choice stands.
      if (!matchedCount) return null
      const given = { _id: conversation._id, status: conversation.status, assignee: agent._id, assignedAt }
      if (await fitsWithinLimit(given, agent._id, limitOf(agent, await workspaceLimit()))) {
        await User.updateOne({ _id: agent._id }, { $set: { lastAssignedAt: assignedAt } })
        // Mirror the saved values on the loaded document for the live push (it is not saved again).
        conversation.assignee = agent._id
        conversation.assigneeName = agent.name
        conversation.assignedAt = assignedAt
        return agent
      }
      await putBack(given, { assignee: null, assigneeName: null, assignedAt: null })
      tried.push(String(agent._id))
    }
    return null
  })

/**
 * Hands one waiting conversation to `agent`, only while it is still assigned to whom it was and the customer is
 * still waiting (an agent who answered a moment ago keeps it), and only if it fits within the agent's `limit` (checked after
 * the write, and undone when another request took the last place). Tells the agents live. Returns true when it moved.
 * Used in: this file (runReassign).
 */
const moveTo = async (row, agent, now, limit) => {
  const { matchedCount } = await Conversation.updateOne(
    {
      _id: row._id,
      assignee: row.assignee ?? null,
      assigneeName: row.assigneeName ?? null,
      status: conversationStatus.open,
      'lastPublicMessage.sender': messageSender.contact,
    },
    { $set: { assignee: agent._id, assigneeName: agent.name, assignedAt: now } },
  )
  if (!matchedCount) return false
  const given = { _id: row._id, status: conversationStatus.open, assignee: agent._id, assignedAt: now }
  if (!(await fitsWithinLimit(given, agent._id, limit))) {
    await putBack(given, { assignee: row.assignee, assigneeName: row.assigneeName, assignedAt: row.assignedAt })
    return false
  }
  await User.updateOne({ _id: agent._id }, { $set: { lastAssignedAt: now } })
  const conversation = await Conversation.findById(row._id).populate('contact')
  // The timer is the actor ('system'); ids and the inbox name only, no customer data.
  await auditService.record({
    action: 'conversation.auto_reassigned',
    actorLabel: 'system',
    target: { type: 'conversation', id: row._id, label: conversation?.inbox },
    meta: { from: row.assignee ? String(row.assignee) : null, to: String(agent._id), reason: 'no_reply' },
  })
  if (conversation) {
    await broadcastToAgents(conversation, true, row)
    // The new assignee hears about it (the first teammate of a brand-new conversation hears about its first message instead).
    notificationService.notifyAssigned(conversation, agent, null, row.assignee)
  }
  return true
}

/**
 * One pass of the "no reply, reassign" rule. Open conversations whose customer wrote last at least
 * `reassignAfterMinutes` ago (and that were not handed over within that time) go to the agent who should have it next (see
 * inTurn), other than the current assignee, as long as that agent is eligible and below their limit. Nothing happens while
 * nobody else qualifies. A conversation assigned by name only (a teammate without an account) is left alone. Returns how many
 * were moved.
 * Used in: this file (startReassign) and tests/assignment.test.js.
 */
export const runReassign = (now = new Date()) =>
  inOrder(async () => {
    const { agents, counts, workspaceMax } = await eligible()
    if (!agents.length) return 0
    const cutoff = new Date(now.getTime() - autoAssignRules.reassignAfterMinutes * 60 * 1000)

    const waiting = await Conversation.find({
      status: conversationStatus.open,
      'lastPublicMessage.sender': messageSender.contact,
      'lastPublicMessage.createdAt': { $lt: cutoff },
      $and: [
        { $or: [{ assignedAt: null }, { assignedAt: { $lt: cutoff } }] },
        { $or: [{ assignee: { $ne: null } }, { assigneeName: null }] },
      ],
    })
      .sort({ 'lastPublicMessage.createdAt': 1 })
      .limit(autoAssignRules.batchSize)
      .select('assignee assigneeName assignedAt')
      .lean()
    if (!waiting.length) return 0

    let moved = 0
    for (const row of waiting) {
      const candidates = agents.filter((agent) => String(agent._id) !== String(row.assignee) && hasRoom(agent, counts, workspaceMax))
      const agent = inTurn(candidates, counts, workspaceMax)[0]
      if (!agent) continue
      if (await moveTo(row, agent, now, limitOf(agent, workspaceMax))) {
        moved += 1
        agent.lastAssignedAt = now
        counts.set(String(agent._id), (counts.get(String(agent._id)) ?? 0) + 1)
        if (row.assignee) counts.set(String(row.assignee), Math.max((counts.get(String(row.assignee)) ?? 1) - 1, 0))
      }
    }
    return moved
  })

// The running timer, so startReassign only starts one. Used in: this file (startReassign).
let timer = null

/**
 * Runs the reassign rule every `checkEverySeconds`. A pass that is still running is not started twice, and an error
 * is logged without stopping the timer. The timer does not keep the process alive on shutdown.
 * Used in: app.js (startup, after the database connects).
 */
export const startReassign = () => {
  if (timer) return
  let running = false
  timer = setInterval(async () => {
    if (running) return
    running = true
    try {
      const moved = await runReassign()
      if (moved) console.log(`[reassign] Handed ${moved} unanswered conversation(s) to another available agent.`)
    } catch (err) {
      console.error(`[reassign] ${err.message}`)
    } finally {
      running = false
    }
  }, autoAssignRules.checkEverySeconds * 1000)
  timer.unref()
}
