// Thin client for the Instagram messaging side of the Meta Graph API (Instagram API with Facebook Login: the Instagram
// professional account is linked to a Facebook Page, and the Page access token is used for every call).
// Webhook signatures are the same as Messenger's (helpers/messenger.js isValidSignature).
// Imported by services/channelService.js and services/instagramService.js.
import { graph } from './messenger.js'

// Error code Meta returns when a reply is sent outside the 24-hour window after the customer's last message.
const OUTSIDE_WINDOW_CODE = 10

const instagram = {
  /**
   * Returns the Instagram professional account { id, username } linked to the Page, or null when there is none.
   * Used in: services/channelService.js (connectInstagram).
   */
  async getLinkedAccount(pageId, token) {
    const page = await graph(pageId, { token, params: { fields: 'instagram_business_account{id,username}' } })
    return page.instagram_business_account ?? null
  },

  /**
   * Returns the customer's display name (name, else @username), or null when Meta does not share it.
   * Used in: services/instagramService.js (findOrCreateContact).
   */
  async getProfileName(igsid, token) {
    try {
      const profile = await graph(igsid, { token, params: { fields: 'name,username' } })
      return profile.name || (profile.username ? `@${profile.username}` : null)
    } catch {
      return null
    }
  },

  /**
   * Sends a text reply to an Instagram customer (Instagram-scoped id). Returns Meta's answer ({ message_id }).
   * Used in: services/channelService.js (sendInstagramReply).
   */
  sendText: (igsid, text, token) =>
    graph('me/messages', { token, method: 'POST', body: { recipient: { id: igsid }, message: { text } } }),

  /**
   * True when the Graph error means the 24-hour reply window has closed.
   * Used in: services/channelService.js (sendInstagramReply).
   */
  isOutsideWindow: (error) => error.code === OUTSIDE_WINDOW_CODE,
}

export default instagram
