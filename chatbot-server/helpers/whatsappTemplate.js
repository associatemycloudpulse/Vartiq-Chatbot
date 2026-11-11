// Pure helpers for WhatsApp message templates (no database, no network): the rules Meta applies to a text template's body,
// how a template is sent to Meta for approval and how one Meta sends back is read. Kept apart so they are easy to test.
// Imported by validations/schemas.js, helpers/whatsapp.js and services/whatsappTemplateService.js.

// Most variables ({{1}}, {{2}} ...) one template may hold. Used in: this file (checkTemplateBody).
export const MAX_VARIABLES = 10
// Longest sample value for a variable. Used in: this file (checkTemplateBody).
export const MAX_EXAMPLE_LENGTH = 100

const PLACEHOLDER = /\{\{([^{}]*)\}\}/g

/**
 * The numbers of the {{n}} variables a body uses, in order of appearance (duplicates kept), or null when it holds a
 * placeholder that is not a plain number such as {{name}}.
 * Used in: this file (variableCount, checkTemplateBody).
 */
const variableNumbers = (body) => {
  const numbers = []
  for (const [, inside] of body.matchAll(PLACEHOLDER)) {
    if (!/^[1-9]\d*$/.test(inside)) return null
    numbers.push(Number(inside))
  }
  return numbers
}

/**
 * How many different variables a body uses ({{1}}, {{2}} ...); 0 for a plain text body.
 * Used in: services/whatsappTemplateService.js, validations/schemas.js.
 */
export const variableCount = (body) => new Set(variableNumbers(body) ?? []).size

/**
 * Checks a template body and its sample values against Meta's rules and returns the first problem in plain words, or null
 * when it is fine: numbered variables only, counted 1..n without gaps, none at the very start or end, and one sample
 * value for each (Meta refuses a template without samples).
 * Used in: validations/schemas.js (createWhatsappTemplate).
 */
export const checkTemplateBody = (body, examples = []) => {
  const text = (body ?? '').trim()
  const numbers = variableNumbers(text)
  if (numbers === null) return 'Use numbered variables such as {{1}}, not names.'
  if (/\{\{|\}\}/.test(text.replace(PLACEHOLDER, ''))) return 'A variable must look like {{1}}.'
  const count = new Set(numbers).size
  if (count > MAX_VARIABLES) return `Use at most ${MAX_VARIABLES} variables.`
  for (let n = 1; n <= count; n += 1) {
    if (!numbers.includes(n)) return 'Number the variables 1, 2, 3 ... without skipping one.'
  }
  if (count && (/^\{\{\d+\}\}/.test(text) || /\{\{\d+\}\}$/.test(text))) return 'The message cannot start or end with a variable. Add some text around it.'
  if (examples.length !== count) return count ? `Add a sample value for each of the ${count} variable(s).` : 'Remove the sample values: this message has no variables.'
  if (examples.some((example) => !String(example).trim() || String(example).length > MAX_EXAMPLE_LENGTH)) {
    return `Each sample value must be filled in and at most ${MAX_EXAMPLE_LENGTH} characters.`
  }
  return null
}

/**
 * The text of a template with its variables filled in (`values[0]` replaces {{1}} ...); a missing value leaves the
 * placeholder as it is. Used for the preview and, later, the text saved on a sent message.
 * Used in: services/whatsappTemplateService.js.
 */
export const fillTemplate = (body, values = []) => body.replace(PLACEHOLDER, (placeholder, inside) => values[Number(inside) - 1] ?? placeholder)

/**
 * The request body Meta expects to create a text template (a BODY with its samples, an optional FOOTER).
 * Used in: helpers/whatsapp.js (createTemplate).
 */
export const buildMetaTemplate = ({ name, language, category, body, footer, examples = [] }) => {
  const components = [{ type: 'BODY', text: body, ...(examples.length && { example: { body_text: [examples] } }) }]
  if (footer) components.push({ type: 'FOOTER', text: footer })
  return { name, language, category, components }
}

/**
 * Reads one template of Meta's list into the fields we save. `supported` is false when it has a header or buttons, which
 * the inbox cannot fill in yet (it only sends text bodies).
 * Used in: services/whatsappTemplateService.js (sync).
 */
export const readMetaTemplate = (raw) => {
  const component = (type) => raw.components?.find((item) => item.type === type)
  const body = component('BODY')
  return {
    name: raw.name,
    language: raw.language,
    category: raw.category,
    status: raw.status,
    metaTemplateId: raw.id ?? null,
    rejectionReason: raw.rejected_reason && raw.rejected_reason !== 'NONE' ? raw.rejected_reason : null,
    body: body?.text ?? '',
    footer: component('FOOTER')?.text ?? '',
    examples: body?.example?.body_text?.[0] ?? [],
    supported: Boolean(body?.text) && !component('HEADER') && !component('BUTTONS'),
  }
}
