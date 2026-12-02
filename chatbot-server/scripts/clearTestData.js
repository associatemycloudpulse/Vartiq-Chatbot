// One-off clean-up: removes test / demo data so the workspace starts empty. Deleted: contacts, campaigns (with their ad sets and
// delivery / open / click records), conversations and messages (including the ones read from the support mailbox), demo requests,
// and every agent and demo account. Kept: admin accounts, workspace settings, channel connections (so the mailbox stays connected),
// help center articles, quick replies, WhatsApp templates and the audit log.
// Safe by default: without --confirm it only prints what WOULD be deleted. Deleting is permanent, so take a backup first
// (Atlas -> Backup, or mongodump). Run with `npm run clear:test-data` (dry run) or `npm run clear:test-data -- --confirm`.
// Uses MONGO_URI from .env.
import { fileURLToPath } from 'url'
import constant from '../helpers/constant.js'
import AdSet from '../models/adSet.model.js'
import Campaign from '../models/campaign.model.js'
import CampaignDelivery from '../models/campaignDelivery.model.js'
import Contact from '../models/contact.model.js'
import Conversation from '../models/conversation.model.js'
import DemoRequest from '../models/demoRequest.model.js'
import IdempotencyKey from '../models/idempotencyKey.model.js'
import Message from '../models/message.model.js'
import User from '../models/user.model.js'

// Accounts that are removed: agents and approved-demo visitors. Admin accounts are never touched.
const REMOVED_ROLES = [constant.role.agent, constant.role.demo]

/**
 * What is cleared: [label, model, filter]. Used in: this file (clearTestData).
 */
const targets = () => [
  ['contacts', Contact, {}],
  ['campaigns', Campaign, {}],
  ['ad sets', AdSet, {}],
  ['campaign deliveries (opens / clicks)', CampaignDelivery, {}],
  ['conversations', Conversation, {}],
  ['messages', Message, {}],
  ['demo requests', DemoRequest, {}],
  ['agent and demo accounts', User, { role: { $in: REMOVED_ROLES } }],
  ['saved request keys', IdempotencyKey, {}],
]

/**
 * Counts what would go, and deletes it when `confirm` is true. Needs an open Mongoose connection.
 * Returns [{ label, count }] (the number found, which is the number removed when confirm is true).
 * Used in: this file (command line).
 */
export const clearTestData = async ({ confirm = false } = {}) => {
  const report = []
  for (const [label, Model, filter] of targets()) {
    const count = await Model.countDocuments(filter)
    if (confirm && count) await Model.deleteMany(filter)
    report.push({ label, count })
  }
  return report
}

// Command line: connect, show the database, count (and delete with --confirm).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { connectDB, disconnectDB } = await import('../config/db.js')
  const mongoose = (await import('mongoose')).default
  const confirm = process.argv.includes('--confirm')
  await connectDB()
  try {
    console.log(`Database: ${mongoose.connection.name}`)
    const report = await clearTestData({ confirm })
    report.forEach(({ label, count }) => console.log(`${confirm ? 'Deleted' : 'Would delete'} ${String(count).padStart(6)}  ${label}`))
    if (!confirm) console.log('\nNothing was deleted. Check the database name and the counts above, then run again with --confirm.')
  } finally {
    await disconnectDB()
  }
}
