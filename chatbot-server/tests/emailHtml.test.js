// Tests for helpers/emailHtml.js: the HTML of an incoming mail must come out harmless (no scripts, handlers, frames, remote
// loads or script links) while its wording, links and layout survive, and quoted earlier mails are split off. Run with `npm test`.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { cleanEmailHtml, MAX_HTML } from '../helpers/emailHtml.js'

const clean = (html, cids) => cleanEmailHtml(html, cids).html

describe('cleanEmailHtml', () => {
  test('removes scripts, styles, frames, forms, svg and event handlers but keeps the text', () => {
    const out = clean(
      '<html><head><title>Secret title</title><style>p{}</style></head><body onload="a()"><script>alert(1)</script><p onclick="b()">Hello <b>world</b></p>' +
        '<iframe src="https://evil"></iframe><object data="x"></object><embed src="x"><svg onload="c()"><text>shape</text></svg><form action="/x"><input name="a"></form></body></html>',
    )
    assert.match(out, /<p>Hello <b>world<\/b><\/p>/)
    assert.doesNotMatch(out, /script|alert|onload|onclick|iframe|object|embed|svg|<form|<input|Secret title|style/i)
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

  test('styles are limited to colours, sizes and alignment: no url(), position or expressions', () => {
    const out = clean('<p style="color:#a00;font-size:14px;text-align:center;background:url(http://t/x);position:fixed;width:expression(alert(1));background-color:red">x</p>')
    assert.match(out, /style="color:#a00;font-size:14px;text-align:center;background-color:red"/)
    assert.doesNotMatch(out, /url|position|expression/)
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
})
