// WhatsappTemplate model ("whatsapptemplates" collection): a mirror of the message templates of the connected WhatsApp
// Business Account. Meta owns them (it approves or rejects each one); this copy lets the dashboard list them and, later,
// lets agents send an approved one when the 24-hour reply window has closed.
// Imported by services/whatsappTemplateService.js.
import mongoose from 'mongoose'
import toClient from './plugins/toClient.js'

/**
 * Schema for one template in one language.
 * Used in: this file (WhatsappTemplate model below).
 */
const WhatsappTemplateSchema = new mongoose.Schema(
  {
    // Lower-case letters, digits and "_" (Meta's rule). The same name may exist once per language.
    name: { type: String, required: true, trim: true, match: /^[a-z0-9_]+$/ },
    // Meta's language code, e.g. "en", "en_US" or "hi".
    language: { type: String, required: true, trim: true },
    // 'MARKETING' or 'UTILITY' when made here; Meta may also report 'AUTHENTICATION' for templates made elsewhere.
    category: { type: String, required: true },
    // The message, with {{1}}, {{2}} ... variables, and the optional footer line.
    body: { type: String, required: true },
    footer: { type: String, default: '' },
    // One sample value per variable (Meta wants them when it reviews the template).
    examples: { type: [String], default: [] },
    // Meta's review state, copied as it is: PENDING, APPROVED, REJECTED, PAUSED, DISABLED ...
    status: { type: String, default: 'PENDING' },
    // Why Meta rejected it, when it did.
    rejectionReason: { type: String, default: null },
    metaTemplateId: { type: String, default: null },
    // False for a template made in Meta Business Manager with a header or buttons: the inbox cannot send those yet.
    supported: { type: Boolean, default: true },
    // Name of the admin who created it here (null when it was found at Meta by Sync).
    createdBy: { type: String, default: null },
  },
  { timestamps: true },
)

WhatsappTemplateSchema.plugin(toClient)
// A template is identified by its name and language, like at Meta.
WhatsappTemplateSchema.index({ name: 1, language: 1 }, { unique: true })

// Used in: services/whatsappTemplateService.js.
const WhatsappTemplate = mongoose.model('WhatsappTemplate', WhatsappTemplateSchema)

export default WhatsappTemplate
