// Seed: creates the admin account for dashboard sign-in, or sets its password when it already exists.
// Reads SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD and (optional) SEED_ADMIN_NAME from .env. Safe to run again.
// Run with `npm run seed:admin` (uses MONGO_URI from .env). Never touches an account that is not an admin.
import { fileURLToPath } from 'url'
import constant from '../helpers/constant.js'
import User from '../models/user.model.js'

/**
 * Creates the admin, or makes the existing admin active with the given password. Needs an open Mongoose connection.
 * Returns { action: 'created' | 'updated', email }.
 * Used in: this file (command line).
 */
export const seedAdmin = async ({ email, password, name = 'Admin' }) => {
  if (!email || !password) throw new Error('Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD in .env first.')
  const cleanEmail = String(email).trim().toLowerCase()
  const existing = await User.findOne({ email: cleanEmail }).select('+password')
  if (!existing) {
    await User.create({ name, email: cleanEmail, password, role: constant.role.admin, status: constant.userStatus.active, emailVerified: true })
    return { action: 'created', email: cleanEmail }
  }
  if (existing.role !== constant.role.admin) throw new Error(`${cleanEmail} exists but is not an admin; not changed.`)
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
    const result = await seedAdmin({
      email: process.env.SEED_ADMIN_EMAIL,
      password: process.env.SEED_ADMIN_PASSWORD,
      name: process.env.SEED_ADMIN_NAME || 'Admin',
    })
    console.log(`Admin ${result.action}: ${result.email}`)
  } finally {
    await disconnectDB()
  }
}
