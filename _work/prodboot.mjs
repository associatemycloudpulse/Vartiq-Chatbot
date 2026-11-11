// Boots the real app.js in NODE_ENV=production against a throw-away MongoDB (data folder on D:), then checks health and an agent sign-in/refresh/logout.
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const root = 'D:/MyCloudPlus/Projects/chatbot-ai/chatbot-server'
const require = createRequire(root + '/package.json')
const { MongoMemoryReplSet } = require('mongodb-memory-server')
process.env.MONGOMS_DOWNLOAD_DIR = path.join(root, 'node_modules', '.cache', 'mongodb-memory-server')
const dbPath = fs.mkdtempSync(path.join(root, 'node_modules', '.cache', 'mongod-prod-'))
const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 }, instanceOpts: [{ launchTimeout: 60000, dbPath }] })
const port = 5055
const env = {
  ...process.env,
  NODE_ENV: 'production',
  PORT: String(port),
  MONGO_URI: mongo.getUri('prodcheck'),
  JWT_SECRET: crypto.randomBytes(32).toString('hex'),
  CLIENT_URL: 'http://localhost:5173',
  COOKIE_SAMESITE: 'lax',
}
const child = spawn('node', ['app.js'], { cwd: root, env })
let log = ''
child.stdout.on('data', (d) => (log += d))
child.stderr.on('data', (d) => (log += d))
const base = `http://localhost:${port}`
let up = false
for (let i = 0; i < 60 && !up; i += 1) {
  await new Promise((r) => setTimeout(r, 1000))
  try {
    up = (await fetch(`${base}/health`)).ok
  } catch {}
}
const out = { listening: up }
try {
  if (up) {
    out.ready = (await fetch(`${base}/health/ready`)).status
    // Seed an admin + an agent straight into the database, then use the real HTTP API.
    const mongoose = require('mongoose')
    const bcrypt = require('bcryptjs')
    await mongoose.connect(mongo.getUri('prodcheck'))
    const users = mongoose.connection.collection('users')
    const hash = await bcrypt.hash('Test@12345', 10)
    const now = new Date()
    await users.insertMany([
      { name: 'Admin', email: 'admin@prod.io', password: hash, role: 'admin', status: 'active', createdAt: now, updatedAt: now },
      { name: 'Agent', email: 'agent@prod.io', password: hash, role: 'agent', status: 'active', createdAt: now, updatedAt: now },
    ])
    const post = (p, body, headers = {}) => fetch(`${base}${p}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
    const login = await post('/v1/auth/agent/login', { email: 'agent@prod.io', password: 'Test@12345' })
    out.agentLogin = login.status
    const cookies = login.headers.getSetCookie()
    out.cookieFlags = cookies.map((c) => `${c.split('=')[0]}: ${/HttpOnly/i.test(c) ? 'HttpOnly ' : ''}${/Secure/i.test(c) ? 'Secure ' : ''}${(c.match(/SameSite=\w+/i) ?? [''])[0]}`)
    const val = (name) => decodeURIComponent((cookies.find((c) => c.startsWith(`${name}=`)) ?? '').split(';')[0].split('=').slice(1).join('='))
    const access = val('chatbot_session')
    const refresh = val('chatbot_refresh')
    const me = await fetch(`${base}/v1/auth/me`, { headers: { authorization: `Bearer ${access}` } })
    out.me = me.status
    const renew = await post('/v1/auth/refresh', { refreshToken: refresh })
    out.refresh = renew.status
    out.refreshAgain = (await post('/v1/auth/refresh', { refreshToken: refresh })).status
    const adminLogin = await post('/v1/auth/admin/login', { email: 'admin@prod.io', password: 'Test@12345' })
    out.adminLogin = adminLogin.status
    const newAccess = (await renew.json()).data?.accessExpiresAt ? decodeURIComponent((renew.headers.getSetCookie().find((c) => c.startsWith('chatbot_session=')) ?? '').split(';')[0].split('=').slice(1).join('=')) : ''
    out.logout = (await post('/v1/auth/logout', {}, { authorization: `Bearer ${newAccess}` })).status
    out.afterLogout = (await fetch(`${base}/v1/auth/me`, { headers: { authorization: `Bearer ${newAccess}` } })).status
    out.savedInMongo = {
      users: await users.countDocuments(),
      sessions: await mongoose.connection.collection('agentsessions').countDocuments(),
      lastLoginSaved: Boolean((await users.findOne({ email: 'agent@prod.io' })).lastLoginAt),
    }
    await mongoose.disconnect()
  } else out.log = log.slice(-1500)
} finally {
  child.kill()
  await mongo.stop()
  fs.rmSync(dbPath, { recursive: true, force: true })
}
console.log(JSON.stringify(out, null, 1))
process.exit(0)
