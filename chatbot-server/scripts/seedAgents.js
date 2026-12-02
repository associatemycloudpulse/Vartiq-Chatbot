// Seed: creates 5 demo support agents who can sign in at the agent login, so an admin has a team to assign conversations to.
// Each agent's password is their first name followed by SEED_AGENT_PASSWORD_SUFFIX from .env (kept out of the repo). Safe to run again: an agent that exists is only given the password and
// set active; an account with the same email that is not an agent is left alone. Nothing else is deleted.
// Run with `npm run seed:agents` (uses MONGO_URI from .env).
import { fileURLToPath } from 'url'
import constant from '../helpers/constant.js'
import User from '../models/user.model.js'

const AGENTS = [
  { name: 'Riya Sharma', email: 'riya.sharma@vartiq.com' },
  { name: 'Arjun Verma', email: 'arjun.verma@vartiq.com' },
  { name: 'Meera Nair', email: 'meera.nair@vartiq.com' },
  { name: 'Kabir Khan', email: 'kabir.khan@vartiq.com' },
  { name: 'Ishita Rao', email: 'ishita.rao@vartiq.com' },
]

/**
 * Creates the 5 agents, or resets the password of the ones that already exist. Needs an open Mongoose connection.
 * Returns one { email, action } per agent: 'created', 'updated' or 'skipped' (the email belongs to a non-agent account).
 * Used in: this file (command line).
 */
export const seedAgents = async ({ suffix } = {}) => {
  if (!suffix) throw new Error('Set SEED_AGENT_PASSWORD_SUFFIX in .env first (each password is the first name plus this suffix).')
  const results = []
  for (const { name, email } of AGENTS) {
    const password = `${name.split(' ')[0]}${suffix}`
    const existing = await User.findOne({ email }).select('+password')
    if (!existing) {
      await User.create({ name, email, password, role: constant.role.agent, status: constant.userStatus.active, emailVerified: true })
      results.push({ email, action: 'created' })
    } else if (existing.role !== constant.role.agent) {
      results.push({ email, action: 'skipped' })
    } else {
      existing.password = password // hashed by the model's pre-save hook
      existing.status = constant.userStatus.active
      await existing.save()
      results.push({ email, action: 'updated' })
    }
  }
  return results
}

// Command line: connect, seed, report.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { connectDB, disconnectDB } = await import('../config/db.js')
  await connectDB()
  try {
    for (const { email, action } of await seedAgents({ suffix: process.env.SEED_AGENT_PASSWORD_SUFFIX })) console.log(`Agent ${action}: ${email}`)
  } finally {
    await disconnectDB()
  }
}
