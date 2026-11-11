// Unit tests for helpers/conversationAccess.js: the MongoDB filter (REST) and the in-memory check (socket pushes)
// must always agree, for every role and every kind of assignment. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let access

before(async () => {
  ctx = await startTestServer()
  fx = await ctx.reset()
  access = await ctx.load('helpers/conversationAccess.js')
})
after(async () => {
  await ctx?.stop()
})

describe('conversationAccessFilter and canAccessConversation agree', () => {
  const cases = () => ({
    ...fx.users,
    // Roles the app does not know and users without an id must reach nothing.
    unknownRole: { _id: fx.users.agentA._id, role: 'superuser' },
    noRole: { _id: fx.users.agentA._id },
    noId: { role: 'admin' },
    nobody: null,
  })

  test('for every user and every fixture conversation', async () => {
    const conversations = await ctx.models.Conversation.find()
    for (const [name, user] of Object.entries(cases())) {
      const viaQuery = (await ctx.models.Conversation.find(access.conversationAccessFilter(user))).map((c) => c.id).sort()
      const viaCheck = conversations.filter((c) => access.canAccessConversation(user, c)).map((c) => c.id).sort()
      assert.deepEqual(viaQuery, viaCheck, name)
    }
  })

  test('expected scope per role', async () => {
    const ids = async (user) => (await ctx.models.Conversation.find(access.conversationAccessFilter(user))).map((c) => c.id).sort()
    assert.deepEqual(await ids(fx.users.admin), Object.values(fx.ids).sort())
    assert.deepEqual(await ids(fx.users.agentA), [fx.ids.ofA, fx.ids.queue].sort())
    for (const user of ['publicUser', 'unknownRole', 'noRole', 'noId', 'nobody']) {
      assert.deepEqual(await ids(cases()[user]), [], user)
    }
  })

  test('works on a populated assignee and on access snapshots', () => {
    const populated = { assignee: fx.users.agentA, assigneeName: 'Agent A' }
    assert.equal(access.canAccessConversation(fx.users.agentA, populated), true)
    assert.equal(access.canAccessConversation(fx.users.agentB, populated), false)
    assert.equal(access.canAccessConversation(fx.users.agentB, { assignee: null, assigneeName: null }), true)
    assert.equal(access.canAccessConversation(fx.users.agentB, {}), true)
    assert.equal(access.canAccessConversation(fx.users.agentB, { assignee: null, assigneeName: 'Rohan' }), false)
    assert.equal(access.canAccessConversation(fx.users.agentB, null), false)
  })

  test('role permissions: agents get the queue but never view-all; admins get both; users neither', () => {
    const { rolePermissions, permission } = ctx.constant
    assert.ok(rolePermissions.agent.includes(permission.conversationQueue))
    assert.ok(!rolePermissions.agent.includes(permission.conversationViewAll))
    assert.ok(rolePermissions.admin.includes(permission.conversationViewAll))
    assert.ok(rolePermissions.admin.includes(permission.conversationQueue))
    assert.deepEqual(rolePermissions.user, [])
    assert.ok(Object.isFrozen(rolePermissions) && Object.isFrozen(rolePermissions.agent))
  })
})
