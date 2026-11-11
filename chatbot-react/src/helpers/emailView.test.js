// @vitest-environment jsdom
import { describe, expect, test } from 'vitest'
import { cleanForDisplay, formatBytes, isTrackingPixel, isTrustedSender, parseAddresses, replyAllRecipients, splitSignature, trustSender } from './emailView'

describe('cleanForDisplay', () => {
  test('removes scripts, handlers, frames, forms, styles and every src, keeping wording and our own data attributes', () => {
    const out = cleanForDisplay(
      '<p onclick="x()">Hi <b>there</b></p><script>alert(1)</script><iframe src="https://evil"></iframe><form action="/x"><input></form><style>p{}</style><img src="https://t/p.gif" data-remote-src="https://t/p.gif" onerror="y()">',
    )
    expect(out).toContain('<p>Hi <b>there</b></p>')
    expect(out).toContain('data-remote-src="https://t/p.gif"')
    expect(out).not.toMatch(/script|alert|onclick|onerror|iframe|<form|<input|<style|\ssrc=/i)
  })

  test('links open in a new tab without the opener and only http, https, mailto and tel are kept', () => {
    const out = cleanForDisplay('<a href="https://ok.example/">a</a><a href="javascript:alert(1)">b</a><a href="data:text/html,x">c</a><a href="mailto:a@b.co">d</a>')
    expect(out).toContain('<a href="https://ok.example/" target="_blank" rel="noopener noreferrer nofollow">a</a>')
    expect(out).not.toMatch(/javascript|data:/)
    expect(out).toContain('href="mailto:a@b.co"')
  })

  test('svg and math are removed', () => {
    expect(cleanForDisplay('<svg onload="a()"><circle/></svg><math><mi>x</mi></math>ok')).toBe('ok')
  })
})

describe('isTrackingPixel', () => {
  test('a picture declared 2 px or smaller is a tracking pixel', () => {
    expect(isTrackingPixel('1', '1')).toBe(true)
    expect(isTrackingPixel('0', undefined)).toBe(true)
    expect(isTrackingPixel('600', '2')).toBe(true)
    expect(isTrackingPixel('600', '400')).toBe(false)
    expect(isTrackingPixel(undefined, undefined)).toBe(false)
  })
})

describe('trusted senders', () => {
  test('a sender is trusted only after the agent chose it, ignoring letter case, and the list survives a reload', () => {
    localStorage.clear()
    expect(isTrustedSender('News@Linkedin.com')).toBe(false)
    trustSender(' News@Linkedin.com ')
    expect(isTrustedSender('news@linkedin.com')).toBe(true)
    expect(isTrustedSender('other@linkedin.com')).toBe(false)
    expect(JSON.parse(localStorage.getItem('vartiq:trusted-image-senders'))).toEqual(['news@linkedin.com'])
  })

  test('empty addresses are never trusted or saved, and a damaged list is ignored', () => {
    localStorage.clear()
    trustSender('')
    expect(isTrustedSender('')).toBe(false)
    expect(localStorage.getItem('vartiq:trusted-image-senders')).toBeNull()
    localStorage.setItem('vartiq:trusted-image-senders', '{broken')
    expect(isTrustedSender('a@b.co')).toBe(false)
    trustSender('a@b.co')
    expect(isTrustedSender('a@b.co')).toBe(true)
  })

  test('keeps the last 200 senders only', () => {
    localStorage.clear()
    for (let i = 0; i < 205; i += 1) trustSender(`s${i}@x.io`)
    expect(JSON.parse(localStorage.getItem('vartiq:trusted-image-senders'))).toHaveLength(200)
    expect(isTrustedSender('s0@x.io')).toBe(false)
    expect(isTrustedSender('s204@x.io')).toBe(true)
  })
})

describe('formatBytes', () => {
  test('writes B, KB and MB', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2 KB')
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB')
    expect(formatBytes(undefined)).toBe('')
  })
})

describe('replyAllRecipients', () => {
  test('the customer in To, the others in Cc, never the support mailbox or anyone twice', () => {
    const message = {
      mail: {
        mailbox: 'support@acme.test',
        from: { address: 'nia@customer.test' },
        to: [{ address: 'Support@Acme.test' }, { address: 'bo@customer.test' }],
        cc: [{ address: 'bo@customer.test' }, { address: 'nia@customer.test' }, { address: 'cc@customer.test' }],
      },
    }
    expect(replyAllRecipients(message, 'nia@customer.test')).toEqual({ to: ['nia@customer.test'], cc: ['bo@customer.test', 'cc@customer.test'] })
  })
})

describe('parseAddresses', () => {
  test('splits on commas, semicolons and spaces, lower-cases, de-duplicates and reports what is not an address', () => {
    expect(parseAddresses('A@x.com, b@y.org; a@x.com nope')).toEqual({ list: ['a@x.com', 'b@y.org'], invalid: ['nope'] })
    expect(parseAddresses('')).toEqual({ list: [], invalid: [] })
  })
})

describe('splitSignature', () => {
  test('splits at the "-- " line and keeps all the text', () => {
    expect(splitSignature('Hello\n\n-- \nNia\nAcme')).toEqual({ body: 'Hello\n', signature: 'Nia\nAcme' })
    expect(splitSignature('no signature here')).toEqual({ body: 'no signature here', signature: '' })
    expect(splitSignature('-- \nonly')).toEqual({ body: '-- \nonly', signature: '' })
  })
})
