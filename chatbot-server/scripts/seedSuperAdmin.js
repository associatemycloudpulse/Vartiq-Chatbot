// Seed: creates the superadmin (platform owner) account, or sets its password when it already exists.
// Reads SEED_SUPERADMIN_EMAIL, SEED_SUPERADMIN_PASSWORD and (optional) SEED_SUPERADMIN_NAME from .env. Safe to run again.
// Run with `npm run seed:superadmin` (uses MONGO_URI from .env). Never touches an account that is not a superadmin.
import { fileURLToPath } from 'url'
import constant from '../helpers/constant.js'
import User from '../models/user.model.js'

/**
 * Creates the superadmin, or makes the existing superadmin active with the given password. Needs an open Mongoose connection.
 * Returns { action: 'created' | 'updated', email }.
 * Used in: this file (command line).
 */
export const seedSuperAdmin = async ({ email, password, name = 'Super Admin' }) => {
  if (!email || !password) throw new Error('Set SEED_SUPERADMIN_EMAIL and SEED_SUPERADMIN_PASSWORD in .env first.')
  const cleanEmail = String(email).trim().toLowerCase()
  const existing = await User.findOne({ email: cleanEmail }).select('+password')
  if (!existing) {
    await User.create({ name, email: cleanEmail, password, role: constant.role.superAdmin, status: constant.userStatus.active, emailVerified: true, mfaEnabled: true })
    return { action: 'created', email: cleanEmail }
  }
  if (existing.role !== constant.role.superAdmin) throw new Error(`${cleanEmail} exists but is not a superadmin; not changed.`)
  existing.password = password // hashed by the model's pre-save hook
  existing.status = constant.userStatus.active
  await existing.save()
  return { action: 'updated', email: cleanEmail }
}

// Command line: connect, seed, report.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { connectDB, disconnectDB } = await import('../config/db.js')
  await connectDB()
  try {
    const result = await seedSuperAdmin({
      email: process.env.SEED_SUPERADMIN_EMAIL,
      password: process.env.SEED_SUPERADMIN_PASSWORD,
      name: process.env.SEED_SUPERADMIN_NAME || 'Super Admin',
    })
    console.log(`Superadmin ${result.action}: ${result.email}`)
  } finally {
    await disconnectDB()
  }
}
