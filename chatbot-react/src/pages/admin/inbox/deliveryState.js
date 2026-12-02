// What the line under an agent's reply says for each delivery state: its words and how many ticks it shows (WhatsApp
// reports 'delivered' and 'read' after 'sent'; the other channels stop at 'sent').
// Used in: pages/admin/inbox/ConversationThread.jsx (DeliveryStatus).
import i18n from 'locales/i18n'

// Delivery state (server: constant.messageDelivery) -> { ticks (0-2), seen }. `seen` colours the ticks (read).
// The words are `delivery.<state>` in locales/en.json.
const STATES = {
  pending: { ticks: 0, seen: false },
  sent: { ticks: 1, seen: false },
  delivered: { ticks: 2, seen: false },
  read: { ticks: 2, seen: true },
}

/**
 * The words (current language) and ticks for a reply's delivery state; an unknown state is shown as plain "Sent".
 * Used in: pages/admin/inbox/ConversationThread.jsx (DeliveryStatus).
 */
export const deliveryState = (delivery) => {
  const state = STATES[delivery] ? delivery : 'sent'
  return { label: i18n.t(`delivery.${state}`), ...STATES[state] }
}
