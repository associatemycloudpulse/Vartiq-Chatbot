// Thin client for the WhatsApp Business Cloud API (part of the Meta Graph API): phone number lookup, webhook subscription
// of the WhatsApp Business Account (WABA), sending text replies and managing message templates. Webhook signatures are the
// same as Messenger's (helpers/messenger.js isValidSignature).
// Imported by services/channelService.js and services/whatsappTemplateService.js.
import { graph } from './messenger.js'
import { buildMetaTemplate } from './whatsappTemplate.js'

// Most pages (100 templates each) read when listing the templates of an account. Used in: this file (listTemplates).
const MAX_TEMPLATE_PAGES = 10

// Error code WhatsApp returns when a free-form reply is sent more than 24 hours after the customer's last message
// ("re-engagement message": only an approved template may start a conversation then).
const OUTSIDE_WINDOW_CODE = 131047

const whatsapp = {
  /**
   * Returns { display_phone_number, verified_name } of the phone number (throws when the token cannot read it).
   * Used in: services/channelService.js (connectWhatsapp).
   */
  getPhoneNumber: (phoneNumberId, token) =>
    graph(phoneNumberId, { token, params: { fields: 'display_phone_number,verified_name' } }),

  /**
   * Subscribes this app to the WhatsApp Business Account so Meta starts sending its messages.
   * Used in: services/channelService.js (connectWhatsapp).
   */
  subscribeAccount: (wabaId, token) => graph(`${wabaId}/subscribed_apps`, { token, method: 'POST' }),

  /**
   * Sends a text reply to a customer (WhatsApp id = phone number, digits only). Returns the WhatsApp message id.
   * Used in: services/channelService.js (sendWhatsappReply).
   */
  async sendText(phoneNumberId, to, text, token) {
    const result = await graph(`${phoneNumberId}/messages`, {
      token,
      method: 'POST',
      body: { messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { body: text, preview_url: false } },
    })
    return result.messages?.[0]?.id
  },

  /**
   * True when the Graph error means the 24-hour reply window has closed.
   * Used in: services/channelService.js (sendWhatsappReply).
   */
  isOutsideWindow: (error) => error.code === OUTSIDE_WINDOW_CODE,

  /**
   * Sends a template to Meta for approval (needs the whatsapp_business_management permission). Returns { id, status, category }.
   * Used in: services/whatsappTemplateService.js (create).
   */
  createTemplate: (wabaId, template, token) =>
    graph(`${wabaId}/message_templates`, { token, method: 'POST', body: buildMetaTemplate(template) }),

  /**
   * Every template of the WhatsApp Business Account, in Meta's own shape (all pages of the list).
   * Used in: services/whatsappTemplateService.js (sync).
   */
  async listTemplates(wabaId, token) {
    const templates = []
    let after
    for (let page = 0; page < MAX_TEMPLATE_PAGES; page += 1) {
      const result = await graph(`${wabaId}/message_templates`, {
        token,
        params: { fields: 'id,name,language,category,status,components,rejected_reason', limit: 100, ...(after && { after }) },
      })
      templates.push(...(result.data ?? []))
      after = result.paging?.next ? result.paging.cursors?.after : null
      if (!after) break
    }
    return templates
  },

  /**
   * Deletes the template called `name` at Meta: only the one with id `templateId` (a single language) when it is given,
   * else every language of that name.
   * Used in: services/whatsappTemplateService.js (remove).
   */
  deleteTemplate: (wabaId, name, templateId, token) =>
    graph(`${wabaId}/message_templates`, { token, method: 'DELETE', params: { name, ...(templateId && { hsm_id: templateId }) } }),
}

export default whatsapp
