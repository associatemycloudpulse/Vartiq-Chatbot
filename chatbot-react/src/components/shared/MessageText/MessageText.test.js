import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import MessageText from './MessageText.jsx'

const html = (text) => renderToStaticMarkup(createElement(MessageText, { text }))

describe('MessageText links', () => {
  test('links a bare URL without its trailing punctuation', () => {
    const out = html('See https://example.com/a?b=1.')
    expect(out).toContain('<a href="https://example.com/a?b=1" target="_blank" rel="noopener noreferrer nofollow">https://example.com/a?b=1</a>.')
  })

  test('turns a markdown link into a link with its label and strips ** from the label', () => {
    const out = html('[ Keep Premium **→**](https://mermaid.ai/pricing/?utm_source=brevo&utm_medium=x)')
    expect(out).toContain('href="https://mermaid.ai/pricing/?utm_source=brevo&amp;utm_medium=x"')
    expect(out).toContain('>Keep Premium →</a>')
  })

  test('renders **bold** and keeps all other text', () => {
    expect(html('a **b** c')).toContain('a <strong>b</strong> c')
  })

  test('never makes a javascript: link', () => {
    expect(html('[x](javascript:alert(1))')).not.toContain('<a ')
  })
})
