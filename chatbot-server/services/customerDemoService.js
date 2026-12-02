// The sample data behind the customer (approved demo) dashboard. It is built here, in code: nothing is read from the real workspace
// (no real conversations, contacts, agents or settings), so a demo account can look around a working dashboard without any access
// to the real one. Everything is read-only; there is no write endpoint for it.
// Imported by controllers/customerController.js.
import { StatusCodes } from 'http-status-codes'
import helper from '../helpers/helper.js'

const MINUTE = 60 * 1000

// Fictional customers and conversations. `waitingMinutes` = how long the customer has waited for a reply (0 = answered).
const CONVERSATIONS = [
  {
    id: 'demo-1',
    name: 'Maya Fernandez',
    company: 'Northwind Traders',
    inbox: 'Website chat',
    status: 'open',
    assignee: 'Sam (sample agent)',
    waitingMinutes: 18,
    messages: [
      { from: 'customer', text: 'Hi! Is the Pro plan billed per agent or per workspace?' },
      { from: 'agent', text: 'Hello Maya, per agent. Each agent seat is billed monthly, and viewers are free.' },
      { from: 'customer', text: 'Great. Can I add two more seats in the middle of the month?' },
    ],
  },
  {
    id: 'demo-2',
    name: 'Rohan Mehta',
    company: 'Brightside Retail',
    inbox: 'WhatsApp',
    status: 'open',
    assignee: 'Unassigned',
    waitingMinutes: 42,
    messages: [
      { from: 'customer', text: 'My order #WH-8842 says shipped but nothing has arrived.' },
      { from: 'customer', text: 'It has been six days now.' },
    ],
  },
  {
    id: 'demo-3',
    name: 'Chloe Anderson',
    company: 'Lumen Studio',
    inbox: 'Email',
    status: 'pending',
    assignee: 'Priya (sample agent)',
    waitingMinutes: 0,
    messages: [
      { from: 'customer', text: 'Could you send the invoice for March to our finance team?' },
      { from: 'agent', text: 'Of course, I have sent it to finance@lumen.example. Could you confirm it arrived?' },
    ],
  },
  {
    id: 'demo-4',
    name: 'Imran Sheikh',
    company: 'Orbit Logistics',
    inbox: 'Messenger',
    status: 'open',
    assignee: 'Sam (sample agent)',
    waitingMinutes: 7,
    messages: [{ from: 'customer', text: 'Do you integrate with our CRM? We use a custom one.' }],
  },
  {
    id: 'demo-5',
    name: 'Grace Okafor',
    company: 'Harbor Health',
    inbox: 'Website chat',
    status: 'resolved',
    assignee: 'Priya (sample agent)',
    waitingMinutes: 0,
    messages: [
      { from: 'customer', text: 'How do I reset my password?' },
      { from: 'agent', text: 'Use "Forgot password" on the sign-in page; we email you a 6-digit code.' },
      { from: 'customer', text: 'That worked, thank you!' },
    ],
  },
  {
    id: 'demo-6',
    name: 'Lucas Petit',
    company: 'Atelier Petit',
    inbox: 'Instagram',
    status: 'open',
    assignee: 'Unassigned',
    waitingMinutes: 25,
    messages: [{ from: 'customer', text: 'Love the new collection! Do you ship to France?' }],
  },
]

/**
 * A conversation as the list shows it (no thread).
 * Used in: this file (inbox, overview).
 */
const summary = (conversation) => {
  const last = conversation.messages.at(-1)
  return {
    id: conversation.id,
    name: conversation.name,
    company: conversation.company,
    inbox: conversation.inbox,
    status: conversation.status,
    assignee: conversation.assignee,
    waitingMinutes: conversation.waitingMinutes,
    lastMessage: last.text,
    lastFrom: last.from,
  }
}

/**
 * Customer dashboard service methods. Used in: controllers/customerController.js.
 */
export const customerDemoService = {
  /**
   * The dashboard's numbers, the conversations that wait longest and a sample team, plus the demo account's own workspace name
   * and when its access ends.
   * Used in: controllers/customerController.js (overview, GET /v1/customer/overview).
   */
  overview: (user) => {
    const open = CONVERSATIONS.filter((conversation) => conversation.status === 'open')
    return {
      workspace: { name: `${user.name.split(' ')[0]}'s demo workspace`, sample: true },
      demoExpiresAt: user.demoExpiresAt ? user.demoExpiresAt.getTime() : null,
      tiles: { open: open.length, unattended: open.filter((c) => c.waitingMinutes > 0).length, unassigned: open.filter((c) => c.assignee === 'Unassigned').length, pending: 1, resolvedToday: 9, resolvedTotal: 214 },
      attention: open
        .filter((conversation) => conversation.waitingMinutes > 0)
        .sort((a, b) => b.waitingMinutes - a.waitingMinutes)
        .map(summary),
      team: [
        { name: 'Sam (sample agent)', status: 'online', open: 2, closedToday: 5, avgReplySeconds: 94, csat: 4.8 },
        { name: 'Priya (sample agent)', status: 'busy', open: 1, closedToday: 4, avgReplySeconds: 121, csat: 4.6 },
        { name: 'Alex (sample agent)', status: 'offline', open: 0, closedToday: 0, avgReplySeconds: null, csat: null },
      ],
    }
  },

  /**
   * The sample inbox list. Used in: controllers/customerController.js (inbox, GET /v1/customer/inbox).
   */
  inbox: () => CONVERSATIONS.map(summary),

  /**
   * One sample conversation with its messages (404 'customer.not_found' for any other id).
   * Used in: controllers/customerController.js (thread, GET /v1/customer/inbox/:id).
   */
  thread: (id) => {
    const conversation = CONVERSATIONS.find((entry) => entry.id === id)
    if (!conversation) throw helper.httpError(StatusCodes.NOT_FOUND, 'customer.not_found')
    const start = Date.now() - conversation.messages.length * 4 * MINUTE
    return {
      ...summary(conversation),
      messages: conversation.messages.map((message, index) => ({ id: `${id}-m${index + 1}`, from: message.from, text: message.text, at: start + index * 4 * MINUTE })),
    }
  },

  /**
   * Sample insights for the last 7 days: new vs resolved per day, reply times, ratings and where conversations come from.
   * Used in: controllers/customerController.js (insights, GET /v1/customer/insights).
   */
  insights: () => ({
    days: [
      { label: 'Mon', created: 14, resolved: 12 },
      { label: 'Tue', created: 18, resolved: 15 },
      { label: 'Wed', created: 11, resolved: 13 },
      { label: 'Thu', created: 22, resolved: 19 },
      { label: 'Fri', created: 17, resolved: 18 },
      { label: 'Sat', created: 8, resolved: 9 },
      { label: 'Sun', created: 6, resolved: 7 },
    ],
    firstReplySeconds: 108,
    resolutionRate: 0.91,
    csat: 4.7,
    channels: [
      { name: 'Website chat', share: 0.38 },
      { name: 'WhatsApp', share: 0.27 },
      { name: 'Email', share: 0.21 },
      { name: 'Messenger', share: 0.09 },
      { name: 'Instagram', share: 0.05 },
    ],
  }),
}
