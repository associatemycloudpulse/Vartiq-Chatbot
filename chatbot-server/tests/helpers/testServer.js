// Test harness: starts an in-memory MongoDB, mounts the real /v1 routers, socket layer and error handler the way
// app.js does (app.js itself is not imported because it connects to MONGO_URI and listens on startup), and creates
// a fixed set of users and conversations. The .env database is never used: MONGO_URI is set before any app module
// loads, and dotenv does not overwrite variables that are already set.
// Imported by tests/*.test.js.
import crypto from 'crypto'
import fs from 'fs'
import http from 'http'
import path from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { io as connectSocket } from 'socket.io-client'

const serverRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

/**
 * Starts MongoDB + the API on a random port. Returns { baseUrl, load, models, helper, constant, fixtures, reset, stop }.
 * Call `reset()` before each test to restore the fixtures. `socketRedis` ({ pub, sub }) gives the socket layer a
 * Redis adapter (tests/socketCluster.test.js), as REDIS_URL would.
 */
export async function startTestServer({ socketRedis = null } = {}) {
  // A one-node replica set, because saving a message and its conversation uses a MongoDB transaction.
  // Each test file starts its own mongod, so several start together; the longer launch timeout keeps a busy machine from failing the
  // file (the default is 10 s). npm test also limits how many files run at once (--test-concurrency in package.json).
  // Everything mongod needs stays inside the project (never in the user profile / system temp folder): the downloaded binary and this
  // run's data folder, which stop() removes.
  const cacheDir = path.join(serverRoot, 'node_modules', '.cache')
  process.env.MONGOMS_DOWNLOAD_DIR ??= path.join(cacheDir, 'mongodb-memory-server')
  fs.mkdirSync(cacheDir, { recursive: true })
  const dbPath = fs.mkdtempSync(path.join(cacheDir, 'mongod-data-'))
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 }, instanceOpts: [{ launchTimeout: 60_000, dbPath }] })
  Object.assign(process.env, {
    NODE_ENV: 'test',
    MONGO_URI: mongo.getUri('chatbot-test'),
    JWT_SECRET: crypto.randomBytes(32).toString('hex'),
    // Turns on encryption of the saved Messenger secrets, so every test runs the way production does.
    ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
    // Empty = "set", so dotenv keeps them empty and no real email is sent.
    EMAIL_HOST: '',
    EMAIL_USER: '',
    EMAIL_PASS: '',
    // The Brevo API counts as "email configured" too (config/env.js), so a key in .env would make tests send real mail and wait for it.
    BREVO_API_KEY: '',
    EMAIL_FROM: '',
    // Rate-limit counters stay in memory, so tests never touch a Redis named in .env.
    REDIS_URL: '',
  })

  // Dynamic import, so the modules (config/env.js above all) load only after process.env is set.
  const load = (file) => import(pathToFileURL(path.join(serverRoot, file)).href)
  const [{ default: express }, { default: i18n }, { default: mongoose }] = await Promise.all([
    import('express'),
    import('i18n'),
    import('mongoose'),
  ])
  const { errorHandler, notFound } = await load('middleware/errorHandler.js')
  const { requestMetrics } = await load('helpers/metrics.js')
  const { initSocket } = await load('socket/index.js')
  const { default: helper } = await load('helpers/helper.js')
  const { default: constant } = await load('helpers/constant.js')
  const { default: User } = await load('models/user.model.js')
  const { default: Contact } = await load('models/contact.model.js')
  const { default: Conversation } = await load('models/conversation.model.js')
  const { default: Message } = await load('models/message.model.js')
  const { default: Channel } = await load('models/channel.model.js')
  const { saveMessage } = await load('services/messageService.js')
  const { default: routers } = await load('routes/index.js')

  i18n.configure({
    locales: ['en'],
    directory: path.join(serverRoot, 'locales'),
    defaultLocale: 'en',
    objectNotation: true,
    updateFiles: false,
  })
  const app = express()
  app.use(requestMetrics)
  app.use(i18n.init)
  app.use(express.json({ limit: '100kb', verify: (req, res, buffer) => (req.rawBody = buffer) }))
  app.use('/v1', ...routers)
  app.use(notFound)
  app.use(errorHandler)

  mongoose.set('strictQuery', true)
  await mongoose.connect(process.env.MONGO_URI)
  await Contact.syncIndexes()
  await Message.syncIndexes()

  const server = http.createServer(app)
  initSocket(server, () => true, socketRedis)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const baseUrl = `http://127.0.0.1:${server.address().port}`

  const fixtures = {}

  /**
   * Wipes the database and recreates: users (admin, agentA, agentB, inactive agent, public user) with tokens,
   * and conversations assigned to agentA, agentB and the admin, one in the unassigned queue and one assigned
   * by name only to a teammate without an account.
   */
  const reset = async () => {
    closeAgentSockets()
    await Promise.all([User.deleteMany({}), Contact.deleteMany({}), Conversation.deleteMany({}), Message.deleteMany({}), Channel.deleteMany({})])
    const password = 'Test@12345'
    const [admin, agentA, agentB, inactiveAgent, publicUser] = await Promise.all([
      User.create({ name: 'Admin', email: 'admin@test.io', password, role: 'admin' }),
      User.create({ name: 'Agent A', email: 'a@test.io', password, role: 'agent' }),
      User.create({ name: 'Agent B', email: 'b@test.io', password, role: 'agent' }),
      User.create({ name: 'Gone', email: 'gone@test.io', password, role: 'agent', status: 'inactive' }),
      User.create({ name: 'Visitor', email: 'user@test.io', password, role: 'user' }),
    ])
    const contacts = await Contact.insertMany(
      ['ca', 'cb', 'cq', 'cn', 'cadm'].map((key) => ({ name: `Contact ${key}`, email: `${key}@customer.io` })),
    )
    const firstText = (contact) => `Hello from ${contact.name}`
    const conversation = (contact, assignee, extra = {}) => {
      const summary = { sender: 'contact', text: firstText(contact), isPrivate: false, createdAt: new Date() }
      return {
        contact: contact._id,
        inbox: 'Website',
        assignee: assignee?._id ?? null,
        assigneeName: assignee?.name ?? null,
        unread: 1,
        messageCount: 1,
        firstMessage: summary,
        lastMessage: summary,
        lastPublicMessage: summary,
        ...extra,
      }
    }
    const [ofA, ofB, queue, named, ofAdmin] = await Conversation.insertMany([
      conversation(contacts[0], agentA),
      conversation(contacts[1], agentB),
      conversation(contacts[2], null),
      conversation(contacts[3], null, { assigneeName: 'Rohan' }),
      conversation(contacts[4], admin),
    ])
    await Message.insertMany(
      [ofA, ofB, queue, named, ofAdmin].map((saved, index) => ({
        conversation: saved._id,
        sender: 'contact',
        text: firstText(contacts[index]),
      })),
    )
    const token = (user) => helper.generateAuthToken(user)
    Object.assign(fixtures, {
      users: { admin, agentA, agentB, inactiveAgent, publicUser },
      tokens: {
        admin: token(admin),
        agentA: token(agentA),
        agentB: token(agentB),
        inactiveAgent: token(inactiveAgent),
        publicUser: token(publicUser),
      },
      conversations: { ofA, ofB, queue, named, ofAdmin },
      ids: {
        ofA: ofA.id,
        ofB: ofB.id,
        queue: queue.id,
        named: named.id,
        ofAdmin: ofAdmin.id,
      },
    })
    return fixtures
  }

  // Inbox sockets opened by connectAgent, closed again by the next reset() and by stop().
  const agentSockets = []
  const closeAgentSockets = () => {
    while (agentSockets.length) agentSockets.pop().disconnect()
  }

  /**
   * Connects an agent (or admin) to the inbox the way their browser does and resolves once connected. An agent can only be given
   * a conversation while connected, so tests that hand one over call this for the one who receives it. The socket is closed by
   * the next reset() or stop().
   */
  const connectAgent = (token) =>
    new Promise((resolve, reject) => {
      const socket = connectSocket(baseUrl, { auth: { token }, transports: ['websocket'], reconnection: false, forceNew: true })
      agentSockets.push(socket)
      socket.once('connect', () => resolve(socket))
      socket.once('connect_error', reject)
    })

  const stop = async () => {
    closeAgentSockets()
    const closed = new Promise((resolve) => server.close(resolve))
    server.closeAllConnections()
    await closed
    await mongoose.disconnect()
    await mongo.stop()
    fs.rmSync(dbPath, { recursive: true, force: true })
  }

  /** Saves a message on a conversation the way the app does (the conversation's summary is kept in step, in one transaction). */
  const seedMessage = async (conversationId, data) => {
    const conversation = await Conversation.findById(conversationId)
    return saveMessage(conversation, data)
  }

  /** Every message of a conversation, oldest first. */
  const messagesOf = (conversationId) => Message.find({ conversation: conversationId }).sort({ createdAt: 1, _id: 1 })

  /** The sign-in token a response put in the httpOnly cookie (the JSON no longer carries it). '' when no cookie was set. */
  const sessionToken = (res) => {
    const line = [res.headers['set-cookie'] ?? []].flat().find((cookie) => cookie.startsWith('chatbot_session='))
    return line ? decodeURIComponent(line.split(';')[0].slice('chatbot_session='.length)) : ''
  }

  // `load` is exposed so tests import app modules through the same URLs (a second copy would re-register models).
  return { app, baseUrl, server, load, helper, constant, sessionToken, models: { User, Contact, Conversation, Message, Channel }, fixtures, reset, connectAgent, seedMessage, messagesOf, stop }
}
