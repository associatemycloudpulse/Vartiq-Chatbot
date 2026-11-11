// One-time migration: gives every older account the identity fields added to the User model: a userId (its email address), and the phone split into
// calling code, mobile number and E.164 number (only when the saved phone is a real international number; anything else is left
// alone), and a number already used by another account is left out and reported, since each number may belong to one account. Safe to run again: it only touches accounts whose userId is not their email or whose phone parts are out of date.
// Run with `npm run migrate:identity` (uses MONGO_URI from .env). Imported by tests/userIdentity.test.js.
import { fileURLToPath } from 'url'
import User, { phoneParts } from '../models/user.model.js'

/**
 * Fills the new fields of every account that needs them. Needs an open Mongoose connection.
 * Returns { userIds, phones, duplicates }: how many accounts had their userId set to their email, how many had their phone parts
 * rewritten, and the accounts [{ email, phone }] whose number another account already uses (their phone parts stay empty).
 * Used in: this file (command line) and tests/userIdentity.test.js.
 */
export const migrateUserIdentity = async () => {
  const counts = { userIds: 0, phones: 0, duplicates: [] }
  // Numbers already given to an account, so the unique phone index is never broken by this script.
  const taken = new Set()
  const existing = await User.collection.find({ phoneE164: { $gt: '' } }, { projection: { phoneE164: 1 } }).toArray()
  existing.forEach((user) => taken.add(user.phoneE164))
  // The raw collection, so no validation or hook runs on old documents (a bad legacy field must not stop the rest).
  const cursor = User.collection.find({}, { projection: { email: 1, userId: 1, phone: 1, phoneE164: 1, countryCallingCode: 1, mobileNumber: 1 } })
  const operations = []
  for await (const user of cursor) {
    const set = {}
    if (user.email && user.userId !== user.email) {
      set.userId = user.email
      counts.userIds += 1
    }
    let parts = phoneParts(user.phone)
    if (parts.phoneE164 && parts.phoneE164 !== user.phoneE164 && taken.has(parts.phoneE164)) {
      counts.duplicates.push({ email: user.email, phone: user.phone })
      parts = { countryCallingCode: '', mobileNumber: '', phoneE164: '' }
    }
    if (parts.phoneE164) taken.add(parts.phoneE164)
    if (parts.phoneE164 !== (user.phoneE164 ?? '') || parts.countryCallingCode !== (user.countryCallingCode ?? '') || parts.mobileNumber !== (user.mobileNumber ?? '')) {
      Object.assign(set, parts)
      counts.phones += 1
    }
    if (Object.keys(set).length) operations.push({ updateOne: { filter: { _id: user._id }, update: { $set: set } } })
  }
  if (operations.length) await User.collection.bulkWrite(operations, { ordered: false })
  return counts
}

// Command line: connect, migrate, report.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { connectDB, disconnectDB } = await import('../config/db.js')
  await connectDB()
  try {
    const { userIds, phones, duplicates } = await migrateUserIdentity()
    console.log(`Set the userId of ${userIds} account(s) and updated the phone parts of ${phones}.`)
    if (duplicates.length) console.warn(`${duplicates.length} account(s) share a phone number with another account and were skipped (fix these, then run again):`, duplicates)
  } finally {
    await disconnectDB()
  }
}
