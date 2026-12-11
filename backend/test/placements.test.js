// Placement tokens, end to end: the admissions office imports the placement
// list, tokens are generated, a student verifies and applies, and the token
// can't be used twice.  Run: npm test
const { test, before, after } = require('node:test')
const assert   = require('node:assert/strict')
const mongoose = require('mongoose')
const express  = require('express')
const { MongoMemoryServer } = require('mongodb-memory-server')

const { AdminUser, Student } = require('../schema')
const PlacedStudent = require('../models/PlacedStudent')
const OutboxMessage = require('../models/OutboxMessage')
const { signToken, authenticate } = require('../middleware/auth')
const { normalizePhone, normalizeToken, nameMatches, parsePlacementRow, generateTokenCode } = require('../utils/placement')

let mongod, server, base, adminToken, otherAdminToken

before(async () => {
  mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri())
  await Promise.all([PlacedStudent.syncIndexes(), Student.syncIndexes()])

  const app = express()
  app.use(express.json({ limit: '5mb' }))
  app.use(authenticate)
  app.use('/api/students', require('../routes/students'))
  app.use('/api/admissions', require('../routes/admissions'))
  app.use('/api/admin/placements', require('../routes/adminPlacements'))
  await new Promise((r) => { server = app.listen(0, r) })
  base = `http://127.0.0.1:${server.address().port}`

  const admin = await AdminUser.create({ username: 'studentdata', password: 'x', portal: 'data', scope: { mode: 'student' }, displayName: 'Student Data' })
  adminToken = signToken('admin', admin)
  const other = await AdminUser.create({ username: 'infra', password: 'x', portal: 'data', scope: { mode: 'infrastructure' } })
  otherAdminToken = signToken('admin', other)
})

after(async () => {
  server?.close()
  await mongoose.disconnect()
  await mongod?.stop()
})

async function call(method, path, body, token) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: res.status, body: await res.json().catch(() => ({})) }
}

const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ')
const application = (ticket, extra = {}) => ({
  applicationTicket: ticket,
  passportPhoto: 'https://example.test/photo.jpg',
  firstName: 'Kwame', lastName: 'Mensah', dob: '2011-02-03', gender: 'Female',
  hometown: 'Accra', placeOfBirth: 'Accra', homeAddress: 'P.O. Box 1', nationality: 'Ghanaian',
  guardians: [{ name: 'Ama Mensah', relation: 'Mother', address: 'Accra', phone: '0241234567' }],
  jhsIndex: '999999999999', previousSchool: 'Ridge JHS', previousSchoolLocation: 'Accra',
  program: 'Visual Arts', campus: 'Day',
  essayWhy: words(160), essayPersonality: words(160), // essays need 150–500 words
  ...extra,
})

test('helpers normalise placement data', () => {
  assert.equal(normalizePhone('024 123 4567'), '+233241234567')
  assert.equal(normalizePhone('233241234567'), '+233241234567')
  assert.equal(normalizePhone('hello'), undefined)
  assert.equal(normalizeToken('abcde fghjk'), 'ABCDE-FGHJK')
  assert.equal(normalizeToken('ABC'), null)
  assert.match(generateTokenCode(), /^[A-HJKMNP-Z2-9]{5}-[A-HJKMNP-Z2-9]{5}$/)
  assert.ok(nameMatches('MENSAH Kwame Ofori', 'mensah'))
  assert.ok(nameMatches('MENSAH Kwame Ofori', 'Kwame Mensah'))
  assert.ok(!nameMatches('MENSAH Kwame Ofori', 'Asante'))
  assert.ok(!nameMatches('MENSAH Kwame Ofori', ''))
  assert.deepEqual(parsePlacementRow({ jhsIndex: '0010 2030 45', fullName: 'A B', programme: 'Gen Science', residence: 'boarder', gender: 'M' }).value,
    { jhsIndex: '0010203045', fullName: 'A B', programme: 'General Science', residence: 'Boarding', gender: 'Male' })
  assert.match(parsePlacementRow({ jhsIndex: '0010203045', fullName: 'A B', programme: 'Physics' }).error, /programme/)
})

test('only the Student Data account (or Management) can manage placements', async () => {
  assert.equal((await call('GET', '/api/admin/placements')).status, 401)
  assert.equal((await call('GET', '/api/admin/placements', null, otherAdminToken)).status, 403)
  assert.equal((await call('GET', '/api/admin/placements', null, adminToken)).status, 200)
})

test('import, verify, apply once', async () => {
  const imp = await call('POST', '/api/admin/placements/import', {
    placementYear: 2026,
    send: ['sms', 'email'],
    rows: [
      { jhsIndex: '001020304526', fullName: 'MENSAH Kwame Ofori', gender: 'Male', programme: 'General Science', residence: 'Boarding', phone: '0241234567', email: 'kwame@example.test', aggregate: 8 },
      { jhsIndex: '001020304527', fullName: 'ASANTE Abena', gender: 'F', programme: 'Arts', residence: 'Day' },
      { jhsIndex: '001020304527', fullName: 'Duplicate' },
      { jhsIndex: '', fullName: 'No index' },
    ],
  }, adminToken)
  assert.equal(imp.status, 200)
  assert.equal(imp.body.created, 2)
  assert.equal(imp.body.generated, 2)
  assert.equal(imp.body.errors.length, 2)
  assert.deepEqual(imp.body.sent, { sms: 1, email: 1, failed: 0 })

  // Demo mode: nothing is sent, but the outbox shows what would have been — with the code masked.
  const outbox = await call('GET', '/api/admin/placements/outbox', null, adminToken)
  assert.equal(outbox.body.total, 2)
  assert.ok(outbox.body.items.every((m) => m.status === 'simulated' && m.body.includes('•••••-•••••')))
  const stored = await OutboxMessage.findOne({ channel: 'sms' }).lean()
  assert.match(stored.body, /[A-Z2-9]{5}-[A-Z2-9]{5}/)
  assert.equal(stored.to, '+233241234567')

  // Lists never include token codes; reveal does.
  const list = await call('GET', '/api/admin/placements?q=mensah', null, adminToken)
  assert.equal(list.body.total, 1)
  const kwame = list.body.items[0]
  assert.equal(kwame.token.code, undefined)
  assert.equal(kwame.token.issued, true)
  const reveal = await call('POST', '/api/admin/placements/tokens/reveal', { ids: [kwame._id] }, adminToken)
  const code = reveal.body.tokens[0].code

  // Wrong name, wrong token, missing fields.
  assert.equal((await call('POST', '/api/admissions/verify', { jhsIndex: '001020304526', name: 'Asante', token: code })).status, 401)
  assert.equal((await call('POST', '/api/admissions/verify', { jhsIndex: '001020304526', name: 'Mensah', token: 'ABCDE-FGHJK' })).status, 401)
  assert.equal((await call('POST', '/api/admissions/verify', { jhsIndex: '001020304526', name: 'Mensah' })).status, 400)

  // No ticket → can't apply.
  const noTicket = await call('POST', '/api/students/apply', application(undefined))
  assert.equal(noTicket.status, 401)
  assert.equal(noTicket.body.needsToken, true)

  const ok = await call('POST', '/api/admissions/verify', { jhsIndex: '0010 2030 4526', name: 'mensah', token: code.toLowerCase() })
  assert.equal(ok.status, 200)
  assert.equal(ok.body.placement.programme, 'General Science')

  const applied = await call('POST', '/api/students/apply', application(ok.body.ticket))
  assert.equal(applied.status, 201, JSON.stringify(applied.body))
  assert.match(applied.body.studentId, /^ACH-P-\d{3,}$/)

  // The placement decided index, programme, campus and gender, not the form.
  const s = await Student.findOne({ studentId: applied.body.studentId }).lean()
  assert.equal(s.jhsIndex, '001020304526')
  assert.equal(s.indexNumber, '001020304526')
  assert.equal(s.program, 'General Science')
  assert.equal(s.campus, 'Boarding')
  assert.equal(s.gender, 'Male')

  const p = await PlacedStudent.findById(kwame._id).lean()
  assert.equal(p.status, 'used')
  assert.equal(p.application.studentId, applied.body.studentId)

  // Token is spent: neither the old ticket nor a fresh verify works.
  assert.equal((await call('POST', '/api/students/apply', application(ok.body.ticket))).status, 409)
  assert.equal((await call('POST', '/api/admissions/verify', { jhsIndex: '001020304526', name: 'Mensah', token: code })).status, 409)
  assert.equal(await Student.countDocuments({ jhsIndex: '001020304526' }), 1)

  // Used placements can't be edited, deleted or re-tokened.
  assert.equal((await call('PATCH', `/api/admin/placements/${kwame._id}`, { fullName: 'X' }, adminToken)).status, 409)
  assert.equal((await call('DELETE', `/api/admin/placements/${kwame._id}`, null, adminToken)).status, 409)
})

test('regenerating a token revokes the old one and any open ticket', async () => {
  const p = await PlacedStudent.findOne({ jhsIndex: '001020304527' }).lean()
  const oldCode = p.token.code
  const v = await call('POST', '/api/admissions/verify', { jhsIndex: p.jhsIndex, name: 'Abena', token: oldCode })
  assert.equal(v.status, 200)

  const regen = await call('POST', '/api/admin/placements/tokens/generate', { ids: [String(p._id)], regenerate: true }, adminToken)
  assert.equal(regen.body.generated, 1)
  const newCode = regen.body.tokens[0].code
  assert.notEqual(newCode, oldCode)

  assert.equal((await call('POST', '/api/admissions/verify', { jhsIndex: p.jhsIndex, name: 'Abena', token: oldCode })).status, 401)
  assert.equal((await call('POST', '/api/admissions/ticket', { ticket: v.body.ticket })).status, 401)
  assert.equal((await call('POST', '/api/admissions/verify', { jhsIndex: p.jhsIndex, name: 'Abena', token: newCode })).status, 200)
})

test('collecting at the office records the hand-over', async () => {
  const add = await call('POST', '/api/admin/placements', { jhsIndex: '001020304528', fullName: 'OWUSU Yaw', programme: 'Agriculture' }, adminToken)
  assert.equal(add.status, 201)
  assert.match(add.body.code, /^[A-Z2-9]{5}-[A-Z2-9]{5}$/)
  const c = await call('POST', `/api/admin/placements/${add.body.placement._id}/collect`, { collectedBy: 'Father' }, adminToken)
  assert.equal(c.status, 200)
  assert.equal(c.body.code, add.body.code)
  assert.ok(c.body.placement.token.collectedAt)
  const dup = await call('POST', '/api/admin/placements', { jhsIndex: '001020304528', fullName: 'Someone' }, adminToken)
  assert.equal(dup.status, 409)
})
