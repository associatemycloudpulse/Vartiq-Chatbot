// Pure readers for the webhook bodies Meta sends (no database, no network): they turn a Messenger / Instagram / WhatsApp
// delivery into a flat list of customer messages that services/inboundService.js can save. Kept apart so they are easy to test.
// Imported by services/messengerService.js, services/instagramService.js and services/whatsappService.js.

/**
 * Text stored for a Messenger / Instagram message: its text, or a short label for attachments (image, video, sticker...).
 * Returns null when there is nothing to show (reactions, read receipts, ...).
 * Used in: this file (readMessagingEvents) and services/messengerService.js.
 */
export const messagingText = (message) => {
  if (message.text) return message.text
  const types = (message.attachments ?? []).map((attachment) => attachment.type ?? 'file')
  return types.length ? `[${types.join(', ')} attachment]` : null
}

/**
 * The ad a Messenger / Instagram "Click-to-message" referral came from, shaped like Conversation.adReferral, or null when
 * the referral is not from an ad.
 * Used in: services/messengerService.js, services/instagramService.js.
 */
export const messagingAdReferral = (referral) =>
  referral?.source === 'ADS' && referral.ad_id
    ? { adId: String(referral.ad_id), adTitle: referral.ads_context_data?.ad_title, source: 'ADS', ref: referral.ref }
    : null

/**
 * Customer messages of a Messenger or Instagram delivery that belong to `accountId` (the Page id / Instagram account id).
 * Echoes of the account's own messages, events without a message and messages without text are left out.
 * Returns [{ senderId, mid, text, sentAt, referral }].
 * Used in: services/messengerService.js (handleWebhook) and services/instagramService.js (handleWebhook).
 */
export const readMessagingEvents = (body, accountId) => {
  const events = []
  for (const entry of body?.entry ?? []) {
    if (String(entry.id) !== String(accountId)) continue
    for (const event of entry.messaging ?? []) {
      const message = event.message
      if (!message || message.is_echo || !event.sender?.id) continue
      if (String(event.sender.id) === String(accountId)) continue
      const text = messagingText(message)
      if (!text) continue
      events.push({
        senderId: String(event.sender.id),
        mid: message.mid,
        text,
        sentAt: new Date(event.timestamp ?? Date.now()),
        referral: event.referral ?? message.referral,
      })
    }
  }
  return events
}

/**
 * Text stored for a WhatsApp message: the text itself, a button / list choice, a media caption, or a short label
 * ("[image attachment]"). Returns null for events that are not a customer message (reactions).
 * Used in: this file (readWhatsappEvents).
 */
export const whatsappText = (message) => {
  switch (message.type) {
    case 'text':
      return message.text?.body || null
    case 'button':
      return message.button?.text || '[button reply]'
    case 'interactive':
      return message.interactive?.button_reply?.title || message.interactive?.list_reply?.title || '[interactive reply]'
    case 'reaction':
      return null
    case 'image':
    case 'video':
    case 'audio':
    case 'document':
    case 'sticker':
    case 'location':
    case 'contacts': {
      const caption = message[message.type]?.caption
      return caption ? `${caption} [${message.type} attachment]` : `[${message.type} attachment]`
    }
    default:
      return '[unsupported message]'
  }
}

/**
 * The ad a WhatsApp "Click-to-WhatsApp" referral came from, shaped like Conversation.adReferral, or null when the
 * message did not come from an ad (a post or a plain link has source_type "post").
 * Used in: services/whatsappService.js.
 */
export const whatsappAdReferral = (referral) =>
  referral?.source_type === 'ad' && referral.source_id
    ? { adId: String(referral.source_id), adTitle: referral.headline, source: 'ADS', ref: referral.ctwa_clid }
    : null

/**
 * Status updates WhatsApp sends about the replies we sent from the phone number `phoneNumberId`: 'sent', 'delivered',
 * 'read' or 'failed' (then with Meta's error code and title). Updates without an id or a known status, and those for
 * another number, are left out. Returns [{ mid, status, error }], `error` being { code, title } or null.
 * Used in: services/whatsappService.js (handleWebhook).
 */
export const readWhatsappStatuses = (body, phoneNumberId) => {
  const updates = []
  for (const entry of body?.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value
      if (change.field !== 'messages' || String(value?.metadata?.phone_number_id) !== String(phoneNumberId)) continue
      for (const update of value.statuses ?? []) {
        if (!update.id || !['sent', 'delivered', 'read', 'failed'].includes(update.status)) continue
        const error = update.errors?.[0]
        updates.push({ mid: update.id, status: update.status, error: error ? { code: error.code, title: error.title } : null })
      }
    }
  }
  return updates
}

/**
 * Customer messages of a WhatsApp delivery for the phone number `phoneNumberId`. Status updates (delivered, read) and
 * messages for another number are left out. Returns [{ from, name, mid, text, sentAt, referral }], `from` being the
 * customer's WhatsApp id (their phone number in international format, digits only).
 * Used in: services/whatsappService.js (handleWebhook).
 */
export const readWhatsappEvents = (body, phoneNumberId) => {
  const events = []
  for (const entry of body?.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value
      if (change.field !== 'messages' || String(value?.metadata?.phone_number_id) !== String(phoneNumberId)) continue
      for (const message of value.messages ?? []) {
        const text = whatsappText(message)
        if (!text || !message.from || !message.id) continue
        const profile = (value.contacts ?? []).find((contact) => contact.wa_id === message.from)
        events.push({
          from: String(message.from),
          name: profile?.profile?.name,
          mid: message.id,
          text,
          sentAt: new Date((Number(message.timestamp) || Date.now() / 1000) * 1000),
          referral: message.referral,
        })
      }
    }
  }
  return events
}
