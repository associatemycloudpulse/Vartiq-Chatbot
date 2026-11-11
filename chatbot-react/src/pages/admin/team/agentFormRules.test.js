// Tests for the Add / Edit agent form rules (pages/admin/team/agentFormRules.js). Run with `npm test`.
import { describe, expect, test } from 'vitest'
import { fieldOfServerError, formFromAgent, validate } from './agentFormRules'

const good = { name: 'Priya Sharma', email: 'priya@example.com', phone: '+919876543210', maxActive: '' }
const create = { country: 'IN', changed: true, required: true }
const edit = { country: 'IN', changed: false, required: false }

describe('the form has no password', () => {
  test('a blank form and a saved agent carry only name, email, phone and the open-conversation limit', () => {
    expect(Object.keys(formFromAgent())).toEqual(['name', 'email', 'phone', 'maxActive'])
    expect(Object.keys(formFromAgent({ name: 'A', email: 'a@b.co', phone: '+911', maxActiveConversations: 4 }))).toEqual(['name', 'email', 'phone', 'maxActive'])
    expect(formFromAgent({ maxActiveConversations: 4 }).maxActive).toBe('4')
    expect(formFromAgent({ maxActiveConversations: null }).maxActive).toBe('')
  })

  test('a typed password or confirmation is not looked at (there is no such field to be wrong)', () => {
    expect(validate({ ...good, password: 'x', confirm: 'y' }, create)).toEqual({})
  })
})

describe('validate', () => {
  test('a complete form is valid', () => {
    expect(validate(good, create)).toEqual({})
  })

  test('name: required, 2 to 80 characters', () => {
    expect(validate({ ...good, name: '   ' }, create).name).toBeTruthy()
    expect(validate({ ...good, name: 'A' }, create).name).toBeTruthy()
    expect(validate({ ...good, name: 'x'.repeat(81) }, create).name).toBeTruthy()
    expect(validate({ ...good, name: 'Al' }, create).name).toBeUndefined()
  })

  test('email: required and well formed', () => {
    expect(validate({ ...good, email: '' }, create).email).toBeTruthy()
    for (const bad of ['plain', 'a@b', '@b.com', 'a b@c.com']) expect(validate({ ...good, email: bad }, create).email, bad).toBeTruthy()
    expect(validate({ ...good, email: ' priya@example.com ' }, create).email).toBeUndefined()
  })

  test('phone: required for an invitation, optional when editing, a real number of the chosen country when typed or changed', () => {
    expect(validate({ ...good, phone: '' }, create).phone).toBe('team.form.phoneRequired')
    expect(validate({ ...good, phone: '' }, edit).phone).toBeUndefined()
    expect(validate({ ...good, phone: '+91123' }, create).phone).toBeTruthy()
    expect(validate({ ...good, phone: '+91123' }, edit).phone, 'an unchanged saved number is not re-checked').toBeUndefined()
    expect(validate({ ...good, phone: '+91123' }, { ...edit, changed: true }).phone).toBeTruthy()
  })

  test('only Indian numbers are accepted while the form is limited to India', () => {
    const india = { country: 'IN', onlyCountry: 'IN', changed: true, required: false }
    expect(validate({ ...good, phone: '+919876543210' }, india).phone).toBeUndefined()
    expect(validate({ ...good, phone: '+14155552671' }, { ...india, country: 'US' }).phone).toBe('team.form.phoneIndiaOnly')
    expect(validate({ ...good, phone: '+91123' }, india).phone).toBe('contacts.phoneInvalid')
    expect(validate({ ...good, phone: '' }, india).phone, 'the number itself is optional').toBeUndefined()
    expect(validate({ ...good, phone: '+14155552671' }, { ...india, country: 'US', changed: false }).phone, 'an unchanged saved number is left alone').toBeUndefined()
  })

  test('most open conversations: empty (workspace limit) or a whole number from 1 to 100', () => {
    for (const ok of ['', '1', '100', ' 7 ']) expect(validate({ ...good, maxActive: ok }, create).maxActive, ok).toBeUndefined()
    for (const bad of ['0', '101', '2.5', 'abc', '-3']) expect(validate({ ...good, maxActive: bad }, create).maxActive, bad).toBe('team.form.maxActiveInvalid')
  })

  test('reports every problem at once, so the form can mark all of them', () => {
    expect(Object.keys(validate({ name: '', email: 'x', phone: '', maxActive: '0' }, create)).sort()).toEqual(['email', 'maxActive', 'name', 'phone'])
  })
})

describe('fieldOfServerError', () => {
  test('a taken email or an invitation already sent belongs under the email field', () => {
    expect(fieldOfServerError('An account with this email already exists.')).toBe('email')
    expect(fieldOfServerError('An invitation was already sent to this email and has not been accepted yet. Open that agent and use Resend invitation instead.')).toBe('email')
  })

  test('a taken phone number belongs under the phone field', () => {
    expect(fieldOfServerError('An account with this phone number already exists.')).toBe('phone')
  })

  test('anything else stays a general message', () => {
    expect(fieldOfServerError('We could not send the email right now. Please try again in a few minutes.')).toBeNull()
    expect(fieldOfServerError('Network Error')).toBeNull()
    expect(fieldOfServerError(undefined)).toBeNull()
  })
})
