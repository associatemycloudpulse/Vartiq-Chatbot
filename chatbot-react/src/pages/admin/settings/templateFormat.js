// Small pure helpers for the WhatsApp templates dialog: the status pill, how many {{n}} variables a message has, the preview
// with the sample values filled in, and the name Meta accepts. The server checks everything again (helpers/whatsappTemplate.js).
// Used in: pages/admin/settings/WhatsappTemplatesModal.jsx.
import i18n from 'locales/i18n'

// Meta's review state -> the pill's colour class (shared .badge classes); the words are `templates.status.<state>` in
// locales/en.json. Used in: this file (templateStatus).
const STATUSES = {
  APPROVED: 'badge badge-green tag-dot',
  PENDING: 'badge badge-amber tag-dot',
  IN_APPEAL: 'badge badge-amber tag-dot',
  REJECTED: 'badge badge-red tag-dot',
  PAUSED: 'badge badge-amber tag-dot',
  DISABLED: 'badge badge-red tag-dot',
}

/**
 * The pill for a template's review state; an unknown state is shown as it came, in grey.
 * Used in: pages/admin/settings/WhatsappTemplatesModal.jsx (template rows).
 */
export const templateStatus = (status) =>
  STATUSES[status]
    ? { label: i18n.t(`templates.status.${status}`), badge: STATUSES[status] }
    : { label: status ? status.charAt(0) + status.slice(1).toLowerCase().replaceAll('_', ' ') : i18n.t('templates.status.unknown'), badge: 'badge tag-dot' }

/**
 * How many different {{n}} variables a message uses (a variable used twice counts once).
 * Used in: this file (previewText) and pages/admin/settings/WhatsappTemplatesModal.jsx (one sample field per variable).
 */
export const variableCount = (body) => new Set([...(body ?? '').matchAll(/\{\{(\d+)\}\}/g)].map((match) => match[1])).size

/**
 * The message with the sample values filled in ({{1}} gets `examples[0]`); a variable without a value stays as typed.
 * Used in: pages/admin/settings/WhatsappTemplatesModal.jsx (preview).
 */
export const previewText = (body, examples = []) =>
  (body ?? '').replace(/\{\{(\d+)\}\}/g, (placeholder, number) => examples[Number(number) - 1]?.trim() || placeholder)

/**
 * Turns what the admin types into a name Meta accepts: lower-case letters, digits and underscores ("Order shipped" ->
 * "order_shipped"). Used in: pages/admin/settings/WhatsappTemplatesModal.jsx (name field).
 */
export const templateName = (text) => text.toLowerCase().replace(/[^a-z0-9_]+/g, '_')
