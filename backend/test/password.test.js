// Password recovery: "forgot password" request → office reset → temporary
// password gives no session → new password set with the change ticket.
// Run: npm test
const { test, before, after } = require('node:test')
const assert   = require('node:assert/strict')
const mongoose = require('mongoose')
const express  = require('express')
const bcrypt   = require('bcryptjs')
const { MongoMemoryServer } = require('mongodb-memory-server')

const { AdminUser, Student, Teacher, AuditLog } = require('../schema')
const { signToken, authenticate } = require('../middleware/auth')

let mongod, server, base, studentOffice, staffOffice, management, mgmtUser

before(async () => {
  mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri())

  const app = express()
  app.use(express.json())
  app.use(authenticate)
  app.use('/api/students', require('../routes/students'))
  app.use('/api/teachers', require('../routes/teachers'))
  app.use('/api/admin', require('../routes/adminPortal'))
  app.use('/api/password', require('../routes/password'))
  app.use('/api/admin/data', require('../routes/adminData'))
  app.use('/api/admin/management', require('../routes/adminManagement'))
  await new Promise((r) => { server = app.listen(0, r) })
  base = `http://127.0.0.1:${server.address().port}`

  const hash = await bcrypt.hash('OldPass123', 4)
  // An account seeded before tokenVersion existed (no field at all).
  await Student.collection.insertOne({ studentId: 'ACH-S-001', username: 'ACH-S-001', password: hash, firstName: 'Ama', lastName: 'Owusu' })
  await Teacher.create({ username: 'T-042', staffId: 'STF-042', password: hash, firstName: 'Kofi', lastName: 'Boateng' })
  studentOffice = signToken('admin', await AdminUser.create({ username: 'studentdata', password: 'x', portal: 'data', scope: { mode: 'student' } }))
  staffOffice = signToken('admin', await AdminUser.create({ username: 'staffdata', password: 'x', portal: 'data', scope: { mode: 'teacher' } }))
  mgmtUser = await AdminUser.create({ username: 'head', password: hash, portal: 'management' })
  management = signToken('admin', mgmtUser)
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

test('old passwords keep working', async () => {
  const r = await call('POST', '/api/students/login', { username: 'ACH-S-001', password: 'OldPass123' })
  assert.equal(r.status, 200)
  assert.ok(r.body.token)
})

test('forgot request → office reset → forced change → sign in', async () => {
  // Same answer for a real and an unknown ID.
  const known = await call('POST', '/api/password/forgot', { role: 'student', id: 'ACH-S-001' })
  const unknown = await call('POST', '/api/password/forgot', { role: 'student', id: 'ACH-S-999' })
  assert.equal(known.status, 200)
  assert.deepEqual(known.body, unknown.body)

  const list = await call('GET', '/api/admin/data/students?resetRequested=1', null, studentOffice)
  assert.equal(list.body.resetRequests, 1)
  assert.equal(list.body.students[0].studentId, 'ACH-S-001')
  const id = list.body.students[0]._id

  // Only the student office (or Management) can reset a student.
  assert.equal((await call('POST', `/api/admin/data/students/${id}/reset-password`, null, staffOffice)).status, 403)
  const reset = await call('POST', `/api/admin/data/students/${id}/reset-password`, null, studentOffice)
  assert.equal(reset.status, 200)
  const temp = reset.body.temporaryPassword
  assert.match(temp, /^[a-z2-9]{5}-[a-z2-9]{5}$/)
  assert.equal(reset.body.record.password, undefined)
  assert.equal(reset.body.record.passwordResetRequestedAt, undefined)
  assert.equal(await AuditLog.countDocuments({ action: 'password_reset', docId: id }), 1)

  // The old password stops working; the temporary one gives no session.
  assert.equal((await call('POST', '/api/students/login', { username: 'ACH-S-001', password: 'OldPass123' })).status, 401)
  const first = await call('POST', '/api/students/login', { username: 'ACH-S-001', password: temp })
  assert.equal(first.status, 200)
  assert.equal(first.body.mustChangePassword, true)
  assert.equal(first.body.token, undefined)
  const ticket = first.body.changeTicket

  assert.equal((await call('POST', '/api/password/set', { ticket, newPassword: 'short' })).status, 400)
  assert.equal((await call('POST', '/api/password/set', { ticket, newPassword: temp })).status, 400)
  assert.equal((await call('POST', '/api/password/set', { ticket: ticket + 'x', newPassword: 'NewPass456' })).status, 401)
  const set = await call('POST', '/api/password/set', { ticket, newPassword: 'NewPass456' })
  assert.equal(set.status, 200)
  // A ticket works once.
  assert.equal((await call('POST', '/api/password/set', { ticket, newPassword: 'Other7890' })).status, 401)

  const login = await call('POST', '/api/students/login', { username: 'ACH-S-001', password: 'NewPass456' })
  assert.equal(login.status, 200)
  assert.ok(login.body.token)
})

test('teacher reset by the staff office', async () => {
  const t = await Teacher.findOne({ username: 'T-042' })
  assert.equal((await call('POST', `/api/admin/data/teachers/${t._id}/reset-password`, null, studentOffice)).status, 403)
  const reset = await call('POST', `/api/admin/data/teachers/${t._id}/reset-password`, null, staffOffice)
  assert.equal(reset.status, 200)
  const first = await call('POST', '/api/teachers/login', { username: 'T-042', password: reset.body.temporaryPassword })
  assert.equal(first.body.mustChangePassword, true)
  assert.equal((await call('POST', '/api/password/set', { ticket: first.body.changeTicket, newPassword: 'Teacher!2026' })).status, 200)
  assert.ok((await call('POST', '/api/teachers/login', { username: 'T-042', password: 'Teacher!2026' })).body.token)
})

test('management resets an admin account, not its own', async () => {
  const office = await AdminUser.findOne({ username: 'studentdata' })
  assert.equal((await call('POST', `/api/admin/management/users/${mgmtUser._id}/reset-password`, null, management)).status, 400)
  const reset = await call('POST', `/api/admin/management/users/${office._id}/reset-password`, null, management)
  assert.equal(reset.status, 200)
  // The office's existing session is signed out.
  assert.equal((await call('GET', '/api/admin/data/students', null, studentOffice)).status, 401)
  const first = await call('POST', '/api/admin/login', { username: 'studentdata', password: reset.body.temporaryPassword })
  assert.equal(first.body.mustChangePassword, true)
  assert.equal(first.body.token, undefined)
})

test('changing your own password still checks the current one', async () => {
  const r = await call('PATCH', '/api/students/ACH-S-001/password', { currentPassword: 'wrong', newPassword: 'Another123' })
  assert.equal(r.status, 401)
  const same = await call('PATCH', '/api/students/ACH-S-001/password', { currentPassword: 'NewPass456', newPassword: 'NewPass456' })
  assert.equal(same.status, 400)
  const ok = await call('PATCH', '/api/students/ACH-S-001/password', { currentPassword: 'NewPass456', newPassword: 'Another123' })
  assert.equal(ok.status, 200)
  assert.ok(ok.body.token)
})
