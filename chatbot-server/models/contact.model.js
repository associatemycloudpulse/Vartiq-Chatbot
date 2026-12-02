// Contact model ("contacts" collection): customers who talk to the support team.
// Imported by services/contactService.js, services/widgetService.js, services/inboundService.js;
// referenced by models/conversation.model.js (contact).
import mongoose from 'mongoose'
import constant from '../helpers/constant.js'
import toClient from './plugins/toClient.js'

/**
 * Schema for the consent of one channel: its status and the proof of it.
 * Used in: this file (ContactSchema.consent).
 */
const ConsentSchema = new mongoose.Schema(
  {
    status: { type: String, enum: constant.contactConsent.statuses, default: 'unknown' },
    source: { type: String, trim: true, maxlength: constant.contactConsent.sourceMax, default: '' },
    at: { type: Date, default: null },
    evidence: { type: String, trim: true, maxlength: constant.contactConsent.evidenceMax, default: '' },
  },
  { _id: false },
)

/**
 * Schema for a customer contact (details, tags/`labels`, private `notes`).
 * Used in: this file (Contact model below).
 */
const ContactSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    // Optional because Messenger, Instagram and WhatsApp customers do not share an email address.
    email: { type: String, trim: true, lowercase: true },
    // Facebook page-scoped user id (PSID) for customers who message the connected Page.
    messengerId: { type: String, trim: true },
    // Instagram-scoped user id (IGSID) of a customer who messaged the connected Instagram account.
    instagramId: { type: String, trim: true },
    // WhatsApp id of a customer who messaged the connected number: their phone number in international format, digits only.
    whatsappId: { type: String, trim: true },
    phone: { type: String, trim: true, default: '' },
    company: { type: String, trim: true, default: '' },
    city: { type: String, trim: true, default: '' },
    // Free-form tags such as "vip" or "billing".
    labels: { type: [String], default: [] },
    // Internal private notes about the customer (agents only; never shown to the visitor).
    notes: { type: String, trim: true, default: '' },
    // Extra customer information typed in the contact form. Optional: its exact business meaning is still to be confirmed.
    contactContent: { type: String, trim: true, default: '' },
    jobTitle: { type: String, trim: true, default: '' },
    // Where the contact came from (a form, an event, an import file, ...).
    source: { type: String, trim: true, default: '' },
    // Which list the contact sits in ('' = only "All contacts").
    list: { type: String, enum: constant.contactLists, default: '' },
    // Marketing consent, one record per channel and independent of the others. Uploading a contact never grants consent:
    // it stays 'unknown' until a status is recorded, with where it came from, when, and the proof (a form name, a message id).
    consent: {
      email: { type: ConsentSchema, default: () => ({}) },
      whatsapp: { type: ConsentSchema, default: () => ({}) },
      sms: { type: ConsentSchema, default: () => ({}) },
    },
    // Set when the contact used the unsubscribe link in a campaign email; campaigns skip them from then on. It is the email
    // channel's suppression: no import or consent change clears it.
    unsubscribedAt: { type: Date, default: null },
    // The same for WhatsApp and SMS (unsubscribe, STOP reply, bounce list). Only set by suppression, never by an import.
    suppressedAt: {
      whatsapp: { type: Date, default: null },
      sms: { type: Date, default: null },
    },
    // Last time the contact was active; used to sort the contact list.
    lastActivity: { type: Date, default: Date.now },
  },
  { timestamps: true },
)

ContactSchema.plugin(toClient)
// Speeds up the contact list sorted by lastActivity, with `_id` as the tie-break of its paged sort.
ContactSchema.index({ lastActivity: -1, _id: -1 })
// Unique only when present, so many Messenger contacts can exist without an email (and website contacts without a PSID).
ContactSchema.index({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: 'string' } } })
// Finds a contact by phone number (import matching, duplicate phone checks). Not unique: families / shared lines are real.
ContactSchema.index({ phone: 1 }, { partialFilterExpression: { phone: { $gt: '' } } })
ContactSchema.index({ messengerId: 1 },{ unique: true, partialFilterExpression: { messengerId: { $type: 'string' } } })
ContactSchema.index({ instagramId: 1 }, { unique: true, partialFilterExpression: { instagramId: { $type: 'string' } } })
ContactSchema.index({ whatsappId: 1 }, { unique: true, partialFilterExpression: { whatsappId: { $type: 'string' } } })

// Used in: services/contactService.js, services/widgetService.js, services/messengerService.js,
// app.js (syncIndexes on startup) and populated in services/conversationService.js.
const Contact = mongoose.model('Contact', ContactSchema)

export default Contact
