// Announcement notifications: who is told, exactly once, and when.  Run: npm test
const { test, before, after, beforeEach } = require('node:test')
const assert   = require('node:assert/strict')
const mongoose = require('mongoose')
const { MongoMemoryServer } = require('mongodb-memory-server')

const { Announcement } = require('../schema')
const { announce, sweep, roomsFor, LATE_MS } = require('../utils/announce')

let mongod
let sent
const emit = (room, event, payload) => sent.push({ room, event, payload })

before(async () => {
  mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri())
})
after(async () => {
  await mongoose.disconnect()
  await mongod?.stop()
})
beforeEach(() => { sent = [] })

const make = (o = {}) => Announcement.create({ title: 'Speech Day', content: 'Join us on Friday at 2pm in the Great Hall.', isPublished: true, publishedAt: new Date(), ...o })

test('audiences map to rooms; private notices go to one student', () => {
  assert.deepEqual(roomsFor({ audience: ['all'] }), ['role:student', 'role:teacher'])
  assert.deepEqual(roomsFor({ audience: [] }), ['role:student', 'role:teacher'])
  assert.deepEqual(roomsFor({ audience: ['students'] }), ['role:student'])
  assert.deepEqual(roomsFor({ audience: ['teachers', 'parents'] }), ['role:teacher'])
  assert.deepEqual(roomsFor({ audience: ['admins'] }), [])
  assert.deepEqual(roomsFor({ audience: ['students'], attachments: [{ name: 'private:abc' }] }), ['user:abc'])
})

test('a live announcement is sent once, with a short payload', async () => {
  const a = await make({ audience: ['students'], priority: 'high', content: 'x'.repeat(300) })
  assert.deepEqual(await announce(a, { emit }), ['role:student'])
  assert.equal(sent.length, 1)
  assert.equal(sent[0].event, 'announcement')
  assert.equal(sent[0].payload.title, 'Speech Day')
  assert.equal(sent[0].payload.priority, 'high')
  assert.ok(sent[0].payload.excerpt.length <= 140)
  assert.deepEqual(await announce(a, { emit }), [])   // already announced
  assert.equal(sent.length, 1)
  assert.ok((await Announcement.findById(a._id).lean()).notifiedAt)
})

test('drafts, scheduled, expired and old announcements are not sent', async () => {
  assert.deepEqual(await announce(await make({ isPublished: false }), { emit }), [])
  assert.deepEqual(await announce(await make({ publishedAt: new Date(Date.now() + 3600e3) }), { emit }), [])
  assert.deepEqual(await announce(await make({ expiresAt: new Date(Date.now() - 1000), publishedAt: new Date(Date.now() - 5000) }), { emit }), [])
  assert.deepEqual(await announce(await make({ publishedAt: new Date(Date.now() - LATE_MS - 60e3) }), { emit }), [])
  assert.equal(sent.length, 0)
})

test('the sweep announces scheduled ones once their time arrives, and only once', async () => {
  await Announcement.deleteMany({})
  const due = await make({ title: 'Due now', publishedAt: new Date(Date.now() - 30e3), audience: ['teachers'] })
  await make({ title: 'Later', publishedAt: new Date(Date.now() + 3600e3) })
  await make({ title: 'Long ago', publishedAt: new Date(Date.now() - 2 * LATE_MS) })
  assert.deepEqual(await sweep({ emit }), [String(due._id)])
  assert.deepEqual(sent.map((s) => s.room), ['role:teacher'])
  assert.deepEqual(await sweep({ emit }), [])
})
