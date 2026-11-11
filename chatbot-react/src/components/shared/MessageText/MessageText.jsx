// MessageText: renders a chat / FAQ answer, turning "- item" lines into a bullet list and "1. step" lines into a
// numbered list; every other line becomes a paragraph. Styled by `components/shared/MessageText/messageText.css`.
// Rendered by `components/chatWidget/ChatWidget.jsx`, `pages/admin/inbox/ConversationThread.jsx`.
import './messageText.css'

// Bullet line ("- item" or "• item"). Used in: this file (toBlocks)
const BULLET = /^\s*[-•]\s+(.*)$/
// Numbered line ("1. step" or "1) step"). Used in: this file (toBlocks)
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/

// Inline pieces worth styling, in priority order: a markdown link "[label](https://…)" (emails converted from HTML to text
// contain these), a bare http(s) URL (its last character cannot be punctuation, so "see https://x.com." links cleanly) and
// "**bold**". Used in: this file (renderInline).
const INLINE = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>]*[^\s<>.,;:!?'")\]])|\*\*([^*]+)\*\*/g

/**
 * Turns one line into text, bold and safe links (http / https only, opened in a new tab without leaking the opener or
 * referrer). Nothing is dropped except the markdown markers themselves. Used in: this file (MessageText).
 */
function renderInline(line) {
  const parts = []
  let last = 0
  for (const match of line.matchAll(INLINE)) {
    if (match.index > last) parts.push(line.slice(last, match.index))
    const [, label, labelUrl, bareUrl, bold] = match
    if (bold !== undefined) parts.push(<strong key={match.index}>{bold}</strong>)
    else {
      const url = labelUrl ?? bareUrl
      parts.push(
        <a key={match.index} href={url} target="_blank" rel="noopener noreferrer nofollow">
          {label?.replaceAll('**', '').trim() || url}
        </a>,
      )
    }
    last = match.index + match[0].length
  }
  if (last < line.length) parts.push(line.slice(last))
  return parts
}

/**
 * Splits text into blocks: { type: 'p', text } for plain lines and { type: 'ul' | 'ol', items } for runs of list lines.
 * Used in: this file (MessageText)
 */
function toBlocks(text = '') {
  const blocks = []
  for (const line of text.split('\n')) {
    const bullet = line.match(BULLET)
    const numbered = !bullet && line.match(NUMBERED)
    const type = bullet ? 'ul' : numbered ? 'ol' : 'p'
    if (type === 'p') {
      if (line.trim()) blocks.push({ type, text: line })
      continue
    }
    const last = blocks.at(-1)
    const item = (bullet ?? numbered)[1]
    if (last?.type === type) last.items.push(item)
    else blocks.push({ type, items: [item] })
  }
  return blocks
}

/**
 * Formatted message body. Props: `text` – message text (newline-separated, may contain list lines).
 * Used in: see the file header.
 */
export default function MessageText({ text }) {
  return (
    <div className="message-text">
      {toBlocks(text).map((block, index) => {
        if (block.type === 'p') return <p key={index}>{renderInline(block.text)}</p>
        const List = block.type
        return (
          <List key={index}>
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>{renderInline(item)}</li>
            ))}
          </List>
        )
      })}
    </div>
  )
}
