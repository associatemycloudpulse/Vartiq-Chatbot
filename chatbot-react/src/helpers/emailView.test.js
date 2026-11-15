// @vitest-environment jsdom
import { describe, expect, test } from 'vitest'
import { cleanForDisplay, fittedImageWidth, formatBytes, hasOwnSize, isSpacerImage, isTrackingPixel, isTrustedSender, mailImageSize, parseAddresses, replyAllRecipients, splitSignature, trustSender } from './emailView'

describe('cleanForDisplay', () => {
  test('removes scripts, handlers, frames, forms and every src, keeping wording and our own data attributes', () => {
    const out = cleanForDisplay(
      '<p onclick="x()">Hi <b>there</b></p><script>alert(1)</script><iframe src="https://evil"></iframe><form action="/x"><input></form><style>p{}</style><img src="https://t/p.gif" data-remote-src="https://t/p.gif" onerror="y()">',
    )
    expect(out).toContain('<p>Hi <b>there</b></p>')
    expect(out).toContain('data-remote-src="https://t/p.gif"')
    expect(out).not.toMatch(/script|alert|onclick|onerror|iframe|<form|<input|\ssrc=/i)
  })

  test("the mail's own style sheet, classes and sizes are kept for the mail frame, also when the sheet comes first", () => {
    const out = cleanForDisplay('<style>p.MsoNormal{margin:0cm}@media (max-width:600px){.col{width:100% !important}}</style><p class="MsoNormal" id="first" style="padding:4px 8px">Hi</p>')
    expect(out).toContain('<style>p.MsoNormal{margin:0cm}@media (max-width:600px){.col{width:100% !important}}</style>')
    expect(out).toContain('<p class="MsoNormal" id="first" style="padding:4px 8px">Hi</p>')
    // A link on a dark cell is left to the mail's own style sheet when it brought one.
    expect(cleanForDisplay('<style>a{color:#ffe600}</style><table><tr><td style="background:#0065ff"><a href="https://x.co/">Go</a></td></tr></table>')).not.toContain('#ffffff')
  })

  test('links open in a new tab without the opener and only http, https, mailto and tel are kept', () => {
    const out = cleanForDisplay('<a href="https://ok.example/">a</a><a href="javascript:alert(1)">b</a><a href="data:text/html,x">c</a><a href="mailto:a@b.co">d</a>')
    expect(out).toContain('<a href="https://ok.example/" target="_blank" rel="noopener noreferrer nofollow">a</a>')
    expect(out).not.toMatch(/javascript|data:/)
    expect(out).toContain('href="mailto:a@b.co"')
  })

  test('a link on a dark button turns white, but only when the sender gave it no colour and the background is dark', () => {
    const dark = cleanForDisplay('<table><tr><td style="background-color:#0065ff"><a href="https://x.co/">Register now</a></td></tr></table>')
    expect(dark).toMatch(/<a [^>]*style="color:#ffffff"/)
    expect(cleanForDisplay('<table><tr><td bgcolor="#0065ff"><a href="https://x.co/">Register now</a></td></tr></table>')).toMatch(/<a [^>]*style="color:#ffffff"/)
    const inline = cleanForDisplay('<a href="https://x.co/" style="background-color: rgb(0, 82, 204); padding: 8px">Go</a>')
    expect(inline).toContain('color:#ffffff')
    expect(cleanForDisplay('<table><tr><td style="background:#eaecf0"><a href="https://x.co/">Read</a></td></tr></table>')).not.toContain('color:#ffffff')
    // the nearest background wins: a light cell inside a dark one keeps the normal link colour
    expect(cleanForDisplay('<table><tr><td style="background:#0065ff"><table><tr><td style="background:#ffffff"><a href="https://x.co/">x</a></td></tr></table></td></tr></table>')).not.toContain('color:#ffffff')
    expect(cleanForDisplay('<table><tr><td style="background:#0065ff"><a href="https://x.co/" style="color:#ffe600">Go</a></td></tr></table>')).not.toContain('#ffffff')
    expect(cleanForDisplay('<p><a href="https://x.co/">plain</a></p>')).not.toContain('style=')
  })

  test('the senders sizes and table layout survive (width, height, colspan, align, bgcolor), while a link is still only http, https, mailto or tel', () => {
    const out = cleanForDisplay('<table width="600" bgcolor="#eaecf0"><tr><td colspan="2" align="center"><img data-remote-src="https://i/a.png" width="40" height="24"></td></tr></table><a href="javascript:alert(1)">x</a><a href="/relative">y</a><a href="HTTPS://ok.example/">z</a>')
    expect(out).toContain('width="600"')
    expect(out).toContain('bgcolor="#eaecf0"')
    expect(out).toContain('colspan="2"')
    expect(out).toContain('align="center"')
    expect(out).toMatch(/<img [^>]*width="40"[^>]*height="24"/)
    expect(out).not.toContain('javascript')
    expect(out).not.toContain('href="/relative"')
    expect(out).toContain('href="HTTPS://ok.example/"')
  })

  test('svg and math are removed', () => {
    expect(cleanForDisplay('<svg onload="a()"><circle/></svg><math><mi>x</mi></math>ok')).toBe('ok')
  })
})

describe('mailImageSize', () => {
  test('icons are shown small, logos and badges moderate, banners as they are, big pictures at full width', () => {
    expect(mailImageSize(96, 96)).toEqual({ width: 28 }) // retina icon
    expect(mailImageSize(120, 60)).toEqual({ width: 28 }) // arrow, wide icon: longest side 28
    expect(mailImageSize(20, 20)).toEqual({ width: 20 }) // already tiny: never enlarged
    expect(mailImageSize(540, 160)).toEqual({ width: 180 }) // app-store badge
    expect(mailImageSize(300, 80)).toEqual({ width: 150 }) // logo: half its size
    expect(mailImageSize(600, 100)).toEqual({ width: 600 }) // wide strip keeps its size
    expect(mailImageSize(1200, 600)).toEqual({ width: null }) // hero image: full width
  })

  test('an unknown size gives nothing', () => {
    expect(mailImageSize(0, 0)).toBeNull()
    expect(mailImageSize(undefined, 10)).toBeNull()
  })
})

describe('fittedImageWidth', () => {
  test('a picture squeezed by the 300 px height cap is narrowed to its own proportions', () => {
    expect(fittedImageWidth(600, 300, 1200, 800)).toBe(450) // declared 600 x 400, capped to 300 high
    expect(fittedImageWidth(800, 300, 1000, 1000)).toBe(300) // square photo at the width of the mail
  })

  test('a picture squeezed by the width of the mail loses its empty band above and below', () => {
    expect(fittedImageWidth(300, 200, 900, 300)).toBe(300) // height attribute 200, narrowed to a 300 px phone screen
  })

  test('a picture whose box already matches it is left alone, and nothing is ever enlarged', () => {
    expect(fittedImageWidth(600, 400, 1200, 800)).toBeNull()
    expect(fittedImageWidth(28, 28, 96, 96)).toBeNull() // small icon
    expect(fittedImageWidth(135, 40.5, 270, 81)).toBeNull() // badge at half its size
    expect(fittedImageWidth(450, 300.4, 1200, 800)).toBeNull() // under a pixel of rounding
    expect(fittedImageWidth(600, 300, 1200, 800)).toBeLessThanOrEqual(600)
  })

  test('an unknown size gives nothing', () => {
    expect(fittedImageWidth(0, 0, 100, 100)).toBeNull()
    expect(fittedImageWidth(100, 100, 0, 0)).toBeNull()
    expect(fittedImageWidth(undefined, 100, 100, 100)).toBeNull()
  })
})

describe('isSpacerImage', () => {
  test('only a loaded picture that is really 2 px or smaller both ways is a spacer', () => {
    expect(isSpacerImage(1, 1)).toBe(true)
    expect(isSpacerImage(2, 2)).toBe(true)
    expect(isSpacerImage(600, 1)).toBe(false) // a divider line is kept
    expect(isSpacerImage(96, 96)).toBe(false)
    expect(isSpacerImage(0, 0)).toBe(false) // not loaded yet
  })
})

describe('hasOwnSize', () => {
  const img = (attrs) => {
    const el = document.createElement('img')
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value)
    return el
  }
  test('a width / height attribute or an inline size counts, nothing else does', () => {
    expect(hasOwnSize(img({ width: '40' }))).toBe(true)
    expect(hasOwnSize(img({ height: '40' }))).toBe(true)
    expect(hasOwnSize(img({ style: 'border:0; width: 50px' }))).toBe(true)
    expect(hasOwnSize(img({ style: 'max-width:100%' }))).toBe(true)
    expect(hasOwnSize(img({ style: 'border:0' }))).toBe(false)
    expect(hasOwnSize(img({ alt: 'x' }))).toBe(false)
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
