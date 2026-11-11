// Tests for the readers of Meta's webhook bodies (helpers/metaWebhook.js): which events become customer messages, how
// attachments and ad referrals are read. No database or network is used. Run with `npm test`.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { messagingAdReferral, readMessagingEvents, readWhatsappEvents, readWhatsappStatuses, whatsappAdReferral, whatsappText } from '../helpers/metaWebhook.js'

describe('Messenger / Instagram events', () => {
  const body = (messaging, id = 'ACC1') => ({ object: 'instagram', entry: [{ id, messaging }] })

  test('reads text messages of the connected account only', () => {
    const events = readMessagingEvents(
      {
        entry: [
          { id: 'ACC1', messaging: [{ sender: { id: 'U1' }, timestamp: 1700000000000, message: { mid: 'm1', text: 'hi' } }] },
          { id: 'OTHER', messaging: [{ sender: { id: 'U2' }, message: { mid: 'm2', text: 'wrong account' } }] },
        ],
      },
      'ACC1',
    )
    assert.deepEqual(events.map((event) => [event.senderId, event.mid, event.text]), [['U1', 'm1', 'hi']])
    assert.equal(events[0].sentAt.getTime(), 1700000000000)
  })

  test('skips echoes, own messages, events without a message and messages without content', () => {
    const events = readMessagingEvents(
      body([
        { sender: { id: 'ACC1' }, message: { mid: 'e1', text: 'echo', is_echo: true } },
        { sender: { id: 'ACC1' }, message: { mid: 'e2', text: 'sent by the account itself' } },
        { sender: { id: 'U1' }, read: { watermark: 1 } },
        { sender: { id: 'U1' }, message: { mid: 'm3' } },
        { sender: { id: 'U1' }, message: { mid: 'm4', text: 'real' } },
      ]),
      'ACC1',
    )
    assert.deepEqual(events.map((event) => event.mid), ['m4'])
  })

  test('labels attachments that come without text', () => {
    const [event] = readMessagingEvents(body([{ sender: { id: 'U1' }, message: { mid: 'm5', attachments: [{ type: 'image' }, { type: 'video' }] } }]), 'ACC1')
    assert.equal(event.text, '[image, video attachment]')
  })

  test('reads the ad of a Click-to-message referral and ignores other referrals', () => {
    assert.deepEqual(messagingAdReferral({ source: 'ADS', ad_id: 123, ref: 'spring', ads_context_data: { ad_title: 'Spring sale' } }), {
      adId: '123',
      adTitle: 'Spring sale',
      source: 'ADS',
      ref: 'spring',
    })
    assert.equal(messagingAdReferral({ source: 'SHORTLINK', ref: 'x' }), null)
    assert.equal(messagingAdReferral(undefined), null)
  })
})

describe('WhatsApp events', () => {
  const delivery = (messages, { phoneNumberId = 'PN1', field = 'messages', contacts } = {}) => ({
    object: 'whatsapp_business_account',
    entry: [{ id: 'WABA1', changes: [{ field, value: { metadata: { phone_number_id: phoneNumberId }, contacts, messages } }] }],
  })

  test('reads a text message with the customer name, number and time (seconds)', () => {
    const [event] = readWhatsappEvents(
      delivery([{ from: '919876543210', id: 'wamid.1', timestamp: '1700000000', type: 'text', text: { body: 'Hello' } }], {
        contacts: [{ wa_id: '919876543210', profile: { name: 'Asha' } }],
      }),
      'PN1',
    )
    assert.deepEqual([event.from, event.name, event.mid, event.text], ['919876543210', 'Asha', 'wamid.1', 'Hello'])
    assert.equal(event.sentAt.getTime(), 1700000000 * 1000)
  })

  test('ignores another phone number, other fields and status-only deliveries', () => {
    const message = [{ from: '1', id: 'w1', timestamp: '1', type: 'text', text: { body: 'x' } }]
    assert.deepEqual(readWhatsappEvents(delivery(message, { phoneNumberId: 'PN2' }), 'PN1'), [])
    assert.deepEqual(readWhatsappEvents(delivery(message, { field: 'account_update' }), 'PN1'), [])
    assert.deepEqual(readWhatsappEvents({ entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'PN1' }, statuses: [{ id: 'w1', status: 'read' }] } }] }] }, 'PN1'), [])
  })

  test('turns replies and media into readable text, and drops reactions', () => {
    assert.equal(whatsappText({ type: 'button', button: { text: 'Yes' } }), 'Yes')
    assert.equal(whatsappText({ type: 'interactive', interactive: { list_reply: { title: 'Order status' } } }), 'Order status')
    assert.equal(whatsappText({ type: 'image', image: { caption: 'My receipt' } }), 'My receipt [image attachment]')
    assert.equal(whatsappText({ type: 'audio', audio: {} }), '[audio attachment]')
    assert.equal(whatsappText({ type: 'reaction', reaction: { emoji: '👍' } }), null)
    assert.equal(whatsappText({ type: 'order' }), '[unsupported message]')
  })

  test('reads the ad of a Click-to-WhatsApp referral and ignores post links', () => {
    assert.deepEqual(whatsappAdReferral({ source_type: 'ad', source_id: 99, headline: 'Diwali offer', ctwa_clid: 'abc' }), {
      adId: '99',
      adTitle: 'Diwali offer',
      source: 'ADS',
      ref: 'abc',
    })
    assert.equal(whatsappAdReferral({ source_type: 'post', source_id: '5' }), null)
    assert.equal(whatsappAdReferral(undefined), null)
  })
})

describe('WhatsApp status reports', () => {
  const report = (statuses, { phoneNumberId = 'PN1', field = 'messages' } = {}) => ({
    object: 'whatsapp_business_account',
    entry: [{ id: 'WABA1', changes: [{ field, value: { metadata: { phone_number_id: phoneNumberId }, statuses } }] }],
  })

  test('reads sent, delivered and read reports with the message id', () => {
    const updates = readWhatsappStatuses(
      report([
        { id: 'wamid.1', status: 'sent', recipient_id: '919876543210' },
        { id: 'wamid.1', status: 'delivered' },
        { id: 'wamid.1', status: 'read' },
      ]),
      'PN1',
    )
    assert.deepEqual(
      updates.map((update) => [update.mid, update.status, update.error]),
      [
        ['wamid.1', 'sent', null],
        ['wamid.1', 'delivered', null],
        ['wamid.1', 'read', null],
      ],
    )
  })

  test('reads the reason of a failed report', () => {
    const [update] = readWhatsappStatuses(report([{ id: 'wamid.2', status: 'failed', errors: [{ code: 131026, title: 'Message undeliverable', message: 'long text' }] }]), 'PN1')
    assert.deepEqual(update, { mid: 'wamid.2', status: 'failed', error: { code: 131026, title: 'Message undeliverable' } })
  })

  test('ignores another phone number, other fields, unknown statuses and reports without an id', () => {
    const statuses = [{ id: 'wamid.3', status: 'read' }]
    assert.deepEqual(readWhatsappStatuses(report(statuses, { phoneNumberId: 'PN2' }), 'PN1'), [])
    assert.deepEqual(readWhatsappStatuses(report(statuses, { field: 'account_update' }), 'PN1'), [])
    assert.deepEqual(readWhatsappStatuses(report([{ id: 'wamid.4', status: 'deleted' }, { status: 'read' }]), 'PN1'), [])
    assert.deepEqual(readWhatsappStatuses({}, 'PN1'), [])
  })

  test('customer messages are not mistaken for status reports and the other way round', () => {
    const value = {
      metadata: { phone_number_id: 'PN1' },
      messages: [{ from: '1', id: 'w9', timestamp: '1', type: 'text', text: { body: 'hi' } }],
      statuses: [{ id: 'w8', status: 'read' }],
    }
    const mixed = { entry: [{ changes: [{ field: 'messages', value }] }] }
    assert.deepEqual(readWhatsappEvents(mixed, 'PN1').map((event) => event.mid), ['w9'])
    assert.deepEqual(readWhatsappStatuses(mixed, 'PN1').map((update) => update.mid), ['w8'])
  })
})
