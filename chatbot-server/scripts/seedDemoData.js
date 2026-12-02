// Replaces the workspace's test data with a fresh, realistic demo set: contacts (every field filled), demo requests in each open /
// closed state, campaigns with ad sets and delivery records (sent / failed / opened / clicked), and conversations with messages on
// every inbox (Website, WhatsApp, Email, Instagram, Messenger), including notes, ratings, labels, urgency and assignment.
// It first runs the same clean-up as scripts/clearTestData.js (contacts, campaigns, conversations, messages, demo requests, agent and
// demo accounts; admin accounts, settings, channels, articles and quick replies are kept), then inserts the new data.
// Deleting is permanent: take a backup first. Without --confirm it only says what it would do.
// Run: `npm run seed:demo` (dry run) or `npm run seed:demo -- --confirm`. Uses MONGO_URI from .env.
import { fileURLToPath } from 'url'
import constant from '../helpers/constant.js'
import AdSet from '../models/adSet.model.js'
import Campaign from '../models/campaign.model.js'
import CampaignDelivery from '../models/campaignDelivery.model.js'
import Contact from '../models/contact.model.js'
import Conversation from '../models/conversation.model.js'
import DemoRequest from '../models/demoRequest.model.js'
import Message from '../models/message.model.js'
import User from '../models/user.model.js'
import { clearTestData } from './clearTestData.js'

const MIN = 60 * 1000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const ago = (ms) => new Date(Date.now() - ms)
const ahead = (ms) => new Date(Date.now() + ms)

// ---- Contacts: [name, email, phone, company, city, jobTitle, source, list, labels, notes, ids] ----
const CONTACTS = [
  ['Aarav Mehta', 'aarav.mehta@northwind.in', '+91 98100 11001', 'Northwind Retail', 'Mumbai', 'Head of Support', 'website', 'customers', ['vip', 'retail'], 'Renews in March. Prefers WhatsApp for quick questions.', { whatsappId: '919810011001' }],
  ['Priya Nair', 'priya.nair@bluepeak.co', '+91 98100 11002', 'BluePeak Travels', 'Kochi', 'Operations Manager', 'whatsapp', 'customers', ['travel'], 'Asked about bulk WhatsApp templates.', { whatsappId: '919810011002' }],
  ['Rohan Gupta', 'rohan@gupta-textiles.com', '+91 98100 11003', 'Gupta Textiles', 'Surat', 'Founder', 'instagram', 'prospects', ['textile', 'lead'], 'Came from the Diwali Instagram ad.', { instagramId: 'ig_rohan_gupta' }],
  ['Sneha Kulkarni', 'sneha.k@freshbasket.in', '+91 98100 11004', 'FreshBasket', 'Pune', 'Customer Experience Lead', 'website', 'new_leads', ['grocery'], 'Wants a demo with her team of 12.', {}],
  ['Vikram Singh', 'vikram.singh@urbanfit.fit', '+91 98100 11005', 'UrbanFit Gyms', 'Delhi', 'Marketing Head', 'messenger', 'prospects', ['fitness', 'campaign'], 'Interested in the winter offer campaign.', { messengerId: 'msgr_vikram_singh' }],
  ['Ananya Iyer', 'ananya.iyer@lumina.design', '+91 98100 11006', 'Lumina Design Studio', 'Bengaluru', 'Creative Director', 'email', 'customers', ['design'], 'Needs invoices in her company name.', {}],
  ['Karan Malhotra', 'karan@malhotra-motors.com', '+91 98100 11007', 'Malhotra Motors', 'Chandigarh', 'Owner', 'website', 'new_leads', ['auto', 'lead'], 'Asked for pricing for 5 agents.', {}],
  ['Neha Joshi', 'neha.joshi@healwell.health', '+91 98100 11008', 'HealWell Clinics', 'Jaipur', 'Patient Care Manager', 'whatsapp', 'customers', ['health', 'vip'], 'Uses appointment reminders every day.', { whatsappId: '919810011008' }],
  ['Imran Sheikh', 'imran.sheikh@zaikafoods.in', '+91 98100 11009', 'Zaika Foods', 'Hyderabad', 'Owner', 'instagram', 'prospects', ['food'], 'Replied to a story about online ordering.', { instagramId: 'ig_imran_zaika' }],
  ['Divya Reddy', 'divya.reddy@edunext.academy', '+91 98100 11010', 'EduNext Academy', 'Chennai', 'Admissions Head', 'website', 'prospects', ['education'], 'Evaluating us against two other tools.', {}],
  ['Tanvi Shah', 'tanvi.shah@craftkart.shop', '+91 98100 11011', 'CraftKart', 'Ahmedabad', 'Co-founder', 'email', 'customers', ['ecommerce'], 'Orders spike during festivals.', {}],
  ['Manish Verma', 'manish.verma@safehome.in', '+91 98100 11012', 'SafeHome Realty', 'Lucknow', 'Sales Manager', 'whatsapp', 'new_leads', ['realty', 'lead'], 'Wants lead alerts on WhatsApp.', { whatsappId: '919810011012' }],
]

const consentFor = (index) => {
  const state = index % 3 // 0 opted in, 1 unknown, 2 opted out on whatsapp / sms
  const at = ago((index + 3) * DAY)
  const optedIn = { status: 'opted_in', source: 'website form', at, evidence: 'Ticked the consent box on the contact form' }
  const unknown = { status: 'unknown', source: '', at: null, evidence: '' }
  const optedOut = { status: 'opted_out', source: 'customer reply', at, evidence: 'Replied STOP' }
  return { email: state === 2 ? unknown : optedIn, whatsapp: state === 0 ? optedIn : state === 1 ? unknown : optedOut, sms: state === 0 ? unknown : unknown }
}

// ---- Demo requests: [name, email, company, teamSize, message, status, reviewNote, ageDays] ----
const DEMO_REQUESTS = [
  ['Sneha Kulkarni', 'sneha.k@freshbasket.in', 'FreshBasket', '11-50', 'We get 300+ chats a day on WhatsApp and the website. Can you show how the shared inbox splits them between agents?', 'new', '', 0.2],
  ['Karan Malhotra', 'karan@malhotra-motors.com', 'Malhotra Motors', '1-10', 'Looking for one inbox for the showroom WhatsApp number and our website chat. What does it cost for 5 agents?', 'new', '', 1],
  ['Divya Reddy', 'divya.reddy@edunext.academy', 'EduNext Academy', '51-200', 'We want automatic replies for admission questions and a handover to a counsellor. Please arrange a call this week.', 'contacted', 'Called on Monday, demo booked for Thursday 4 pm.', 3],
  ['Rahul Bansal', 'rahul@bansal-electricals.in', 'Bansal Electricals', '1-10', 'Need to reply to customers from our phone. Is there a mobile friendly inbox?', 'contacted', 'Sent the pricing sheet, waiting for a reply.', 5],
  ['Meera Pillai', 'meera@sparkle-cleaners.in', 'Sparkle Cleaners', '1-10', 'Just checking the product out, no specific requirement yet.', 'rejected', 'Not a fit right now: no support volume. Told her to reach out when they have a team.', 9],
  ['Gaurav Saxena', 'gaurav@saxena-logistics.com', 'Saxena Logistics', '201-500', 'Need an enterprise plan with audit logs and SSO. Please share the security documents.', 'expired', '', 34],
]

// ---- Campaigns ----
const CAMPAIGNS = [
  {
    name: 'Diwali Festive Offer',
    objective: 'promotion',
    description: 'Festive discount for existing customers, sent in two waves: a teaser and the offer itself.',
    adSets: [
      { name: 'Wave 1: Teaser', status: 'completed', audience: { labels: ['vip'], company: '' }, subject: 'Something special is coming this Diwali', body: 'Hi {{name}},\n\nOur festive offer starts soon. Reply to this email and we will keep your slot ready.\n\nTeam Vartiq', daysAgo: 12 },
      { name: 'Wave 2: Offer', status: 'running', audience: { labels: ['retail', 'ecommerce'], company: '' }, subject: 'Your Diwali offer: 20% off the annual plan', body: 'Hi {{name}},\n\nThe offer is live until Sunday. Upgrade to the annual plan and save 20%.\n\nTeam Vartiq', daysAgo: 2 },
    ],
  },
  {
    name: 'New WhatsApp Templates',
    objective: 'announcement',
    description: 'Announces the new approved WhatsApp templates and how to use them for order updates.',
    adSets: [
      { name: 'All WhatsApp customers', status: 'scheduled', audience: { labels: ['health', 'travel'], company: '' }, subject: 'New WhatsApp templates are ready', body: 'Hi {{name}},\n\nSix new order and appointment templates are approved. Open Settings > WhatsApp templates to start using them.\n\nTeam Vartiq', scheduledIn: 2 * DAY },
    ],
  },
  {
    name: 'Win-back: Quiet Accounts',
    objective: 'follow-up',
    description: 'Follow-up for contacts who talked to us but have not replied for a month.',
    adSets: [
      { name: 'Leads gone quiet', status: 'draft', audience: { labels: ['lead'], company: '' }, subject: 'Still looking for a shared inbox?', body: 'Hi {{name}},\n\nWe spoke a while back about your customer chats. Want a 15 minute walkthrough?\n\nTeam Vartiq' },
      { name: 'Old offer reminder', status: 'cancelled', audience: { labels: [], company: 'Northwind Retail' }, subject: 'Reminder: your plan review', body: 'Hi {{name}},\n\nYour plan review is due. Reply to book a time.\n\nTeam Vartiq', daysAgo: 20 },
    ],
  },
]

// ---- Conversations: inbox, contact index, status, priority, labels, assigned, messages [[sender, text], ...] ----
const mailHtml = (title, lines) =>
  `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto"><h2 style="margin:0 0 12px">${title}</h2>${lines.map((line) => `<p style="margin:0 0 10px">${line}</p>`).join('')}</div>`

const CONVERSATIONS = [
  { inbox: 'WhatsApp', c: 0, status: 'open', priority: 'high', labels: ['billing', 'vip'], mine: true, ageMin: 8, unread: 2, messages: [['contact', 'Hi, our invoice for October shows 6 agents but we only have 5. Can you check?'], ['agent', 'Hello Aarav, thanks for flagging this. Let me look at the seat count on your account.'], ['agent', 'Internal: seat count shows 6 because a removed agent was not archived.', true], ['agent', 'Found it: a removed agent still counted. I have fixed it and will send a corrected invoice today.'], ['contact', 'Great, thank you. Please send it to accounts@northwind.in too.'], ['contact', 'Also can you confirm the new amount here?']] },
  { inbox: 'WhatsApp', c: 1, status: 'pending', priority: 'medium', labels: ['whatsapp', 'templates'], mine: false, ageMin: 95, unread: 0, messages: [['contact', 'We want to send booking confirmations in bulk. Which template type should we use?'], ['agent', 'Use the Utility category: it is approved fastest and fits booking confirmations.'], ['contact', 'Ok, we will submit the template and let you know.']] },
  { inbox: 'Instagram', c: 2, status: 'open', priority: 'low', labels: ['lead', 'ad'], mine: false, ageMin: 40, unread: 1, ad: { adId: 'ad_8841', adTitle: 'Diwali Festive Offer', source: 'ad', ref: 'diwali_2026' }, messages: [['contact', 'Saw your ad. Does this work for a textile business with 3 shops?'], ['contact', 'And can we reply from one account?']] },
  { inbox: 'Instagram', c: 8, status: 'resolved', priority: 'none', labels: ['food'], mine: true, ageMin: 3 * 24 * 60, unread: 0, rating: { score: 5, comment: 'Quick and clear answers, thanks!' }, messages: [['contact', 'How do I connect my restaurant Instagram?'], ['agent', 'Open Settings > Inboxes > Instagram and press Connect. It takes about two minutes.'], ['contact', 'Done, it works!'], ['agent', 'Wonderful. I am marking this as resolved. Message us anytime.']] },
  { inbox: 'Messenger', c: 4, status: 'open', priority: 'medium', labels: ['campaign', 'fitness'], mine: true, ageMin: 20, unread: 1, messages: [['contact', 'Can I schedule the winter offer campaign for 6 pm on Friday?'], ['agent', 'Yes, create an ad set and choose Schedule. I can set it up with you if you like.'], ['contact', 'Please do, I am free now']] },
  { inbox: 'Website', c: 3, status: 'open', priority: 'high', labels: ['demo'], mine: false, ageMin: 6, unread: 3, messages: [['contact', 'Hi, I submitted a demo request. Can someone call me today?'], ['contact', 'We have a peak sale tomorrow and need the setup ready.'], ['contact', 'My number is +91 98100 11004']] },
  { inbox: 'Website', c: 9, status: 'snoozed', priority: 'low', labels: ['education'], mine: true, ageMin: 5 * 60, unread: 0, snoozeHours: 20, messages: [['contact', 'Do you support Hindi auto replies?'], ['agent', 'Yes, replies can be written in any language. I will confirm the bot options and write back tomorrow.']] },
  { inbox: 'Website', c: 6, status: 'resolved', priority: 'none', labels: ['pricing'], mine: true, ageMin: 2 * 24 * 60, unread: 0, rating: { score: 4, comment: '' }, messages: [['contact', 'What is the price for 5 agents?'], ['agent', 'The Team plan for 5 agents is shown on the pricing page. I have also emailed you the sheet.'], ['contact', 'Got it, thanks.']] },
  {
    inbox: 'Email', c: 5, status: 'open', priority: 'medium', labels: ['invoice', 'design'], mine: true, ageMin: 180, unread: 1, subject: 'Invoice 2026-114: company name change',
    messages: [
      ['contact', 'Hello, please issue the invoice in the name of Lumina Design Studio Pvt Ltd.', false, { html: mailHtml('Invoice name change', ['Hello team,', 'Please issue invoice 2026-114 in the name of <b>Lumina Design Studio Pvt Ltd</b> with GSTIN 29ABCDE1234F1Z5.', 'Thanks,<br>Ananya Iyer']), subject: 'Invoice 2026-114: company name change', from: 'ananya.iyer@lumina.design', fromName: 'Ananya Iyer' }],
      ['agent', 'Hi Ananya, noted. We will reissue the invoice with the new name by tomorrow.', false, { subject: 'Re: Invoice 2026-114: company name change', from: 'support@vartiq.com', fromName: 'Vartiq Support', to: 'ananya.iyer@lumina.design', toName: 'Ananya Iyer' }],
      ['contact', 'Thank you. One more thing: please add our PO number 8841.', false, { html: mailHtml('Re: Invoice 2026-114', ['Thank you. One more thing: please add our PO number <b>8841</b>.', 'Ananya']), subject: 'Re: Invoice 2026-114: company name change', from: 'ananya.iyer@lumina.design', fromName: 'Ananya Iyer' }],
    ],
  },
  {
    inbox: 'Email', c: 10, status: 'pending', priority: 'urgent', labels: ['ecommerce', 'festival'], mine: false, ageMin: 55, unread: 2, subject: 'Messages not delivering since morning',
    messages: [
      ['contact', 'Our WhatsApp replies have not been going out since 9 am. Customers are waiting. Please help urgently.', false, { html: mailHtml('Messages not delivering', ['Hi,', 'Our WhatsApp replies have not been going out since <b>9 am</b>. Customers are waiting.', 'Please help urgently.<br>Tanvi, CraftKart']), subject: 'Messages not delivering since morning', from: 'tanvi.shah@craftkart.shop', fromName: 'Tanvi Shah' }],
      ['contact', 'Any update? We are losing orders.', false, { html: mailHtml('Any update?', ['Any update? We are losing orders.']), subject: 'Re: Messages not delivering since morning', from: 'tanvi.shah@craftkart.shop', fromName: 'Tanvi Shah' }],
    ],
  },
  { inbox: 'WhatsApp', c: 7, status: 'resolved', priority: 'none', labels: ['health', 'vip'], mine: true, ageMin: 6 * 24 * 60, unread: 0, rating: { score: 5, comment: 'Reminders work perfectly.' }, messages: [['contact', 'Appointment reminders were sent twice today.'], ['agent', 'Sorry about that Neha. A duplicate schedule was active; I removed it.'], ['contact', 'Fixed now, thank you!']] },
  { inbox: 'WhatsApp', c: 11, status: 'open', priority: 'medium', labels: ['realty', 'lead'], mine: false, ageMin: 12, unread: 1, messages: [['contact', 'Can new property enquiries come to my WhatsApp directly?']] },
]

/**
 * Builds the text/summary fields a conversation keeps from its messages.
 * Used in: this file (seed).
 */
const summarise = (message) => ({ sender: message.sender, text: message.text.slice(0, constant.inboxPaging.summaryLength), isPrivate: Boolean(message.isPrivate), createdAt: message.createdAt })

/**
 * Deletes the test data and inserts the demo set. Needs an open Mongoose connection. Returns the number inserted per kind.
 * Used in: this file (command line).
 */
export const seedDemoData = async () => {
  const admin = await User.findOne({ role: constant.role.admin }).sort({ createdAt: 1 })
  if (!admin) throw new Error('No admin account found: create one first so the demo data can be assigned to it.')
  await clearTestData({ confirm: true })

  // Contacts
  const contacts = await Contact.insertMany(
    CONTACTS.map(([name, email, phone, company, city, jobTitle, source, list, labels, notes, ids], index) => ({
      name, email, phone, company, city, jobTitle, source, list, labels, notes,
      contactContent: `${name} from ${company} (${city}). ${notes}`,
      consent: consentFor(index),
      unsubscribedAt: null,
      lastActivity: ago(index * 5 * HOUR),
      createdAt: ago((index + 2) * DAY),
      ...ids,
    })),
  )

  // Demo requests
  await DemoRequest.insertMany(
    DEMO_REQUESTS.map(([name, email, company, teamSize, message, status, reviewNote, ageDays]) => {
      const reviewed = ['contacted', 'rejected'].includes(status)
      return {
        name, email, company, teamSize, message, status, reviewNote,
        ...(reviewed && { reviewedBy: admin._id, reviewedAt: ago(Math.max(0.1, ageDays - 1) * DAY) }),
        ...(status === 'expired' && { expiresAt: ago(4 * DAY) }),
        createdAt: ago(ageDays * DAY),
      }
    }),
  )

  // Campaigns, ad sets, deliveries
  let adSetCount = 0
  let deliveryCount = 0
  for (const spec of CAMPAIGNS) {
    const campaign = await Campaign.create({ name: spec.name, objective: spec.objective, description: spec.description, createdBy: admin._id })
    for (const set of spec.adSets) {
      const audience = contacts.filter((contact) => contact.email && (set.audience.labels.length === 0 || set.audience.labels.some((label) => contact.labels.includes(label))) && (!set.audience.company || contact.company === set.audience.company))
      const started = set.daysAgo ? ago(set.daysAgo * DAY) : null
      const finished = ['completed', 'cancelled'].includes(set.status) && started ? new Date(started.getTime() + 20 * MIN) : null
      const sendable = ['completed', 'running'].includes(set.status)
      const failed = sendable && audience.length > 3 ? 1 : 0
      const sent = sendable ? audience.length - failed - (set.status === 'running' ? Math.floor(audience.length / 3) : 0) : 0
      const adSet = await AdSet.create({
        campaign: campaign._id, name: set.name, audience: set.audience, subject: set.subject, body: set.body, status: set.status,
        scheduledAt: set.scheduledIn ? ahead(set.scheduledIn) : started,
        startedAt: sendable ? started : null,
        completedAt: set.status === 'completed' ? finished : null,
        recipientsListedAt: sendable || set.status === 'scheduled' ? (started ?? new Date()) : null,
        stats: { total: sendable || set.status === 'scheduled' ? audience.length : 0, sent, failed },
      })
      adSetCount += 1
      if (sendable) {
        const rows = audience.map((contact, index) => {
          const isFailed = index < failed
          const isPending = !isFailed && index >= failed + sent
          const opened = !isFailed && !isPending && index % 2 === 0
          const clicked = opened && index % 4 === 0
          return {
            adSet: adSet._id, contact: contact._id, name: contact.name, email: contact.email,
            status: isFailed ? 'failed' : isPending ? 'pending' : 'sent',
            error: isFailed ? 'Mailbox full (552 5.2.2)' : '',
            sentAt: isFailed || isPending ? null : new Date(started.getTime() + index * 2 * MIN),
            openedAt: opened ? new Date(started.getTime() + (index + 30) * MIN) : null, openCount: opened ? 1 + (index % 3) : 0,
            clickedAt: clicked ? new Date(started.getTime() + (index + 45) * MIN) : null, clickCount: clicked ? 1 : 0,
          }
        })
        await CampaignDelivery.insertMany(rows)
        deliveryCount += rows.length
      }
    }
  }

  // Conversations and messages
  let messageCount = 0
  for (const spec of CONVERSATIONS) {
    const contact = contacts[spec.c]
    const start = Date.now() - spec.ageMin * MIN - (spec.messages.length - 1) * 4 * MIN
    const messages = spec.messages.map(([sender, text, isPrivate, mail], index) => {
      const createdAt = new Date(start + index * 4 * MIN)
      const base = { sender, text, createdAt, isPrivate: Boolean(isPrivate) }
      if (sender !== 'contact') Object.assign(base, { author: admin.name, authorId: admin._id, delivery: 'read' })
      if (spec.inbox === 'WhatsApp' || spec.inbox === 'Instagram' || spec.inbox === 'Messenger') base.source = spec.inbox.toLowerCase()
      if (mail) {
        base.html = mail.html
        base.htmlVersion = 2
        base.mail = {
          from: { name: mail.fromName, address: mail.from },
          to: [{ name: mail.toName ?? 'Vartiq Support', address: mail.to ?? 'support@vartiq.com' }],
          cc: [], bcc: [], subject: mail.subject, mailbox: 'INBOX',
        }
        base.source = 'email'
      }
      return base
    })
    const publicMessages = messages.filter((message) => !message.isPrivate)
    const last = messages.at(-1)
    const lastPublic = publicMessages.at(-1)
    const firstAgent = messages.find((message) => message.sender === 'agent' && !message.isPrivate)
    const resolved = spec.status === 'resolved'
    const conversation = await Conversation.create({
      contact: contact._id, inbox: spec.inbox, status: spec.status, priority: spec.priority, labels: spec.labels,
      subject: spec.subject ?? '',
      assignee: spec.mine ? admin._id : null, assigneeName: spec.mine ? admin.name : null, assignedAt: spec.mine ? new Date(start + 2 * MIN) : null,
      snoozedUntil: spec.status === 'snoozed' ? ahead(spec.snoozeHours * HOUR) : null,
      ...(spec.ad && { adReferral: spec.ad }),
      unread: spec.unread, messageCount: messages.length,
      firstMessage: summarise(messages[0]), lastMessage: summarise(last), lastPublicMessage: summarise(lastPublic),
      lastMessageAt: last.createdAt,
      firstReplyAt: firstAgent?.createdAt ?? null,
      resolvedAt: resolved ? last.createdAt : null,
      rating: spec.rating ? { ...spec.rating, ratedAt: last.createdAt } : null,
      createdAt: messages[0].createdAt,
    })
    await Message.insertMany(messages.map((message) => ({ ...message, conversation: conversation._id })))
    messageCount += messages.length
  }

  return { contacts: contacts.length, demoRequests: DEMO_REQUESTS.length, campaigns: CAMPAIGNS.length, adSets: adSetCount, deliveries: deliveryCount, conversations: CONVERSATIONS.length, messages: messageCount }
}

// Command line: connect, then show what would happen (or do it with --confirm).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { connectDB, disconnectDB } = await import('../config/db.js')
  const mongoose = (await import('mongoose')).default
  const confirm = process.argv.includes('--confirm')
  await connectDB()
  try {
    console.log(`Database: ${mongoose.connection.name}`)
    if (!confirm) {
      const report = await clearTestData({ confirm: false })
      report.forEach(({ label, count }) => console.log(`Would delete ${String(count).padStart(6)}  ${label}`))
      console.log(`\nThen insert: ${CONTACTS.length} contacts, ${DEMO_REQUESTS.length} demo requests, ${CAMPAIGNS.length} campaigns, ${CONVERSATIONS.length} conversations.`)
      console.log('Nothing was changed. Run again with --confirm to apply.')
    } else {
      const result = await seedDemoData()
      Object.entries(result).forEach(([key, value]) => console.log(`Inserted ${String(value).padStart(4)}  ${key}`))
    }
  } finally {
    await disconnectDB()
  }
}
