// One-time migration: rewrites the older capitalised roles (Administrator, Agent, User) to admin, agent and user.
// Before this script the server did it for each user on login and on every request; now it only reads the stored role,
// so run this once after deploying (and before anyone with an old role signs in). Safe to run again: it only touches
// accounts that still have an old value. Run with `npm run migrate:roles` (uses MONGO_URI from .env).
// Imported by tests/roleMigration.test.js.
import { fileURLToPath } from 'url'
import constant from '../helpers/constant.js'
import User from '../models/user.model.js'

/**
 * Rewrites every account with an old role. Needs an open Mongoose connection.
 * Returns how many accounts changed per old value, e.g. { Administrator: 1, Agent: 4 }.
 * Used in: this file (command line) and tests/roleMigration.test.js.
 */
export const migrateRoles = async () => {
  const changed = {}
  for (const [legacy, role] of Object.entries(constant.legacyRole)) {
    // The raw collection, because the model's role enum would refuse to load or save the old value.
    const result = await User.collection.updateMany({ role: legacy }, { $set: { role } })
    if (result.modifiedCount) changed[legacy] = result.modifiedCount
  }
  return changed
}

// Command line: connect, migrate, report.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { connectDB, disconnectDB } = await import('../config/db.js')
  await connectDB()
  try {
    const changed = await migrateRoles()
    const total = Object.values(changed).reduce((sum, count) => sum + count, 0)
    console.log(total ? `Rewrote the role of ${total} account(s): ${JSON.stringify(changed)}.` : 'No account has an old role.')
  } finally {
    await disconnectDB()
  }
}
