// Tests for the client-side form validators. Run with `npm test`.
import { describe, expect, test } from 'vitest'
import { validateContact, validateDemoRequest, validateEmailSetup, validateLogin } from './formValidation'

describe('validateLogin', () => {
  test('blocks an empty form and a bad email', () => {
    expect(validateLogin({ email: '', password: '' })).toEqual({ email: 'validation.enterEmail', password: 'validation.enterPassword' })
    expect(validateLogin({ email: 'nope', password: 'x' })).toEqual({ email: 'validation.validEmail' })
  })
  test('passes valid input', () => {
    expect(validateLogin({ email: ' a@b.co ', password: 'x' })).toEqual({})
  })
})

describe('validateDemoRequest', () => {
  const ok = { name: 'Ana', email: 'a@b.co', company: 'Acme', message: 'Hi' }
  test('requires every text field', () => {
    expect(Object.keys(validateDemoRequest({ name: ' ', email: '', company: '', message: '  ' }))).toEqual(['name', 'email', 'company', 'message'])
  })
  test('passes valid input and rejects a too long name', () => {
    expect(validateDemoRequest(ok)).toEqual({})
    expect(validateDemoRequest({ ...ok, name: 'a'.repeat(81) })).toEqual({ name: 'validation.tooLong' })
  })
})

describe('validateContact', () => {
  test('email is required on create but optional on edit', () => {
    expect(validateContact({ name: 'Ana', email: '' }, false)).toEqual({ email: 'validation.enterEmail' })
    expect(validateContact({ name: 'Ana', email: '' }, true)).toEqual({})
  })
  test('a typed email must be valid even on edit; a name is always required', () => {
    expect(validateContact({ name: '', email: 'bad' }, true)).toEqual({ name: 'validation.enterName', email: 'validation.validEmail' })
  })
})

describe('validateEmailSetup', () => {
  const ok = { address: 'a@b.co', password: 'p', imapHost: 'imap.b.co', imapPort: '993', smtpHost: 'smtp.b.co', smtpPort: '465' }
  test('passes valid input', () => {
    expect(validateEmailSetup(ok)).toEqual({})
  })
  test('rejects missing hosts, password and bad ports', () => {
    const errors = validateEmailSetup({ ...ok, password: '', imapHost: '', imapPort: '0', smtpPort: '70000' })
    expect(errors).toEqual({
      password: 'validation.enterMailPassword',
      imapHost: 'validation.enterHost',
      imapPort: 'validation.validPort',
      smtpPort: 'validation.validPort',
    })
    expect(validateEmailSetup({ ...ok, imapPort: '99a' })).toEqual({ imapPort: 'validation.validPort' })
  })
})
