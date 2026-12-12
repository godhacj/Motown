// Announcements from anyone but the Media team wait for Media approval.
// Run: npm test
const { test, before, after } = require('node:test')
const assert   = require('node:assert/strict')
const mongoose = require('mongoose')
const express  = require('express')
const { MongoMemoryServer } = require('mongodb-memory-server')

const { AdminUser, Teacher, Student, Approval, Announcement } = require('../schema')
const { signToken, authenticate } = require('../middleware/auth')

let mongod, server, base, media, library, teacher, otherTeacher, student, otherStudent

before(async () => {
  mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri())

  const app = express()
  app.use(express.json())
  app.use(authenticate)
  app.use('/api/announcements', require('../routes/announcements'))
  app.use('/api/admin/media', require('../routes/adminMedia'))
  await new Promise((r) => { server = app.listen(0, r) })
  base = `http://127.0.0.1:${server.address().port}`

  media   = signToken('admin', await AdminUser.create({ username: 'media', password: 'x', portal: 'media', displayName: 'Media Office' }))
  library = signToken('admin', await AdminUser.create({ username: 'lib', password: 'x', portal: 'library', displayName: 'Library' }))
  teacher = signToken('teacher', await Teacher.create({ username: 'T-1', password: 'x', firstName: 'Ama', lastName: 'Owusu' }))
  otherTeacher = signToken('teacher', await Teacher.create({ username: 'T-2', password: 'x', firstName: 'Kofi', lastName: 'Boateng' }))
  student = signToken('student', await Student.create({ username: 'S-1', password: 'x', firstName: 'Esi', lastName: 'Mensah', classLevel: 'SHS 2', house: 'Aggrey', isProspect: false }))
  otherStudent = signToken('student', await Student.create({ username: 'S-2', password: 'x', firstName: 'Yaw', lastName: 'Asante', classLevel: 'SHS 1', isProspect: false }))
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
const publicTitles = async () => (await call('GET', '/api/announcements')).body.map((a) => a.title)
const post = (title, token, extra = {}) => call('POST', '/api/announcements', { title, content: `<p>${title} details</p>`, priority: 'urgent', audience: 'students', ...extra }, token)

test('the Media team publishes straight away', async () => {
  const r = await post('Media notice', media)
  assert.equal(r.status, 201)
  assert.equal(r.body.isPublished, true)
  assert.ok(!r.body.submission)
  assert.ok((await publicTitles()).includes('Media notice'))
})

test('a teacher’s announcement waits for Media approval, then goes public', async () => {
  const r = await post('Science fair', teacher)
  assert.equal(r.status, 202)
  assert.equal(r.body.pending, true)
  assert.equal(r.body.isPublished, false)
  assert.equal(r.body.submission.state, 'pending')
  assert.equal(r.body.priority, 'high')
  assert.ok(!(await publicTitles()).includes('Science fair'))

  const approval = await Approval.findById(r.body.submission.approvalId).lean()
  assert.equal(approval.approverPortal, 'media')
  assert.equal(approval.status, 'pending')

  // The teacher sees it in their own list; nobody else does.
  assert.ok((await call('GET', '/api/announcements/mine', null, teacher)).body.some((a) => a.title === 'Science fair'))
  assert.ok(!(await call('GET', '/api/announcements/mine', null, otherTeacher)).body.some((a) => a.title === 'Science fair'))

  // Media's queue has it; its direct list doesn't.
  const queue = await call('GET', '/api/admin/media/submissions?state=pending', null, media)
  assert.ok(queue.body.items.some((i) => i.kind === 'announcements' && i.title === 'Science fair'))
  assert.ok(queue.body.pending >= 1)
  const list = await call('GET', '/api/admin/media/announcements', null, media)
  assert.ok(!list.body.items.some((i) => i.title === 'Science fair'))

  const ok = await call('POST', `/api/admin/media/submissions/announcements/${r.body._id}/review`, { decision: 'approved' }, media)
  assert.equal(ok.status, 200)
  assert.equal(ok.body.isPublished, true)
  assert.ok((await publicTitles()).includes('Science fair'))
  assert.equal((await Approval.findById(r.body.submission.approvalId).lean()).status, 'approved')
})

test('other offices also go through Media', async () => {
  const r = await post('Library closes early', library)
  assert.equal(r.status, 202)
  assert.ok(!(await publicTitles()).includes('Library closes early'))
})

test('the poster cannot publish or pin it themselves', async () => {
  const { body } = await post('Sneaky', teacher)
  const p = await call('PATCH', `/api/announcements/${body._id}`, { isPublished: true, isPinned: true }, teacher)
  assert.equal(p.status, 200)
  const doc = await Announcement.findById(body._id).lean()
  assert.equal(doc.isPublished, false)
  assert.equal(doc.isPinned, false)
  assert.ok(!(await publicTitles()).includes('Sneaky'))
  assert.equal((await call('PATCH', `/api/announcements/${body._id}/pin`, null, teacher)).status, 403)
  assert.equal((await call('PATCH', `/api/announcements/${body._id}/pin`, null, library)).status, 403)
  assert.equal((await call('PATCH', `/api/announcements/${body._id}`, { title: 'Hijack' }, otherTeacher)).status, 403)
})

test('changes requested → edit sends it back for review; withdraw removes it', async () => {
  const { body } = await post('Sports day', teacher)
  const no = await call('POST', `/api/admin/media/submissions/announcements/${body._id}/review`, { decision: 'rejected', note: 'Add the time' }, media)
  assert.equal(no.status, 200)
  assert.equal(no.body.submission.state, 'rejected')

  const ed = await call('PATCH', `/api/announcements/${body._id}`, { content: '<p>Sports day at 9am</p>' }, teacher)
  assert.equal(ed.status, 200)
  assert.equal(ed.body.submission.state, 'pending')
  assert.notEqual(String(ed.body.submission.approvalId), String(body.submission.approvalId))

  const del = await call('DELETE', `/api/announcements/${body._id}`, null, teacher)
  assert.equal(del.status, 200)
  assert.equal(await Announcement.countDocuments({ _id: body._id }), 0)
  assert.equal((await Approval.findById(ed.body.submission.approvalId).lean()).status, 'rejected')
})

test('once published, only Media can change or remove it', async () => {
  const { body } = await post('Exam timetable', teacher)
  await call('POST', `/api/admin/media/submissions/announcements/${body._id}/review`, { decision: 'approved' }, media)
  assert.equal((await call('PATCH', `/api/announcements/${body._id}`, { title: 'Changed' }, teacher)).status, 409)
  assert.equal((await call('DELETE', `/api/announcements/${body._id}`, null, teacher)).status, 409)
  assert.equal((await call('PATCH', `/api/announcements/${body._id}/pin`, null, media)).status, 200)
})

test('a student’s request goes to Media with who sent it, then is published', async () => {
  const r = await post('Debate club meets Friday', student, { priority: 'low', audience: 'all' })
  assert.equal(r.status, 202)
  assert.equal(r.body.isPublished, false)
  assert.equal(r.body.priority, 'low')
  assert.equal(r.body.submission.fromKind, 'student')
  assert.equal(r.body.submission.teacherName, 'Esi Mensah')
  assert.equal(r.body.submission.studentClass, 'SHS 2 · Aggrey')
  assert.ok(!r.body.submission.teacherId)
  assert.ok(!(await publicTitles()).includes('Debate club meets Friday'))
  assert.equal((await Approval.findById(r.body.submission.approvalId).lean()).requestedBy.userType, 'student')

  assert.ok((await call('GET', '/api/announcements/mine', null, student)).body.some((a) => a.title === 'Debate club meets Friday'))
  assert.ok(!(await call('GET', '/api/announcements/mine', null, otherStudent)).body.some((a) => a.title === 'Debate club meets Friday'))
  const queue = await call('GET', '/api/admin/media/submissions?state=pending', null, media)
  assert.ok(queue.body.items.some((i) => i.title === 'Debate club meets Friday' && i.submission.fromKind === 'student'))

  const ok = await call('POST', `/api/admin/media/submissions/announcements/${r.body._id}/review`, { decision: 'approved' }, media)
  assert.equal(ok.status, 200)
  assert.ok((await publicTitles()).includes('Debate club meets Friday'))
})

test('students can only ask for everyone or students, at low or medium priority', async () => {
  assert.equal((await post('For teachers', student, { audience: 'teachers' })).status, 400)
  assert.equal((await post('For parents', student, { audience: 'parents' })).status, 400)
  const urgent = await post('Very urgent', student, { priority: 'urgent', audience: 'students' })
  assert.equal(urgent.status, 202)
  assert.equal(urgent.body.priority, 'medium')
  // ...and an edit can't sneak past it either
  await call('POST', `/api/admin/media/submissions/announcements/${urgent.body._id}/review`, { decision: 'rejected', note: 'Shorter please' }, media)
  assert.equal((await call('PATCH', `/api/announcements/${urgent.body._id}`, { audience: ['teachers'] }, student)).status, 400)
  const ed = await call('PATCH', `/api/announcements/${urgent.body._id}`, { priority: 'high', content: '<p>Short</p>' }, student)
  assert.equal(ed.status, 200)
  assert.equal(ed.body.priority, 'medium')
  assert.equal(ed.body.submission.state, 'pending')
  // other students can't touch it; the sender can withdraw it
  assert.equal((await call('DELETE', `/api/announcements/${urgent.body._id}`, null, otherStudent)).status, 403)
  assert.equal((await call('DELETE', `/api/announcements/${urgent.body._id}`, null, student)).status, 200)
})

test('a student can have only a few requests waiting at once', async () => {
  const ids = []
  for (let i = 1; i <= 3; i++) {
    const r = await post(`Request ${i}`, otherStudent)
    assert.equal(r.status, 202)
    ids.push(r.body._id)
  }
  const fourth = await post('Request 4', otherStudent)
  assert.equal(fourth.status, 429)
  assert.match(fourth.body.error, /3 requests/)
  // Once Media answers one, there's room again
  await call('POST', `/api/admin/media/submissions/announcements/${ids[0]}/review`, { decision: 'approved' }, media)
  assert.equal((await post('Request 4', otherStudent)).status, 202)
})
