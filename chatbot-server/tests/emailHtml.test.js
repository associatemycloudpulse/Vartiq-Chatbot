// Tests for helpers/emailHtml.js: the HTML of an incoming mail must come out harmless (no scripts, handlers, frames, remote
// loads or script links) while its wording, links and the sender's layout (sizes, spacing, table attributes, its own style
// sheet) survive, and quoted earlier mails are split off. Run with `npm test`.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { attachmentIdsIn, cleanEmailHtml, MAX_HTML } from '../helpers/emailHtml.js'

const clean = (html, cids) => cleanEmailHtml(html, cids).html

describe('cleanEmailHtml', () => {
  test('removes scripts, frames, forms, svg and event handlers but keeps the text', () => {
    const out = clean(
      '<html><head><title>Secret title</title><style>p{}</style></head><body onload="a()"><script>alert(1)</script><p onclick="b()">Hello <b>world</b></p>' +
        '<iframe src="https://evil"></iframe><object data="x"></object><embed src="x"><svg onload="c()"><text>shape</text></svg><form action="/x"><input name="a"></form></body></html>',
    )
    assert.match(out, /<p>Hello <b>world<\/b><\/p>/)
    assert.doesNotMatch(out, /script|alert|onload|onclick|iframe|object|embed|svg|<form|<input|Secret title/i)
  })

  test('links keep only safe addresses and always open in a new tab without the opener', () => {
    const out = clean('<a href="javascript:alert(1)">a</a><a href="data:text/html,x">b</a><a href="https://ok.example/?a=1&b=2" onclick="x()">c</a><a href="mailto:x@y.z">d</a>')
    assert.doesNotMatch(out, /javascript|data:|onclick/)
    assert.match(out, /<a href="https:\/\/ok\.example\/\?a=1&amp;b=2" target="_blank" rel="noopener noreferrer nofollow">c<\/a>/)
    assert.match(out, /href="mailto:x@y\.z"/)
  })

  test('no image is loaded by the page: remote addresses move to data-remote-src and data: images are dropped', () => {
    const out = clean('<img src="https://track.example/p.gif" width="1" height="1" onerror="x()"><img src="data:image/png;base64,AAAA"><img src="//cdn.example/x.png">')
    assert.doesNotMatch(out, /\ssrc=/)
    assert.doesNotMatch(out, /data:|onerror/)
    assert.match(out, /<img data-remote-src="https:\/\/track\.example\/p\.gif" width="1" height="1" \/>/)
    assert.equal((out.match(/<img/g) ?? []).length, 1, 'protocol-relative and data: images are dropped')
  })

  test('a cid: picture points at its saved attachment, an unknown cid disappears, and mail cannot forge the attributes', () => {
    const id = '0123456789abcdef01234567'
    const out = clean('<img src="cid:logo@x"><img src="cid:other"><img data-attachment="ffffffffffffffffffffffff" data-remote-src="http://x/">', new Map([['logo@x', id]]))
    assert.match(out, new RegExp(`<img data-attachment="${id}" />`))
    assert.equal((out.match(/<img/g) ?? []).length, 1)
    assert.doesNotMatch(out, /ffffffff|data-remote-src/)
  })

  test('inline styles never keep url(), position or expressions', () => {
    const out = clean('<p style="color:#a00;font-size:14px;text-align:center;background:url(http://t/x);position:fixed;width:expression(alert(1));background-color:red">x</p>')
    assert.match(out, /style="color:#a00;font-size:14px;text-align:center;background-color:red"/)
    assert.doesNotMatch(out, /url|position|expression/)
  })

  test('the layout the sender gave survives: spacing, sizes, borders, hidden text and button styles', () => {
    const button = clean('<a href="https://ok.example/j" class="btn" id="cta" style="BACKGROUND:#2557a7;color:#fff;Padding:12px 24px;border-radius:8px;display:inline-block">View job</a>')
    assert.match(button, /style="background:#2557a7;color:#fff;padding:12px 24px;border-radius:8px;display:inline-block"/)
    assert.match(button, /class="btn" id="cta"/)
    // The preview line a sender hides stays hidden.
    assert.match(clean('<div style="display:none;max-height:0;overflow:hidden;font-size:0">Preview</div>'), /style="display:none;max-height:0;overflow:hidden;font-size:0"/)
    const table = clean('<table width="600px" cellpadding="0" cellspacing="0" bgcolor="FFFFFF" role="presentation" style="margin:0 auto;max-width:600px"><tr valign="top"><td width="50%" height="20" align="center" bgcolor="#f3f2f1" style="padding:16px 24px;border-bottom:1px solid #d4d2d0">a</td></tr></table>')
    assert.match(table, /<table width="600" cellpadding="0" cellspacing="0" bgcolor="FFFFFF" role="presentation" style="margin:0 auto;max-width:600px">/)
    assert.match(table, /<td width="50%" height="20" align="center" bgcolor="#f3f2f1" style="padding:16px 24px;border-bottom:1px solid #d4d2d0">/)
    assert.match(clean('<font color="red" face="Arial, sans-serif" size="2">x</font>'), /<font color="red" face="Arial, sans-serif" size="2">x<\/font>/)
    // A picture keeps the size it was given, so a retina icon is not shown at twice its size.
    assert.match(clean('<img src="https://cdn.example/i.png" height="24" style="width:24px;display:block">'), /^<img data-remote-src="https:\/\/cdn\.example\/i\.png" height="24" style="width:24px;display:block" \/>$/)
  })

  test('nothing that places a mail over the app, loads by itself or grows with the window is kept in a style', () => {
    const out = clean('<p style="position:absolute;top:0;z-index:9;transform:scale(9);content:\'x\';background-image:url(http://t/x);color:var(--x);height:100vh;font-family:\'a\\75rl(x)\';margin:-10px;width:calc(100% - 10px)">x</p>')
    assert.equal(out, '<p style="margin:-10px;width:calc(100% - 10px)">x</p>')
    // Attribute values of the wrong form are dropped, not passed on.
    assert.equal(clean('<td width="javascript:1" align="x" bgcolor="url(x)" id="1 bad">c</td>'), '<td>c</td>')
  })

  test("the mail's own style sheet is kept once, without anything that fetches or runs", () => {
    const html = clean(
      '<html><head><style><!-- /* c */ @import url("https://evil.example/x.css"); @font-face{font-family:X;src:url(https://evil.example/f.woff)} p.MsoNormal{margin:0cm;font-size:11pt} .hero{background:url(https://t.example/bg.png);color:red;height:100vh} .x{behavior:url(x.htc);width:expression(alert(1))} a{background:u\\72l(https://t.example/z)} @media (max-width:600px){.col{width:100% !important}} --></style></head><body><p class="MsoNormal">Hello</p><style>.late{color:blue}</style></body></html>',
    )
    assert.match(html, /^<style>[^<]*<\/style><p class="MsoNormal">Hello<\/p>$/)
    assert.match(html, /p\.MsoNormal\{margin:0cm;font-size:11pt\}/)
    assert.match(html, /@media \(max-width:600px\)\{\.col\{width:100% !important\}\}/)
    assert.match(html, /\.late\{color:blue\}/)
    assert.match(html, /color:red/)
    assert.doesNotMatch(html, /url\(|@import|@font-face|evil\.example|t\.example\/bg|expression|behavior|100vh|<!--|\\|\/\*/)
    // A mail without a style sheet gets no <style> at all.
    assert.equal(clean('<p>Plain</p>'), '<p>Plain</p>')
  })

  test('colours and fonts set on <body> are kept on a wrapper; a bare <body> adds nothing', () => {
    assert.equal(clean('<body bgcolor="F4F4F4" text="#333333" lang="EN-US" style="word-wrap:break-word" onload="x()"><p>Hi</p></body>'), '<div lang="EN-US" style="background-color:#F4F4F4;color:#333333;word-wrap:break-word"><p>Hi</p></div>')
    assert.equal(clean('<html><body><p>Hi</p></body></html>'), '<p>Hi</p>')
  })

  test('tables survive and wide ones are not given dangerous attributes', () => {
    const out = clean('<table width="600" border="0" bgcolor="x" onclick="a()"><tr><td colspan="2" align="center">cell</td></tr></table>')
    assert.match(out, /<table width="600" border="0">/)
    assert.match(out, /<td colspan="2" align="center">cell<\/td>/)
    assert.doesNotMatch(out, /bgcolor|onclick/)
  })

  test('the quoted earlier mail is split off (Gmail wrapper or a blockquote) and both halves are balanced HTML', () => {
    const gmail = cleanEmailHtml('<div>Thanks!</div><div class="gmail_quote"><div class="gmail_attr">On Tue X wrote:</div><blockquote>old text<img src="https://t/p.gif"></blockquote></div>')
    assert.equal(gmail.html, '<div>Thanks!</div>')
    assert.match(gmail.quotedHtml, /^<div class="gmail_quote">.*old text.*<\/blockquote><\/div>$/s)
    assert.match(gmail.quotedHtml, /data-remote-src="https:\/\/t\/p\.gif"/, 'the second pass keeps the safe image values')

    const plain = cleanEmailHtml('<p>Reply</p><blockquote>quoted</blockquote>')
    assert.deepEqual(plain, { html: '<p>Reply</p>', quotedHtml: '<blockquote>quoted</blockquote>' })

    const wholeIsQuote = cleanEmailHtml('<blockquote>only this</blockquote>')
    assert.equal(wholeIsQuote.quotedHtml, '', 'a mail that is only a quote is shown whole')
    assert.match(wholeIsQuote.html, /only this/)
  })

  test('no HTML gives empty strings and a huge body is cut before it is parsed', () => {
    assert.deepEqual(cleanEmailHtml(''), { html: '', quotedHtml: '' })
    assert.deepEqual(cleanEmailHtml(undefined), { html: '', quotedHtml: '' })
    const big = cleanEmailHtml(`<p>${'a'.repeat(MAX_HTML * 3)}</p>`)
    assert.ok(big.html.length <= MAX_HTML + 20)
  })

  test('both halves of a split mail start with its style sheet', () => {
    const mail = cleanEmailHtml('<style>.a{color:red}</style><div class="a">Thanks!</div><div id="q" class="gmail_quote"><blockquote>old</blockquote></div>')
    assert.equal(mail.html, '<style>.a{color:red}</style><div class="a">Thanks!</div>')
    assert.equal(mail.quotedHtml, '<style>.a{color:red}</style><div id="q" class="gmail_quote"><blockquote>old</blockquote></div>')
  })
})

describe('attachmentIdsIn', () => {
  test('lists the attachments a cleaned mail shows as pictures, and nothing a text merely mentions', () => {
    const id = 'aaaaaaaaaaaaaaaaaaaaaaaa'
    const html = clean(`<p>data-attachment="bbbbbbbbbbbbbbbbbbbbbbbb"</p><img src="cid:logo@x" width="40">`, new Map([['logo@x', id]]))
    assert.deepEqual([...attachmentIdsIn(html)], [id])
    assert.equal(attachmentIdsIn('').size, 0)
    assert.equal(attachmentIdsIn(undefined).size, 0)
  })
})
