// Adding student and teacher accounts from the Data portal: one at a time and
// from a spreadsheet import. New accounts get a temporary password that must
// be changed at first sign-in. Run: npm test
const { test, before, after } = require('node:test')
const assert   = require('node:assert/strict')
const mongoose = require('mongoose')
const express  = require('express')
const bcrypt   = require('bcryptjs')
const { MongoMemoryServer } = require('mongodb-memory-server')

const { AdminUser, Student, Teacher, AuditLog } = require('../schema')
const { signToken, authenticate } = require('../middleware/auth')

let mongod, server, base, studentOffice, staffOffice, management

before(async () => {
  mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri())
  const app = express()
  app.use(express.json())
  app.use(authenticate)
  app.use('/api/students', require('../routes/students'))
  app.use('/api/teachers', require('../routes/teachers'))
  app.use('/api/password', require('../routes/password'))
  app.use('/api/admin/data', require('../routes/adminData'))
  await new Promise((r) => { server = app.listen(0, r) })
  base = `http://127.0.0.1:${server.address().port}`

  // A teacher seeded earlier with the same id pattern: new ids must go past it.
  await Teacher.create({ username: 'ACH-T-007', staffId: 'ACH-T-007', password: await bcrypt.hash('x', 4), firstName: 'Old', lastName: 'Seed' })
  studentOffice = signToken('admin', await AdminUser.create({ username: 'studentdata', password: 'x', portal: 'data', scope: { mode: 'student' } }))
  staffOffice = signToken('admin', await AdminUser.create({ username: 'staffdata', password: 'x', portal: 'data', scope: { mode: 'teacher' } }))
  management = signToken('admin', await AdminUser.create({ username: 'head', password: 'x', portal: 'management' }))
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

test('add a teacher: id assigned past seeded ones, temporary password must be changed', async () => {
  const r = await call('POST', '/api/admin/data/teachers', { firstName: 'Abena', lastName: 'Asante', department: 'general arts', subjects: ['History', 'Government'] }, staffOffice)
  assert.equal(r.status, 201)
  assert.equal(r.body.username, 'ACH-T-008')
  assert.equal(r.body.record.department, 'General Arts')
  assert.deepEqual(r.body.record.subjects, ['History', 'Government'])
  assert.equal(r.body.record.password, undefined)
  assert.ok(await AuditLog.exists({ action: 'create', collection: 'teachers' }))

  const login = await call('POST', '/api/teachers/login', { username: 'ACH-T-008', password: r.body.temporaryPassword })
  assert.equal(login.status, 200)
  assert.equal(login.body.token, undefined)
  assert.equal(login.body.mustChangePassword, true)
  const set = await call('POST', '/api/password/set', { ticket: login.body.changeTicket, newPassword: 'MyOwnPass99' })
  assert.equal(set.status, 200)
  const again = await call('POST', '/api/teachers/login', { username: 'ACH-T-008', password: 'MyOwnPass99' })
  assert.ok(again.body.token)
})

test('only Management can make an HOD; the office gets a clear error', async () => {
  const office = await call('POST', '/api/admin/data/teachers', { firstName: 'Kwesi', lastName: 'Mensah', role: 'hod' }, staffOffice)
  assert.equal(office.status, 400)
  assert.match(office.body.error, /Management/)
  const mgmt = await call('POST', '/api/admin/data/teachers', { firstName: 'Kwesi', lastName: 'Mensah', role: 'hod', staffId: 'STF-100' }, management)
  assert.equal(mgmt.status, 201)
  assert.equal(mgmt.body.record.role, 'hod')
  assert.equal(mgmt.body.username, 'STF-100')
  const dup = await call('POST', '/api/admin/data/teachers', { firstName: 'Other', lastName: 'Person', staffId: 'STF-100' }, management)
  assert.equal(dup.status, 400)
  assert.match(dup.body.error, /already in use/)
})

test('the other office and bad data are refused', async () => {
  assert.equal((await call('POST', '/api/admin/data/teachers', { firstName: 'A', lastName: 'B' }, studentOffice)).status, 403)
  const noForm = await call('POST', '/api/admin/data/students', { firstName: 'Ama', lastName: 'Owusu' }, studentOffice)
  assert.equal(noForm.status, 400)
  assert.match(noForm.body.error, /Form is required/)
  const badProg = await call('POST', '/api/admin/data/students', { firstName: 'Ama', lastName: 'Owusu', classLevel: 'SHS 2', program: 'Science' }, studentOffice)
  assert.match(badProg.body.error, /Programme "Science"/)
})

test('add a current student: listed with students, signs in with the student ID', async () => {
  const r = await call('POST', '/api/admin/data/students', { firstName: 'Ama', lastName: 'Owusu', classLevel: 'shs 2', program: 'General Science', campus: 'boarding' }, studentOffice)
  assert.equal(r.status, 201)
  assert.equal(r.body.username, 'ACH-S-0001')
  assert.equal(r.body.record.classLevel, 'SHS 2')
  assert.equal(r.body.record.isProspect, false)
  const list = await call('GET', '/api/admin/data/students?q=Owusu', null, studentOffice)
  assert.equal(list.body.total, 1)
  const login = await call('POST', '/api/students/login', { username: 'ACH-S-0001', password: r.body.temporaryPassword })
  assert.equal(login.body.mustChangePassword, true)
})

test('import: good rows are added, bad rows come back with their row number', async () => {
  const rows = [
    { _row: 2, firstName: 'Yaw', lastName: 'Boakye', classLevel: 'SHS 3', studentId: 'AC/2024/001', email: 'yaw@example.com' },
    { _row: 3, firstName: 'Esi', lastName: '', classLevel: 'SHS 1' },
    { _row: 4, firstName: 'Kojo', lastName: 'Antwi', classLevel: 'SHS 1', email: 'yaw@example.com' },
    { _row: 5, firstName: 'Efua', lastName: 'Sarpong', classLevel: 'SHS 1', disability: 'no', dob: '2009-04-02' },
  ]
  const r = await call('POST', '/api/admin/data/students/import', { rows }, studentOffice)
  assert.equal(r.status, 200)
  assert.deepEqual(r.body.created.map((c) => c.row), [2, 5])
  assert.equal(r.body.created[0].username, 'AC/2024/001')
  assert.equal(r.body.created[1].username, 'ACH-S-0002')
  assert.ok(r.body.created.every((c) => c.temporaryPassword))
  assert.deepEqual(r.body.errors.map((e) => e.row), [3, 4])
  assert.match(r.body.errors[0].error, /Last name/)
  assert.match(r.body.errors[1].error, /yaw@example.com already belongs/)
  assert.equal(await Student.countDocuments(), 3)
  assert.ok(await AuditLog.exists({ action: 'account_import', collection: 'students' }))

  const tooMany = await call('POST', '/api/admin/data/students/import', { rows: Array.from({ length: 501 }, () => ({})) }, studentOffice)
  assert.equal(tooMany.status, 400)
})
