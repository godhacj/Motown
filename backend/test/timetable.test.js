// HOD Timetable Builder: period rules, clash checks, drafts and publishing.
// Run: npm test
const { test, before, after } = require('node:test')
const assert   = require('node:assert/strict')
const mongoose = require('mongoose')
const express  = require('express')
const { MongoMemoryServer } = require('mongodb-memory-server')

const { Teacher, Subject, AchiClass, Timetable } = require('../schema')
const { signToken, authenticate } = require('../middleware/auth')
const TT = require('../utils/timetable')

let mongod, server, base
let hod, assistant, plain, otherHod, maths, english, art
let sci1, sci2, arts1, mathsSubj, engSubj

before(async () => {
  mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri())
  await Timetable.syncIndexes()

  const app = express()
  app.use(express.json())
  app.use(authenticate)
  app.use('/api/portal', require('../routes/teacherPortal'))
  app.use('/api/teachers', require('../routes/teachers'))
  app.use('/api/classes', require('../routes/classes'))
  await new Promise((r) => { server = app.listen(0, r) })
  base = `http://127.0.0.1:${server.address().port}`

  mathsSubj = await Subject.create({ name: 'Mathematics', code: 'MATH', departments: [] })
  engSubj   = await Subject.create({ name: 'English Language', code: 'ENG', departments: [] })
  await Subject.create({ name: 'Physics', code: 'PHY', departments: ['General Science'] })
  await Subject.create({ name: 'Literature', code: 'LIT', departments: ['General Arts'] })

  const mk = (o) => Teacher.create({ username: o.firstName.toLowerCase(), password: 'x', status: 'Active', ...o })
  hod       = await mk({ firstName: 'Hana', lastName: 'Hod', role: 'hod', department: 'General Science' })
  assistant = await mk({ firstName: 'Asa', lastName: 'Assist', role: 'hod_assistant', department: 'General Science' })
  plain     = await mk({ firstName: 'Pat', lastName: 'Plain', role: 'teacher', department: 'General Science' })
  otherHod  = await mk({ firstName: 'Ola', lastName: 'Other', role: 'hod', department: 'General Arts' })
  maths     = await mk({ firstName: 'Mo', lastName: 'Maths', role: 'teacher', department: 'General Science', subject: mathsSubj._id })
  english   = await mk({ firstName: 'Ena', lastName: 'English', role: 'teacher', department: 'General Arts', subject: engSubj._id })
  art       = await mk({ firstName: 'Ari', lastName: 'Art', role: 'teacher', department: 'Visual Arts' })

  sci1  = await AchiClass.create({ name: 'SHS 1 General Science 1', department: 'General Science', yearGroup: 'SHS 1' })
  sci2  = await AchiClass.create({ name: 'SHS 1 General Science 2', department: 'General Science', yearGroup: 'SHS 1' })
  arts1 = await AchiClass.create({ name: 'SHS 1 General Arts 1', department: 'General Arts', yearGroup: 'SHS 1' })
})

after(async () => {
  server?.close()
  await mongoose.disconnect()
  await mongod?.stop()
})

const tok = (t) => signToken('teacher', t)
async function call(method, path, body, who) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(who ? { Authorization: `Bearer ${tok(who)}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: res.status, body: await res.json().catch(() => ({})) }
}
const save = (who, cls, body) => call('PUT', `/api/portal/hod/${who._id}/timetable/${cls._id}`, { term: 'Term 1', slots: TT.DEFAULT_SLOTS, ...body }, who)

// ── Rules (no database) ──────────────────────────────────────────────────────

test('slots: sorted, checked for overlaps and need a lesson', () => {
  const ok = TT.normaliseSlots([{ start: '09:00', end: '09:40' }, { start: '08:00', end: '08:40', kind: 'break', label: 'Assembly' }])
  assert.deepEqual(ok.slots.map((s) => s.start), ['08:00', '09:00'])
  assert.equal(ok.slots[1].kind, 'lesson')
  assert.match(TT.normaliseSlots([{ start: '08:00', end: '09:00' }, { start: '08:30', end: '09:30' }]).error, /overlaps/)
  assert.match(TT.normaliseSlots([{ start: '09:00', end: '08:00' }]).error, /end after/)
  assert.match(TT.normaliseSlots([{ start: '8:00', end: '09:00' }]).error, /HH:MM/)
  assert.match(TT.normaliseSlots([{ start: '08:00', end: '09:00', kind: 'break' }]).error, /lesson/)
  assert.match(TT.normaliseSlots([]).error, /at least one/)
})

test('periods: must sit in a lesson slot, once each; empty cells dropped', () => {
  const slots = TT.DEFAULT_SLOTS
  const id = new mongoose.Types.ObjectId().toString()
  const r = TT.normalisePeriods([
    { day: 'Mon', startTime: '07:30', subjectId: id },
    { day: 'Mon', startTime: '08:10' },
    { day: 'Tue', startTime: '07:30', label: 'Assembly' },
  ], slots)
  assert.equal(r.periods.length, 2)
  assert.equal(r.periods[0].endTime, '08:10')
  assert.equal(r.periods[0].subject, id)
  assert.match(TT.normalisePeriods([{ day: 'Mon', startTime: '10:10', label: 'x' }], slots).error, /not a lesson/)
  assert.match(TT.normalisePeriods([{ day: 'Sat', startTime: '07:30', label: 'x' }], slots).error, /Unknown day/)
  assert.match(TT.normalisePeriods([{ day: 'Mon', startTime: '07:30', label: 'a' }, { day: 'Mon', startTime: '07:30', label: 'b' }], slots).error, /twice/)
  assert.match(TT.normalisePeriods([{ day: 'Mon', startTime: '07:30', teacher: 'nope' }], slots).error, /unknown teacher/)
})

test('slotsFor: older timetables get their structure from their periods', () => {
  const s = TT.slotsFor({ periods: [
    { day: 'Mon', startTime: '08:15', endTime: '09:00' },
    { day: 'Mon', startTime: '07:30', endTime: '08:15' },
    { day: 'Tue', startTime: '09:15', endTime: '10:00' },
  ] })
  assert.deepEqual(s.map((x) => `${x.kind}:${x.start}-${x.end}`), ['lesson:07:30-08:15', 'lesson:08:15-09:00', 'break:09:00-09:15', 'lesson:09:15-10:00'])
  assert.equal(TT.slotsFor({ periods: [] }).length, TT.DEFAULT_SLOTS.length)
})

test('clashes: same teacher, same day, overlapping times, another class', () => {
  const t = 'a'.repeat(24)
  const mine = [{ day: 'Mon', startTime: '08:00', endTime: '08:40', teacher: t }, { day: 'Tue', startTime: '08:00', endTime: '08:40', teacher: t }]
  const others = [{ className: 'Other', periods: [{ day: 'Mon', startTime: '08:30', endTime: '09:10', teacher: t }, { day: 'Tue', startTime: '08:40', endTime: '09:20', teacher: t }] }]
  const c = TT.findClashes(mine, others)
  assert.equal(c.length, 1)
  assert.equal(c[0].day, 'Mon')
  assert.equal(c[0].className, 'Other')
})

// ── Routes ───────────────────────────────────────────────────────────────────

test('only HODs and assistants of the class department can use the builder', async () => {
  assert.equal((await call('GET', `/api/portal/hod/${plain._id}/timetable/${sci1._id}?term=Term+1`, null, plain)).status, 403)
  assert.equal((await call('GET', `/api/portal/hod/${otherHod._id}/timetable/${sci1._id}?term=Term+1`, null, otherHod)).status, 403)
  // someone else's id in the URL is refused before anything else
  assert.equal((await call('GET', `/api/portal/hod/${hod._id}/timetable/${sci1._id}`, null, plain)).status, 403)
  const r = await call('GET', `/api/portal/hod/${assistant._id}/timetable/${sci1._id}?term=Term+1`, null, assistant)
  assert.equal(r.status, 200)
  assert.equal(r.body.exists, false)
  assert.equal(r.body.slots.length, TT.DEFAULT_SLOTS.length)
})

test('subjects: department ones plus core; teachers: department or everyone', async () => {
  const subs = await call('GET', `/api/portal/hod/${hod._id}/subjects`, null, hod)
  assert.deepEqual(subs.body.map((s) => s.code).sort(), ['ENG', 'MATH', 'PHY'])
  const dept = await call('GET', `/api/portal/hod/${hod._id}/teachers`, null, hod)
  assert.ok(dept.body.every((t) => t.department === 'General Science'))
  const all = await call('GET', `/api/portal/hod/${hod._id}/teachers?scope=all`, null, hod)
  assert.ok(all.body.some((t) => String(t._id) === String(english._id)))
  assert.ok(all.body.every((t) => t.password === undefined))
})

test('save a draft: subject fills from the teacher; drafts stay off schedules', async () => {
  const r = await save(hod, sci1, { periods: [
    { day: 'Mon', startTime: '07:30', teacher: String(maths._id) },
    { day: 'Mon', startTime: '08:10', label: 'Assembly' },
    { day: 'Tue', startTime: '07:30', subject: String(engSubj._id), teacher: String(english._id) },
  ] })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.equal(r.body.published, false)
  const mon = r.body.periods.find((p) => p.day === 'Mon' && p.startTime === '07:30')
  assert.equal(mon.subject.name, 'Mathematics')
  assert.equal(mon.endTime, '08:10')

  const sched = await call('GET', `/api/portal/teacher/${maths._id}/schedule?term=Term+1`, null, maths)
  assert.deepEqual(sched.body.schedule, {})
  const sched2 = await call('GET', `/api/teachers/${maths._id}/schedule?term=Term+1`, null, maths)
  assert.equal(sched2.body.schedule.Mon.length, 0)
})

test('bad input is refused with a reason', async () => {
  assert.match((await save(hod, sci1, { term: 'Term 9' })).body.error, /Term 1/)
  assert.match((await save(hod, sci1, { periods: [{ day: 'Mon', startTime: '10:10', label: 'x' }] })).body.error, /not a lesson/)
  const ghost = new mongoose.Types.ObjectId().toString()
  const r = await save(hod, sci1, { periods: [{ day: 'Mon', startTime: '07:30', teacher: ghost }] })
  assert.equal(r.status, 400)
  assert.match(r.body.error, /no longer exists/)
})

test('a teacher booked in another class clashes: 409, unless a draft allows it; publishing never does', async () => {
  const period = [{ day: 'Mon', startTime: '07:30', teacher: String(maths._id) }]
  const blocked = await save(hod, sci2, { periods: period })
  assert.equal(blocked.status, 409)
  assert.equal(blocked.body.clashes[0].className, 'SHS 1 General Science 1')

  const draft = await save(hod, sci2, { periods: period, allowClashes: true })
  assert.equal(draft.status, 200)
  assert.equal(draft.body.clashes.length, 1)

  const pub = await save(hod, sci2, { periods: period, publish: true, allowClashes: true })
  assert.equal(pub.status, 409)
  assert.match(pub.body.error, /Can't publish/)

  // the busy map shows the booking to the builder of the other class
  const busy = await call('GET', `/api/portal/hod/${hod._id}/busy?term=Term+1&exclude=${sci2._id}`, null, hod)
  assert.equal(busy.body[String(maths._id)][0].className, 'SHS 1 General Science 1')
  // a different term is a different week
  const t2 = await call('PUT', `/api/portal/hod/${hod._id}/timetable/${sci2._id}`, { term: 'Term 2', periods: period }, hod)
  assert.equal(t2.status, 200)
})

test('publish puts it on teachers\' schedules; later drafts keep it published', async () => {
  const periods = [{ day: 'Mon', startTime: '07:30', teacher: String(maths._id) }, { day: 'Wed', startTime: '13:30', teacher: String(maths._id) }]
  await save(hod, sci2, { periods: [] })   // clear the clash first
  const pub = await save(hod, sci1, { periods, publish: true })
  assert.equal(pub.status, 200, JSON.stringify(pub.body))
  assert.equal(pub.body.published, true)
  assert.ok(pub.body.publishedAt)

  const sched = await call('GET', `/api/portal/teacher/${maths._id}/schedule?term=Term+1`, null, maths)
  assert.equal(sched.body.schedule.Mon.length, 1)
  assert.equal(sched.body.schedule.Wed[0].class.name, 'SHS 1 General Science 1')

  const again = await save(hod, sci1, { periods: periods.slice(0, 1) })
  assert.equal(again.body.published, true)
  // clashes saved into a published timetable turn it back into a draft
  const clashing = await save(hod, sci2, { periods: [{ day: 'Mon', startTime: '07:30', teacher: String(art._id) }], publish: true })
  assert.equal(clashing.body.published, true)
  const withClash = await save(hod, sci2, { periods: [{ day: 'Mon', startTime: '07:30', teacher: String(maths._id) }], allowClashes: true })
  assert.equal(withClash.status, 200)
  assert.equal(withClash.body.published, false)

  const off = await save(hod, sci1, { periods, unpublish: true, allowClashes: true })
  assert.equal(off.body.published, false)

  const list = await call('GET', `/api/portal/hod/${hod._id}/timetables?term=Term+1`, null, hod)
  const row = list.body.find((r) => String(r.classId) === String(sci1._id))
  assert.equal(row.filled, 2)
  assert.equal(row.total, 9 * 5)
  assert.equal(row.published, false)
})

test('custom period times are kept, and periods must use them', async () => {
  const slots = [{ start: '08:00', end: '09:00' }, { start: '09:00', end: '09:20', kind: 'break', label: 'Snack' }, { start: '09:20', end: '10:20' }]
  const r = await save(hod, sci2, { slots, periods: [{ day: 'Fri', startTime: '09:20', teacher: String(art._id), label: 'Art club' }] })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.equal(r.body.slots[1].label, 'Snack')
  assert.equal(r.body.periods[0].endTime, '10:20')
  assert.equal(r.body.periods[0].subject, undefined)   // a label keeps it an activity
  const g = await call('GET', `/api/portal/hod/${hod._id}/timetable/${sci2._id}?term=Term+1`, null, hod)
  assert.equal(g.body.slots.length, 3)
})

test('the old class route no longer lets teachers overwrite timetables', async () => {
  const r = await call('PUT', `/api/classes/${arts1._id}/timetable`, { term: 'Term 1', periods: [] }, plain)
  assert.equal(r.status, 403)
})

test('department overview: load from timetables, form classes, timetable status', async () => {
  await AchiClass.updateOne({ _id: sci1._id }, { classTeacher: maths._id })
  await Timetable.deleteMany({})
  const periods = [
    { day: 'Mon', startTime: '07:30', subject: String(mathsSubj._id), teacher: String(maths._id) },
    { day: 'Tue', startTime: '07:30', subject: String(mathsSubj._id), teacher: String(maths._id) },
  ]
  assert.equal((await save(hod, sci1, { periods, publish: true })).status, 200)

  const r = await call('GET', `/api/portal/hod/${hod._id}/department?term=Term+1`, null, hod)
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.equal(r.body.department, 'General Science')
  const names = r.body.teachers.map((t) => t.firstName)
  assert.ok(names.includes('Mo') && !names.includes('Ena'))   // own department only
  const mo = r.body.teachers.find((t) => t.firstName === 'Mo')
  assert.equal(mo.load.periods, 2)
  assert.deepEqual(mo.load.days, { Mon: 1, Tue: 1 })
  assert.deepEqual(mo.load.classes, ['SHS 1 General Science 1'])
  assert.deepEqual(mo.load.subjects, ['Mathematics'])
  assert.deepEqual(mo.formClasses, ['SHS 1 General Science 1'])
  assert.equal(r.body.teachers.find((t) => t.firstName === 'Pat').load.periods, 0)
  assert.equal(r.body.teachers.some((t) => 'password' in t), false)
  const c1 = r.body.classes.find((c) => c.name === 'SHS 1 General Science 1')
  assert.equal(c1.timetable, 'published')
  assert.equal(c1.classTeacher, 'Mo Maths')
  assert.deepEqual(c1.days, { Mon: 1, Tue: 1 })
  assert.deepEqual(c1.subjects, [{ subject: 'Mathematics', teacher: 'Mo Maths', teacherId: String(maths._id), periods: 2, activity: false }])
  assert.ok(c1.updatedAt)
  assert.equal(r.body.classes.find((c) => c.name === 'SHS 1 General Science 2').timetable, 'none')

  assert.equal((await call('GET', `/api/portal/hod/${plain._id}/department`, null, plain)).status, 403)
  assert.equal((await call('GET', `/api/portal/hod/${hod._id}/department`, null, plain)).status, 403)
})
