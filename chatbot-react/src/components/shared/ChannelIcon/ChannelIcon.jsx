// ChannelIcon: small coloured badge that tells which channel a conversation came from (Website, WhatsApp, Messenger,
// Instagram or Email), optionally followed by the channel name. The icons match the ones in Settings → Inboxes.
// Styled by ./channelIcon.css.
// Rendered by pages/admin/inbox/ConversationList.jsx, pages/admin/inbox/ConversationThread.jsx and pages/admin/settings/Settings.jsx.
import { Camera, Mail, MessageCircle, MessagesSquare, Phone } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import './channelIcon.css'
import { cap } from 'helpers/classNames'


// Conversation `inbox` name (constant.inbox on the server) -> icon and css modifier. Used in: this file (ChannelIcon).
export const CHANNELS = {
  Website: { Icon: MessageCircle, key: 'website' },
  WhatsApp: { Icon: Phone, key: 'whatsapp' },
  Messenger: { Icon: MessagesSquare, key: 'messenger' },
  Instagram: { Icon: Camera, key: 'instagram' },
  Email: { Icon: Mail, key: 'email' },
}

/**
 * Channel badge. Props: `inbox` – the conversation's inbox name ("WhatsApp", ...); `size` – icon size in px (default 12);
 * `withLabel` – also write the channel name next to the badge. An unknown inbox falls back to the Website look.
 * Used in: pages/admin/inbox/ConversationList.jsx, pages/admin/inbox/ConversationThread.jsx.
 */
export default function ChannelIcon({ inbox, size = 12, withLabel = false }) {
  const { t } = useTranslation()
  const { Icon, key } = CHANNELS[inbox] ?? CHANNELS.Website
  // Shown name in the current language (locales/en.json "channels"); an unknown inbox keeps its own name.
  const name = CHANNELS[inbox] ? t(`channels.${key}`) : inbox
  return (
    <span className="channelChip" title={name}>
      <span className={`channelIcon is${cap(key)}`} style={{ '--channel-size': `${size + 8}px` }} aria-hidden={withLabel ? 'true' : undefined} aria-label={withLabel ? undefined : name} role={withLabel ? undefined : 'img'}>
        <Icon size={size} />
      </span>
      {withLabel && <span className="channelName">{name}</span>}
    </span>
  )
}
