// Tests for helpers/emailFrame.js: the page a mail is drawn in must let nothing load by itself, keep the picture rules inside
// the frame, and report a sensible height. Run with `npm test`.
import { describe, expect, test } from 'vitest'
import { FRAME_SANDBOX, MAIL_ROOT_ID, MAX_FRAME_HEIGHT, MAX_IMAGE_HEIGHT, frameCsp, mailFrameDocument, mailFrameHeight } from './emailFrame'

describe('frameCsp', () => {
  test('nothing loads from outside until the agent allows pictures, and then only pictures', () => {
    const blocked = frameCsp(false)
    expect(blocked).toContain("default-src 'none'")
    expect(blocked).toContain('img-src blob:;')
    expect(blocked).not.toMatch(/https?:/)
    const allowed = frameCsp(true)
    expect(allowed).toContain('img-src blob: http: https:;')
    // Scripts, style sheets, fonts and frames from outside are never allowed.
    for (const policy of [blocked, allowed]) expect(policy).not.toMatch(/script-src|font-src [^']|frame-src [^']|style-src [^;]*https?:/)
  })
})

describe('FRAME_SANDBOX', () => {
  test('the frame can open links but never run scripts, send forms or move the app', () => {
    expect(FRAME_SANDBOX.split(' ').sort()).toEqual(['allow-popups', 'allow-popups-to-escape-sandbox', 'allow-same-origin'])
  })
})

describe('mailFrameDocument', () => {
  test('wraps the mail in a page with the policy first, the picture rules and the mail inside the root', () => {
    const page = mailFrameDocument('<p>Hello</p>')
    expect(page.startsWith('<!doctype html>')).toBe(true)
    expect(page.indexOf('Content-Security-Policy')).toBeLessThan(page.indexOf('<style>'))
    expect(page).toContain(`content="${frameCsp(false)}"`)
    expect(page).toContain('<base target="_blank">')
    expect(page).toContain(`<div id="${MAIL_ROOT_ID}" data-remote="0"><p>Hello</p></div>`)
    // The rules asked for: never wider than the mail, never taller than the cap, proportions kept.
    expect(page).toContain(`img { max-width: 100% !important; max-height: ${MAX_IMAGE_HEIGHT}px !important; object-fit: contain; }`)
    expect(MAX_IMAGE_HEIGHT).toBe(300)
  })

  test('after "Load images" the page allows outside pictures and says so on its root', () => {
    const page = mailFrameDocument('<p>x</p>', { showRemote: true })
    expect(page).toContain(`content="${frameCsp(true)}"`)
    expect(page).toContain('data-remote="1"')
  })

  test('a mail saved before layouts were kept is marked, a newer one is not, and no mail is still a page', () => {
    expect(mailFrameDocument('<p>x</p>', { legacy: true })).toContain(`<div id="${MAIL_ROOT_ID}" class="is-legacy" data-remote="0">`)
    expect(mailFrameDocument('<p>x</p>')).not.toContain('class="is-legacy"')
    expect(mailFrameDocument(undefined)).toContain(`<div id="${MAIL_ROOT_ID}" data-remote="0"></div>`)
  })
})

describe('mailFrameHeight', () => {
  test('the content rounded up, plus the sideways scrollbar of a wide mail', () => {
    expect(mailFrameHeight(412.2)).toBe(413)
    expect(mailFrameHeight(400, 15)).toBe(415)
    expect(mailFrameHeight(400, -3)).toBe(400)
  })

  test('nothing yet gives 0 and an endless mail stops at the limit', () => {
    expect(mailFrameHeight(0)).toBe(0)
    expect(mailFrameHeight(undefined)).toBe(0)
    expect(mailFrameHeight(10 ** 9)).toBe(MAX_FRAME_HEIGHT)
  })
})
