// Short text that says how to reach a contact when it has no email address: its WhatsApp number, or the channel it
// messages from ("Instagram contact", "Messenger contact").
// Imported by pages/admin/contacts/Contacts.jsx and pages/admin/inbox/ContactPanel.jsx.
import i18n from 'locales/i18n'

/**
 * Returns the contact's email, else its WhatsApp number, else "Instagram contact" / "Messenger contact", else "—".
 * Used in: pages/admin/contacts/Contacts.jsx (list row and detail drawer) and pages/admin/inbox/ContactPanel.jsx.
 */
export function contactHandle(contact) {
  if (contact.email) return contact.email
  if (contact.whatsappId) return `+${contact.whatsappId}`
  if (contact.instagramId) return i18n.t('contacts.channelContact', { channel: 'Instagram' })
  if (contact.messengerId) return i18n.t('contacts.channelContact', { channel: 'Messenger' })
  return '—'
}
