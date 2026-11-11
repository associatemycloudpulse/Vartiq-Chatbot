// Sample content for the static product previews on the marketing site (not app data; the dashboard uses the API).
// Imported by: components/productPreview/ProductPreview.jsx, pages/home/agentSection/AgentSection.jsx, pages/home/helpCenterSection/HelpCenterSection.jsx.

/**
 * Timestamp for "N minutes ago", so the previews always look recent.
 * Used in: this file (createdAt / lastActivity / updatedAt of the sample records).
 */
const minutesAgo = (minutes) => Date.now() - minutes * 60 * 1000

// Sample customer contacts. Used in: components/productPreview/ProductPreview.jsx (contacts tab, inbox preview).
export const CONTACTS = [
  {
    id: 'c1',
    name: 'Ananya',
    email: 'ananya@northwind.in',
    phone: '+91 98450 12345',
    company: 'Northwind Traders',
    city: 'Bengaluru, IN',
    labels: ['vip'],
    notes: 'Prefers chat for urgent issues. Account manager: Meera.',
    lastActivity: minutesAgo(8),
  },
  {
    id: 'c2',
    name: 'Priya',
    email: 'priya@acmestore.in',
    phone: '+91 98200 23456',
    company: 'Acme Store',
    city: 'Mumbai, IN',
    labels: ['order'],
    notes: '',
    lastActivity: minutesAgo(22),
  },
  {
    id: 'c3',
    name: 'Rahul',
    email: 'rahul@kitepay.in',
    phone: '+91 98220 34567',
    company: 'Kite Pay',
    city: 'Pune, IN',
    labels: ['billing'],
    notes: 'Finance contact — always CC accounts@kitepay.in on billing threads.',
    lastActivity: minutesAgo(64),
  },
  {
    id: 'c4',
    name: 'Sneha',
    email: 'sneha@baywork.io',
    phone: '+91 98490 45678',
    company: 'Bay Works',
    city: 'Hyderabad, IN',
    labels: ['feature-request'],
    notes: '',
    lastActivity: minutesAgo(180),
  },
  {
    id: 'c5',
    name: 'Arjun',
    email: 'arjun@fernhill.in',
    phone: '+91 98110 56789',
    company: 'Fernhill Studio',
    city: 'New Delhi, IN',
    labels: [],
    notes: '',
    lastActivity: minutesAgo(320),
  },
  {
    id: 'c6',
    name: 'Kavya',
    email: 'kavya@parcelvane.com',
    phone: '+91 98400 67890',
    company: 'Parcelvane',
    city: 'Chennai, IN',
    labels: ['delivery'],
    notes: '',
    lastActivity: minutesAgo(1440),
  },
  {
    id: 'c7',
    name: 'Vikram',
    email: 'vikram@orbittravel.in',
    phone: '+91 98290 78901',
    company: 'Orbit Travel',
    city: 'Jaipur, IN',
    labels: ['vip'],
    notes: 'Enterprise plan. Escalate billing issues to Rohan.',
    lastActivity: minutesAgo(2880),
  },
  {
    id: 'c8',
    name: 'Meera',
    email: 'meera@lumenhealth.in',
    phone: '+91 98470 89012',
    company: 'Lumen Health',
    city: 'Kochi, IN',
    labels: [],
    notes: '',
    lastActivity: minutesAgo(4320),
  },
]

// Sample inbox conversations with their messages. Used in: components/productPreview/ProductPreview.jsx (inbox preview).
export const CONVERSATIONS = [
  {
    id: 'cv1',
    contactId: 'c1',
    inbox: 'Website',
    status: 'open',
    assignee: 'me',
    labels: ['bug'],
    unread: 1,
    messages: [
      { id: 'm1', sender: 'contact', text: 'Hi, I changed my password yesterday and now I cannot sign in on the web. The mobile app still works.', createdAt: minutesAgo(26) },
      { id: 'm2', sender: 'agent', text: 'Thanks Ananya. This usually happens when the browser keeps an old session. Could you sign out, clear the site data and try again?', createdAt: minutesAgo(24) },
      { id: 'm3', sender: 'contact', text: 'Tried that, still stuck on the loading screen.', createdAt: minutesAgo(8) },
    ],
  },
  {
    id: 'cv2',
    contactId: 'c2',
    inbox: 'Messenger',
    status: 'open',
    assignee: null,
    labels: ['order'],
    unread: 2,
    messages: [
      { id: 'm1', sender: 'contact', text: 'Where is my order #WH-8842? It says shipped.', createdAt: minutesAgo(30) },
      { id: 'm2', sender: 'contact', text: 'I need it before Friday.', createdAt: minutesAgo(22) },
    ],
  },
  {
    id: 'cv3',
    contactId: 'c3',
    inbox: 'Website',
    status: 'open',
    assignee: 'Rohan',
    labels: ['billing'],
    unread: 0,
    messages: [
      { id: 'm1', sender: 'contact', text: 'Hello, we were charged twice in September. Can you check?', createdAt: minutesAgo(90) },
      { id: 'm2', sender: 'agent', author: 'Rohan', text: 'Hi Rahul, I can see the duplicate charge. I have started the refund — it should land in 3–5 business days.', createdAt: minutesAgo(70) },
      { id: 'm3', sender: 'contact', text: 'Thanks, that was quick.', createdAt: minutesAgo(64) },
    ],
  },
  {
    id: 'cv4',
    contactId: 'c4',
    inbox: 'Messenger',
    status: 'pending',
    assignee: 'me',
    labels: ['feature-request'],
    unread: 0,
    messages: [
      { id: 'm1', sender: 'contact', text: 'Any plans for a dark mode in the dashboard?', createdAt: minutesAgo(200) },
      { id: 'm2', sender: 'agent', author: 'You', text: 'It is on our roadmap for next quarter. I have added your vote!', createdAt: minutesAgo(180) },
    ],
  },
  {
    id: 'cv5',
    contactId: 'c5',
    inbox: 'Messenger',
    status: 'open',
    assignee: null,
    labels: [],
    unread: 1,
    messages: [
      { id: 'm1', sender: 'contact', text: 'Do you integrate with Shopify?', createdAt: minutesAgo(320) },
    ],
  },
  {
    id: 'cv6',
    contactId: 'c6',
    inbox: 'Website',
    status: 'resolved',
    assignee: 'Rohan',
    labels: ['delivery'],
    unread: 0,
    messages: [
      { id: 'm1', sender: 'contact', text: 'I missed my delivery. Can it come tomorrow?', createdAt: minutesAgo(1500) },
      { id: 'm2', sender: 'agent', text: 'Done — parcel PV-2291 is rescheduled for tomorrow between 9 AM and 1 PM.', createdAt: minutesAgo(1440) },
    ],
  },
  {
    id: 'cv7',
    contactId: 'c7',
    inbox: 'Website',
    status: 'resolved',
    assignee: 'me',
    labels: ['vip'],
    unread: 0,
    messages: [
      { id: 'm1', sender: 'contact', text: 'Can we move our renewal to annual billing?', createdAt: minutesAgo(2900) },
      { id: 'm2', sender: 'agent', author: 'You', text: 'Yes — I have switched you to annual billing with the 20% discount applied.', createdAt: minutesAgo(2880) },
    ],
  },
]

// Sample help center categories. Used in: components/productPreview/ProductPreview.jsx,
// pages/home/helpCenterSection/HelpCenterSection.jsx.
export const ARTICLE_CATEGORIES = [
  { id: 'getting-started', name: 'Getting started', description: 'Set up your workspace and first inbox.' },
  { id: 'channels', name: 'Channels', description: 'Connect your website chat and Messenger.' },
  { id: 'billing', name: 'Billing & account', description: 'Plans, invoices and account security.' },
]
