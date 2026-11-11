// Inbox channel thunks (Settings → Inboxes). Each resolves with the full status
// { website: { connected }, messenger: { connected, pageName, webhookUrl, verifyToken, ... }, instagram: { connected, username,
// webhookUrl, verifyToken, ... }, whatsapp: { connected, displayPhone, webhookUrl, verifyToken, ... }, email: { connected,
// address, lastCheckedAt, lastError, ... } }, kept in component state.
// Imported by: pages/admin/settings/Settings.jsx, MessengerSetupModal.jsx, MetaChannelSetupModal.jsx and EmailSetupModal.jsx.
import { pathObj } from 'services/apiPath'
import { apiGet, apiPost, apiPostIdempotent } from 'services/httpServices'
import { createApiThunk } from './createApiThunk'

/**
 * Loads the connection status of every inbox channel.
 * API: GET channels (pathObj.CHANNELS).
 * Used in: pages/admin/settings/Settings.jsx (InboxesTab on mount).
 */
export const fetchChannels = createApiThunk('channel/fetchChannels', (arg, { signal }) => apiGet(pathObj.CHANNELS, {}, { signal, maxAge: 30 * 1000 }))

/**
 * Connects a Facebook Page ({ pageAccessToken, appSecret }); the server checks the token with Meta first.
 * API: POST channels/messenger/connect (pathObj.CONNECT_MESSENGER).
 * Used in: pages/admin/settings/MessengerSetupModal.jsx (Connect / Update button).
 */
export const connectMessenger = createApiThunk('channel/connectMessenger', (body) =>
  apiPost(pathObj.CONNECT_MESSENGER, body),
)

/**
 * Disconnects the Facebook Page.
 * API: POST channels/messenger/disconnect (pathObj.DISCONNECT_MESSENGER).
 * Used in: pages/admin/settings/MessengerSetupModal.jsx (Disconnect button).
 */
export const disconnectMessenger = createApiThunk('channel/disconnectMessenger', () =>
  apiPost(pathObj.DISCONNECT_MESSENGER, {}),
)

/**
 * Connects an Instagram account through its Facebook Page ({ pageAccessToken, appSecret }); the server checks the token with
 * Meta and finds the linked Instagram account first.
 * API: POST channels/instagram/connect (pathObj.CONNECT_INSTAGRAM).
 * Used in: pages/admin/settings/MetaChannelSetupModal.jsx (Connect button).
 */
export const connectInstagram = createApiThunk('channel/connectInstagram', (body) => apiPost(pathObj.CONNECT_INSTAGRAM, body))

/**
 * Disconnects the Instagram account.
 * API: POST channels/instagram/disconnect (pathObj.DISCONNECT_INSTAGRAM).
 * Used in: pages/admin/settings/MetaChannelSetupModal.jsx (Disconnect button).
 */
export const disconnectInstagram = createApiThunk('channel/disconnectInstagram', () => apiPost(pathObj.DISCONNECT_INSTAGRAM, {}))

/**
 * Connects a WhatsApp number ({ accessToken, appSecret, phoneNumberId, wabaId }); the server checks the token against the
 * phone number with Meta first.
 * API: POST channels/whatsapp/connect (pathObj.CONNECT_WHATSAPP).
 * Used in: pages/admin/settings/MetaChannelSetupModal.jsx (Connect button).
 */
export const connectWhatsapp = createApiThunk('channel/connectWhatsapp', (body) => apiPost(pathObj.CONNECT_WHATSAPP, body))

/**
 * Disconnects the WhatsApp number.
 * API: POST channels/whatsapp/disconnect (pathObj.DISCONNECT_WHATSAPP).
 * Used in: pages/admin/settings/MetaChannelSetupModal.jsx (Disconnect button).
 */
export const disconnectWhatsapp = createApiThunk('channel/disconnectWhatsapp', () => apiPost(pathObj.DISCONNECT_WHATSAPP, {}))

/**
 * Loads the saved WhatsApp message templates ([{ id, name, language, category, body, footer, examples, status, rejectionReason,
 * supported, createdBy }]), newest first.
 * API: GET channels/whatsapp/templates (pathObj.WHATSAPP_TEMPLATES).
 * Used in: pages/admin/settings/WhatsappTemplatesModal.jsx (on open).
 */
export const fetchWhatsappTemplates = createApiThunk('channel/fetchWhatsappTemplates', (arg, { signal }) =>
  apiGet(pathObj.WHATSAPP_TEMPLATES, {}, { signal, maxAge: 60 * 1000 }),
)

/**
 * Sends a new template ({ name, language, category, body, footer, examples }) to Meta for approval; resolves with the saved
 * template (normally PENDING). Rejects with Meta's reason when it refuses the template.
 * API: POST channels/whatsapp/templates (pathObj.WHATSAPP_TEMPLATES).
 * Used in: pages/admin/settings/WhatsappTemplatesModal.jsx (New template form).
 */
export const createWhatsappTemplate = createApiThunk('channel/createWhatsappTemplate', (payload) => apiPostIdempotent(pathObj.WHATSAPP_TEMPLATES, payload))

/**
 * Reloads every template and its review state from Meta; resolves with the full list.
 * API: POST channels/whatsapp/templates/sync.
 * Used in: pages/admin/settings/WhatsappTemplatesModal.jsx (Sync button).
 */
export const syncWhatsappTemplates = createApiThunk('channel/syncWhatsappTemplates', () => apiPost(`${pathObj.WHATSAPP_TEMPLATES}/sync`, {}))

/**
 * Deletes a template at Meta and here; resolves with { id }.
 * API: POST channels/whatsapp/templates/:id/delete.
 * Used in: pages/admin/settings/WhatsappTemplatesModal.jsx (Delete button).
 */
export const deleteWhatsappTemplate = createApiThunk('channel/deleteWhatsappTemplate', (id) =>
  apiPost(`${pathObj.WHATSAPP_TEMPLATES}/${encodeURIComponent(id)}/delete`, {}),
)

/**
 * Connects the support mailbox ({ address, user, password, imapHost, imapPort, imapSecure, smtpHost, smtpPort, smtpSecure });
 * the server signs in over IMAP and SMTP first and rejects with the reason when that fails.
 * API: POST channels/email/connect (pathObj.CONNECT_EMAIL).
 * Used in: pages/admin/settings/EmailSetupModal.jsx (Connect button).
 */
export const connectEmail = createApiThunk('channel/connectEmail', (body) => apiPost(pathObj.CONNECT_EMAIL, body))

/**
 * Disconnects the support mailbox (conversations already imported stay).
 * API: POST channels/email/disconnect (pathObj.DISCONNECT_EMAIL).
 * Used in: pages/admin/settings/EmailSetupModal.jsx (Disconnect button).
 */
export const disconnectEmail = createApiThunk('channel/disconnectEmail', () => apiPost(pathObj.DISCONNECT_EMAIL, {}))
