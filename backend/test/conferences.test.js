// Live conferences: who may create them, for whom, and who may join.
// Run: npm test
const { test, before, after } = require('node:test')
const assert   = require('node:assert/strict')
const mongoose = require('mongoose')
const express  = require('express')
const { MongoMemoryServer } = require('mongodb-memory-server')

const { AdminUser, Teacher, Student, AchiClass, Conference } = require('../schema')
const { signToken, authenticate } = require('../middleware/auth')
const C = require('../utils/conferences')

let mongod, server, base
const tok = {}
let classA, classB

before(async () => {
  mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri())

  const app = express()
  app.use(express.json())
  app.use(authenticate)
  app.use('/api/conferences', require('../routes/conferences'))
  await new Promise((r) => { server = app.listen(0, r) })
  base = `http://127.0.0.1:${server.address().port}`

  const t1 = await Teacher.create({ username: 'T-1', password: 'x', firstName: 'Ama', lastName: 'Owusu' })
  const t2 = await Teacher.create({ username: 'T-2', password: 'x', firstName: 'Kofi', lastName: 'Boateng' })
  const s1 = await Student.create({ username: 'S-1', password: 'x', firstName: 'Esi', lastName: 'Mensah', isProspect: false })
  const s2 = await Student.create({ username: 'S-2', password: 'x', firstName: 'Yaw', lastName: 'Asante', isProspect: false })
  const s3 = await Student.create({ username: 'S-3', password: 'x', firstName: 'Abena', lastName: 'Darko', isProspect: false })
  classA = await AchiClass.create({ name: '2 Science 1', department: 'General Science', yearGroup: 'SHS 2', classTeacher: t2._id, students: [s1._id] })
  classB = await AchiClass.create({ name: '1 Arts 2', department: 'General Arts', yearGroup: 'SHS 1', students: [s2._id] })
  Object.assign(tok, {
    teacher: signToken('teacher', t1),
    classTeacher: signToken('teacher', t2),
    s1: signToken('student', s1), s2: signToken('student', s2), s3: signToken('student', s3),
    management: signToken('admin', await AdminUser.create({ username: 'head', password: 'x', portal: 'management', displayName: 'Headmaster' })),
    academics: signToken('admin', await AdminUser.create({ username: 'acad', password: 'x', portal: 'academics' })),
    library: signToken('admin', await AdminUser.create({ username: 'lib', password: 'x', portal: 'library' })),
  })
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
const create = (token, audience, extra = {}) => call('POST', '/api/conferences', { title: `For ${audience.type}`, mode: 'audio', audience, ...extra }, token)
const titlesFor = async (token) => (await call('GET', '/api/conferences', null, token)).body.map((c) => c.title)

test('only teachers and admins can create; students cannot', async () => {
  assert.equal((await create(tok.s1, { type: 'everyone' })).status, 403)
  assert.equal((await call('GET', '/api/conferences', null)).status, 401)
  const opts = await call('GET', '/api/conferences/options', null, tok.s1)
  assert.equal(opts.body.canCreate, false)
})

test('all teachers / all admins only for management, academics or data admins', async () => {
  for (const type of ['teachers', 'admins']) {
    assert.equal((await create(tok.teacher, { type })).status, 400)
    assert.equal((await create(tok.library, { type })).status, 400)
  }
  assert.ok(!(await call('GET', '/api/conferences/options', null, tok.teacher)).body.audiences.includes('teachers'))
  assert.ok((await call('GET', '/api/conferences/options', null, tok.academics)).body.audiences.includes('admins'))
  const r = await create(tok.management, { type: 'teachers' })
  assert.equal(r.status, 201)
  assert.ok((await titlesFor(tok.teacher)).includes('For teachers'))
  assert.ok(!(await titlesFor(tok.s1)).includes('For teachers'))
  assert.ok(!(await titlesFor(tok.library)).includes('For teachers'))
})

test('a class conference reaches only those classes (and their class teachers)', async () => {
  const r = await create(tok.teacher, { type: 'classes', classIds: [String(classA._id), String(classB._id)] }, { title: 'Maths revision', mode: 'video' })
  assert.equal(r.status, 201)
  assert.deepEqual(r.body.audience.classNames, ['1 Arts 2', '2 Science 1'])
  assert.equal(r.body.mode, 'video')
  assert.match(r.body.joinCode, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/)
  assert.ok((await titlesFor(tok.s1)).includes('Maths revision'))
  assert.ok((await titlesFor(tok.s2)).includes('Maths revision'))
  assert.ok((await titlesFor(tok.classTeacher)).includes('Maths revision'))
  assert.ok(!(await titlesFor(tok.s3)).includes('Maths revision'))
  // the code is only shown to the host
  const seen = (await call('GET', '/api/conferences', null, tok.s1)).body.find((c) => c.title === 'Maths revision')
  assert.equal(seen.joinCode, undefined)
  assert.equal((await call('GET', `/api/conferences/${r.body._id}`, null, tok.s3)).status, 404)
  assert.equal((await create(tok.teacher, { type: 'classes', classIds: [] })).status, 400)
})

test('invite-only: joining with the code adds you; a new code stops the old one', async () => {
  const r = await create(tok.teacher, { type: 'invite' }, { title: 'Project team' })
  const code = r.body.joinCode
  assert.ok(!(await titlesFor(tok.s3)).includes('Project team'))
  assert.equal((await call('POST', '/api/conferences/join', { code: 'nope' }, tok.s3)).status, 400)
  assert.equal((await call('POST', '/api/conferences/join', { code: 'AAAA-AAAA' }, tok.s3)).status, 404)
  const j = await call('POST', '/api/conferences/join', { code: code.toLowerCase().replace('-', ' ') }, tok.s3)
  assert.equal(j.status, 200)
  assert.equal(j.body.title, 'Project team')
  assert.ok((await titlesFor(tok.s3)).includes('Project team'))
  assert.ok(!(await titlesFor(tok.s2)).includes('Project team'))

  assert.equal((await call('POST', `/api/conferences/${r.body._id}/code`, null, tok.s3)).status, 403)
  const fresh = await call('POST', `/api/conferences/${r.body._id}/code`, null, tok.teacher)
  assert.notEqual(fresh.body.joinCode, code)
  assert.equal((await call('POST', '/api/conferences/join', { code }, tok.s2)).status, 404)
  assert.equal((await call('POST', '/api/conferences/join', { code: fresh.body.joinCode }, tok.s2)).status, 200)
})

test('scheduled conferences wait for the host; ending closes it for everyone', async () => {
  const at = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString()
  const r = await create(tok.teacher, { type: 'students' }, { title: 'Assembly', startsAt: at })
  assert.equal(r.body.status, 'scheduled')
  const conf = await Conference.findById(r.body._id)
  const student = await C.whoIs({ kind: 'student', id: (await Student.findOne({ username: 'S-3' }))._id })
  assert.equal(C.joinState(conf, student).ok, false)
  assert.match(C.joinState(conf, student).reason, /hasn’t started/)

  assert.equal((await call('POST', `/api/conferences/${r.body._id}/start`, null, tok.s3)).status, 403)
  assert.equal((await call('POST', `/api/conferences/${r.body._id}/start`, null, tok.teacher)).body.status, 'live')
  assert.equal(C.joinState(await Conference.findById(r.body._id), student).ok, true)

  assert.equal((await call('POST', `/api/conferences/${r.body._id}/end`, null, tok.s3)).status, 403)
  const ended = await call('POST', `/api/conferences/${r.body._id}/end`, null, tok.teacher)
  assert.equal(ended.body.status, 'ended')
  assert.ok(!(await titlesFor(tok.s3)).includes('Assembly'))
  assert.equal((await Conference.findById(r.body._id).lean()).joinCode, undefined)
  assert.equal(C.joinState(await Conference.findById(r.body._id), student).ok, false)
})

test('management can end anyone’s conference; old ones time out', async () => {
  const r = await create(tok.teacher, { type: 'everyone' }, { title: 'Open forum' })
  assert.ok((await titlesFor(tok.library)).includes('Open forum'))
  assert.equal((await call('POST', `/api/conferences/${r.body._id}/end`, null, tok.library)).status, 403)
  assert.equal((await call('POST', `/api/conferences/${r.body._id}/end`, null, tok.management)).status, 200)

  const old = await Conference.create({ title: 'Forgotten', status: 'live', startedAt: new Date(Date.now() - C.MAX_LIVE_MS - 1000), audience: { type: 'everyone' } })
  assert.equal(C.isOver(old), true)
  assert.ok(!(await titlesFor(tok.s1)).includes('Forgotten'))
})
