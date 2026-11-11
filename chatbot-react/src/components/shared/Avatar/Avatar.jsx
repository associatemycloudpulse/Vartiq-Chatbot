// Avatar: small round badge showing a person's picture, or their initials on a colour picked from their name, or a bot icon.
// Styled by global `.avatar` / `.avatar-sm` / `.avatar-lg` classes in `assets/css/style.css` (no own CSS file).
// Rendered across the site and dashboard – see the `Avatar` component comment below for the full list.
import { Bot } from 'lucide-react'
import { initials } from 'helpers/formatTime'

// Picture sources an avatar may show (the server only stores these). Used in: this file (Avatar).
const SAFE_IMAGE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/

// Background colour palette for initials avatars. Used in: this file (colorFor)
const COLORS = ['#10b981', '#6366f1', '#0e9f6e', '#e8590c', '#8b5cf6', '#0c8599', '#4338ca', '#2f9e44']

/**
 * Turns a name into a simple hash and picks a colour from `COLORS`, so the same name always gets the same colour.
 * Used in: this file (Avatar background style)
 */
function colorFor(name = '') {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return COLORS[hash % COLORS.length]
}

/**
 * User/bot avatar. Props: `name` – used for initials and colour; `size` – 'sm' | 'md' (default) | 'lg';
 * `bot` – true shows a bot icon on the brand gradient instead of initials; `src` – optional profile picture (only a
 * JPEG/PNG/WebP data URL is shown, anything else falls back to the initials).
 * Used in: `components/chatWidget/ChatWidget.jsx`, `components/industries/IndustryShowcase.jsx`,
 * `layouts/AuthLayout.jsx`, `components/productPreview/ProductPreview.jsx`, `components/sidebar/AppSidebar.jsx`,
 * `pages/home/agentSection/AgentSection.jsx`,
 * `pages/admin/inbox/ConversationList.jsx`, `pages/admin/inbox/ConversationThread.jsx`,
 * `pages/admin/inbox/ContactPanel.jsx`, `pages/admin/contacts/Contacts.jsx`,
 * `pages/admin/reports/Reports.jsx`, `pages/admin/settings/Settings.jsx`
 */
export default function Avatar({ name, size = 'md', bot = false, src = '' }) {
  // Extra size class: none for 'md', otherwise ' avatar-sm' / ' avatar-lg'.
  const sizeClass = size === 'md' ? '' : ` avatar-${size}`

  // Bot variant: gradient background with a bot icon.
  if (bot) {
    return (
      <span className={`avatar${sizeClass}`} style={{ background: 'var(--grad-brand)' }}>
        <Bot size={size === 'sm' ? 14 : 18} />
      </span>
    )
  }

  // Profile picture: rendered as an image attribute only, and only for the data URLs the server accepts.
  if (typeof src === 'string' && SAFE_IMAGE.test(src)) {
    return (
      <span className={`avatar${sizeClass}`} aria-hidden="true">
        <img className="avatar-img" src={src} alt="" />
      </span>
    )
  }

  // Person variant: initials (from `helpers/formatTime`) on a name-based colour.
  return (
    <span className={`avatar${sizeClass}`} style={{ background: colorFor(name) }} aria-hidden="true">
      {initials(name)}
    </span>
  )
}
