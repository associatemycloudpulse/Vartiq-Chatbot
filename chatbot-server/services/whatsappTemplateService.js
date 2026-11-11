// WhatsApp message templates (Settings → Inboxes → WhatsApp → Templates): an admin writes a template, it is sent to Meta for
// approval, and Sync copies Meta's answer (APPROVED / REJECTED ...) back. Meta owns the templates; the collection mirrors them.
// Imported by controllers/whatsappTemplateController.js.
import { StatusCodes } from 'http-status-codes'
import helper from '../helpers/helper.js'
import whatsapp from '../helpers/whatsapp.js'
import { readMetaTemplate } from '../helpers/whatsappTemplate.js'
import WhatsappTemplate from '../models/whatsappTemplate.model.js'
import { getWhatsappChannel } from './channelService.js'

// Longest reason from Meta shown to the admin. Used in: this file (reasonOf).
const REASON_LENGTH = 300

/**
 * The WhatsApp channel with its token, or throws 409 when no number is connected (templates belong to its account).
 * Used in: this file (create, sync, remove).
 */
const connectedChannel = async () => {
  const channel = await getWhatsappChannel({ withSecrets: true })
  if (!channel.wabaId || !channel.pageAccessToken) throw helper.httpError(StatusCodes.CONFLICT, 'channel.whatsapp_not_connected')
  return channel
}

/**
 * Meta's own explanation of why a call failed (it words template problems well), cut to a readable length.
 * Used in: this file (create).
 */
const reasonOf = (err) => String(err.userMessage ?? err.message).slice(0, REASON_LENGTH)

/**
 * Every saved template, newest first.
 * Used in: this file (list, sync).
 */
const listAll = async () => (await WhatsappTemplate.find().sort({ createdAt: -1, name: 1 })).map((template) => template.toJSON())

/**
 * Template service methods. Used in: controllers/whatsappTemplateController.js.
 */
export const whatsappTemplateService = {
  /**
   * The saved templates (what the last create or Sync saw), newest first.
   * Used in: controllers/whatsappTemplateController.js (list).
   */
  list: listAll,

  /**
   * Sends a new text template to Meta for approval and saves it as Meta reports it (normally PENDING). 409 when this name and
   * language exist already, 400 with Meta's reason when Meta refuses it.
   * Used in: controllers/whatsappTemplateController.js (create).
   */
  create: async (user, { name, language, category, body, footer, examples }) => {
    const channel = await connectedChannel()
    if (await WhatsappTemplate.exists({ name, language })) throw helper.httpError(StatusCodes.CONFLICT, 'channel.template_exists')

    let created
    try {
      created = await whatsapp.createTemplate(channel.wabaId, { name, language, category, body, footer, examples }, channel.pageAccessToken)
    } catch (err) {
      console.error(`[whatsapp] Template "${name}" was refused: ${err.message}`)
      throw helper.httpError(StatusCodes.BAD_REQUEST, 'channel.template_refused', { reason: reasonOf(err) })
    }
    const template = await WhatsappTemplate.create({
      name,
      language,
      category: created.category ?? category,
      body,
      footer,
      examples,
      status: created.status ?? 'PENDING',
      metaTemplateId: created.id ?? null,
      createdBy: user.name,
    })
    return template.toJSON()
  },

  /**
   * Reloads every template of the account from Meta: new ones are added, review states and rejection reasons are updated,
   * and templates deleted at Meta disappear here. A template without a text body is skipped (it cannot be sent from here).
   * Used in: controllers/whatsappTemplateController.js (sync).
   */
  sync: async () => {
    const channel = await connectedChannel()
    let remote
    try {
      remote = await whatsapp.listTemplates(channel.wabaId, channel.pageAccessToken)
    } catch (err) {
      console.error(`[whatsapp] Loading the templates failed: ${err.message}`)
      throw helper.httpError(StatusCodes.FAILED_DEPENDENCY, 'channel.template_sync_failed')
    }

    const kept = []
    for (const raw of remote) {
      const fields = readMetaTemplate(raw)
      if (!fields.name || !fields.language || !fields.body) continue
      const saved = await WhatsappTemplate.findOneAndUpdate(
        { name: fields.name, language: fields.language },
        { $set: fields },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      )
      kept.push(saved._id)
    }
    await WhatsappTemplate.deleteMany({ _id: { $nin: kept } })
    return listAll()
  },

  /**
   * Deletes a template at Meta (that language only, when Meta gave it an id) and then here. 404 when it is unknown (Sync
   * may have removed it), 424 when Meta does not delete it, so nothing is lost here while it still exists there.
   * Used in: controllers/whatsappTemplateController.js (remove).
   */
  remove: async (id) => {
    const template = await WhatsappTemplate.findById(id)
    if (!template) throw helper.httpError(StatusCodes.NOT_FOUND, 'channel.template_not_found')
    const channel = await connectedChannel()
    try {
      await whatsapp.deleteTemplate(channel.wabaId, template.name, template.metaTemplateId, channel.pageAccessToken)
    } catch (err) {
      console.error(`[whatsapp] Deleting template "${template.name}" failed: ${err.message}`)
      throw helper.httpError(StatusCodes.FAILED_DEPENDENCY, 'channel.template_delete_failed')
    }
    await WhatsappTemplate.deleteOne(template.metaTemplateId ? { _id: template._id } : { name: template.name })
    return { id: template.id }
  },
}
