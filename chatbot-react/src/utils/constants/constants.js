// App-wide constants: names, localStorage keys and the shape of the marketing content (its texts are in locales/*.json).
// Imported by: store, services, helpers and most marketing pages/components (see "Used in" on each constant).

// localStorage key for the persisted Redux state. Used in: store/store.js.
export const STORE_KEY = 'chatbot-ai-store'
// localStorage key for the website visitor's live chat token (lets them reopen their chat after a refresh).
// Used in: store/thunks/homeThunk.js (save/remove), services/axiosInstance.js (X-Visitor-Token header), components/chatWidget/ChatWidget.jsx.
export const VISITOR_TOKEN = 'chatbot-ai-visitor-token'
// Conversation urgency levels, lowest first (must match backend constant.conversationPriority), with the label
// (translation key) and badge class shown in the inbox. Used in: pages/admin/inbox (ConversationList, ConversationThread),
// pages/admin/reports/Reports.jsx.
export const PRIORITIES = [
  { id: 'none', label: 'priority.none', badge: '' },
  { id: 'low', label: 'priority.low', badge: 'badgeGreen' },
  { id: 'medium', label: 'priority.medium', badge: 'badgeBlue' },
  { id: 'high', label: 'priority.high', badge: 'badgeAmber' },
  { id: 'urgent', label: 'priority.urgent', badge: 'badgeRed' },
]
// Urgency → sort rank (higher = more urgent). Used in: store/slices/conversationSlice.js (urgency sort).
export const PRIORITY_RANK = Object.fromEntries(PRIORITIES.map((priority, index) => [priority.id, index]))
// Placeholders a quick reply may contain, replaced when it is inserted (pages/admin/inbox/ConversationThread.jsx).
// Used in: pages/admin/inbox/ConversationThread.jsx, pages/admin/settings/QuickRepliesTab.jsx (help text).
export const QUICK_REPLY_PLACEHOLDERS = ['{{contact_name}}', '{{contact_first_name}}', '{{agent_name}}']
// Address shown on the Contact us page ("Prefer email?"). Set VITE_CONTACT_EMAIL to your real inbox.
// Used in: pages/contactUs/ContactUs.jsx.
export const CONTACT_EMAIL = import.meta.env.VITE_CONTACT_EMAIL || "sales@vartiq.com"
// localStorage key for the chosen theme. Used in: helpers/theme.js (also hard-coded in index.html's inline script).
export const THEME_KEY = 'chatbot-ai-theme'
// localStorage keys for the colour palette: the choice, and the computed colours of both modes (read by index.html before the first paint).
// Used in: helpers/themePalette.js (also hard-coded in index.html's inline script).
export const PALETTE_KEY = 'chatbot-ai-palette'
export const PALETTE_VARS_KEY = 'chatbot-ai-palette-vars'
// localStorage key for the inbox panel widths and the collapsed contact panel. Used in: pages/admin/inbox/useInboxLayout.js.
export const INBOX_LAYOUT_KEY = 'chatbot-ai-inbox-layout'

// Top navigation links; `label` is a translation key (locales/en.json). Used in: components/header/Header.jsx.
export const NAV_LINKS = [
  { label: 'nav.product', to: '/features' },
  { label: 'nav.solutions', to: '/solutions' },
  { label: 'nav.pricing', to: '/pricing' },
  { label: 'nav.helpCenter', to: '/help-center' },
]

// The constants below keep the shape of the marketing content (ids, icons, links, prices, which line is the agent's);
// every text that goes with them is in locales/en.json and locales/hi.json under the key named in each comment.

// Headline facts (value + `solutions.stats.<id>`). Used in: pages/solutions/Solutions.jsx.
export const HERO_STATS = [
  { id: 'channels', value: '2' },
  { id: 'inbox', value: '1' },
  { id: 'states', value: '3' },
  { id: 'export', value: 'CSV' },
]

// Steps of the team inbox section, each with its own sample visual (`home.inbox.steps.<id>`).
// Used in: pages/home/agentSection/AgentSection.jsx.
export const INBOX_STEPS = ['inbox', 'reply', 'notes', 'resolve']

// Cards under the team inbox section (`home.inbox.cards.<id>`). Used in: pages/home/agentSection/AgentSection.jsx.
export const INBOX_CARDS = ['presence', 'insights', 'campaigns']

// Supported channels (`home.omni.channels.<id>`). `soon` ones are on the roadmap and not connected yet.
// Used in: pages/home/omnichannel/Omnichannel.jsx.
export const CHANNELS = [
  { id: 'widget' },
  { id: 'messenger' },
  { id: 'social', soon: true },
  { id: 'email', soon: true },
]

// Workflow feature cards (`home.omni.cards.<id>`); `soon` marks the ones that are not built yet.
// Used in: pages/home/omnichannel/Omnichannel.jsx.
export const WORKFLOW_CARDS = [{ id: 'quick' }, { id: 'auto' }, { id: 'macros', soon: true }]

// Help center feature steps (`home.hc.steps.<id>`). Used in: pages/home/helpCenterSection/HelpCenterSection.jsx.
export const HELP_CENTER_STEPS = ['categories', 'write', 'search', 'feedback']

// Industry use cases (`industries.<id>`: label, title, text, points and the chat lines) with who writes each line of the
// sample chat (written by a teammate, not automated). Used in: components/industries/IndustryShowcase.jsx,
// pages/solutions/Solutions.jsx.
export const INDUSTRIES = [
  { id: 'ecommerce', contact: 'Priya', channel: 'messenger', chat: ['contact', 'agent', 'contact'] },
  { id: 'local', contact: 'Arjun', channel: 'website', chat: ['contact', 'agent', 'contact'] },
  { id: 'logistics', contact: 'Kavya', channel: 'website', chat: ['contact', 'agent', 'contact'] },
  { id: 'fintech', contact: 'Rahul', channel: 'website', chat: ['contact', 'agent', 'contact'] },
]

// Pricing plans (monthly/yearly price; name, description, CTA and features are `pricing.plans.<id>`).
// Used in: pages/pricing/Pricing.jsx.
// PLACEHOLDER: the prices, limits and the free trial are example business rules, not enforced anywhere yet (there is no
// billing). Decide them before launch. The features listed are the ones the product has today.
export const PLANS = [
  { id: 'starter', price: { monthly: 0, yearly: 0 } },
  { id: 'growth', price: { monthly: 19, yearly: 15 }, highlighted: true },
  { id: 'business', price: { monthly: 39, yearly: 31 } },
  { id: 'enterprise', price: null },
]

// Plan comparison table rows (`pricing.compare.<id>`), one value per plan: true / false, a number, or a word that is
// `pricing.values.<word>`. Used in: pages/pricing/Pricing.jsx.
export const PLAN_COMPARISON = [
  { id: 'agents', values: ['2', 'unlimited', 'unlimited', 'unlimited'] },
  { id: 'liveChat', values: [true, true, true, true] },
  { id: 'inbox', values: [true, true, true, true] },
  { id: 'messenger', values: [false, true, true, true] },
  { id: 'autoResolve', values: [false, true, true, true] },
  { id: 'insights', values: [false, true, true, true] },
  { id: 'campaigns', values: [false, true, true, true] },
  { id: 'helpCenter', values: ['basic', 'full', 'full', 'full'] },
]

// Pricing page FAQ questions and answers are `pricing.faqs` ([{ question, answer }]). Used in: pages/pricing/Pricing.jsx.

// The product's features, one entry each (lucide icon name; title and text are `features.grid.<id>` in locales/en.json and
// hi.json). TO ADD A FEATURE: add an entry here and its title and text in both locale files. The Features page shows it as a
// card, and the footer's Product column links to it, automatically. `anchor` (optional) names a larger section of the Features
// page that shows the feature in full; without it the link goes to the feature's own card (`#feature-<id>`).
// Used in: pages/features/Features.jsx, and below (FOOTER_LINKS).
export const FEATURE_GRID = [
  { id: 'inbox', icon: 'Inbox', anchor: 'teamInbox' },
  { id: 'quickReplies', icon: 'Zap' },
  { id: 'autoResolve', icon: 'Clock' },
  { id: 'helpCenter', icon: 'BookOpen', anchor: 'helpCenter' },
  { id: 'insights', icon: 'ChartColumn' },
  { id: 'contacts', icon: 'Users' },
  { id: 'campaigns', icon: 'Megaphone' },
  { id: 'roles', icon: 'ShieldCheck' },
  { id: 'notifications', icon: 'BellRing' },
]

/**
 * Footer links of a list of features (shaped like FEATURE_GRID): one per feature, to its anchor or its own card.
 * Used in: this file (FOOTER_LINKS) and utils/constants/constants.test.js.
 */
export const featureLinks = (features) =>
  features.map(({ id, anchor }) => ({ label: `features.grid.${id}.title`, to: `/features#${anchor ?? `feature-${id}`}` }))

// Footer link columns (Product, Resources, Legal); `title` and `label` are translation keys (locales/en.json). Only things
// this product really has are linked: no Pricing (there is no billing or plan system) and no industry pages (the product has
// no industry-specific features). The Product column is built from FEATURE_GRID, so a new feature appears in it by itself.
// Used in: components/footer/Footer.jsx.
export const FOOTER_LINKS = [
  {
    title: 'footer.product',
    links: [
      { label: 'footer.features', to: '/features' },
      // The omnichannel section is a part of the Features page, not a grid item.
      { label: 'footer.omnichannel', to: '/features#omnichannel' },
      ...featureLinks(FEATURE_GRID),
    ],
  },
  {
    title: 'footer.resources',
    links: [
      { label: 'nav.helpCenter', to: '/help-center' },
      { label: 'nav.requestDemo', to: '/contact-us' },
    ],
  },
  {
    title: 'footer.legal',
    links: [
      { label: 'footer.privacyPolicy', to: '/privacy-policy' },
      { label: 'footer.terms', to: '/terms-of-service' },
    ],
  },
]

// Team use cases (support, sales, success) are `solutions.useCases` ([{ title, text }]). Used in: pages/solutions/Solutions.jsx.

// Team size options for the demo form select. Used in: pages/contactUs/ContactUs.jsx.
export const TEAM_SIZES = ['1–5', '6–20', '21–50', '51–200', '200+']

// Revision date of each legal page (the texts are `legal.<page>`). Used in: pages/legal/Legal.jsx.
export const LEGAL_UPDATED = { 'privacy-policy': '2026-10-27', 'terms-of-service': '2026-10-01' }
