/**
 * houseOps.js — /api/admin/house-ops/*
 *
 * Day-to-day tools for house staff. Who can do what:
 *   housemaster (portal house, own house)   — everything for their own house
 *   senior house staff / management          — everything, every house
 *   domestic                                 — read: logbooks, summaries, students
 *                                              (not pastoral notes); comment/acknowledge logs
 *
 * GET    /summary                                  per-house roll-up (absences, exeats, merits, logbook)
 * GET    /logs?houseId=&kind=&referral=            logbook entries this account may see
 * POST   /logs/:logId/ack                          acknowledge an entry (senior / domestic / management)
 * POST   /logs/:logId/comments                     comment on an entry
 * DELETE /logs/:logId                              author (or senior) removes an entry
 *
 * GET    /:houseId/students/:studentId             profile sheet
 * POST   /:houseId/students/:studentId/notes       pastoral note
 * DELETE /:houseId/notes/:noteId
 * GET    /:houseId/rollcall?date=&session=         sheet (pre-filled when not yet taken)
 * PUT    /:houseId/rollcall                        save { date, session, entries[] }
 * GET    /:houseId/rollcall/history?days=
 * GET    /:houseId/exeats?status=
 * PATCH  /:houseId/exeats/:exeatId                 { action: approve|decline|out|returned, note }
 * GET    /:houseId/merits                          entries + leaderboard
 * POST   /:houseId/merits                          { studentId, points, reason, countsForHouse }
 * DELETE /:houseId/merits/:meritId
 * GET    /:houseId/notices · POST · DELETE /:houseId/notices/:noticeId
 * GET    /:houseId/dorms                           { dorms, allocations, prefects }
 * PUT    /:houseId/dorms                           { dorms: [{ _id?, name, capacity }] }
 * PUT    /:houseId/allocations                     { studentId, dormId|null, bed }
 * PUT    /:houseId/prefects                        { prefects: [{ studentId, role }] }
 * POST   /:houseId/logs                            file a logbook entry
 */

const express  = require('express')
const mongoose = require('mongoose')
const {
  AchiHouse, Student, Achievement, Report,
  Exeat, RollCall, PastoralNote, MeritEntry, HouseNotice, HouseLog,
} = require('../schema')
const { requireAdminPortal } = require('../middleware/adminAuth')
const { emitToUser } = require('../socket')

const router = express.Router()
const staff  = requireAdminPortal('house', 'domestic')

// Every route needs a house, domestic or management account; load it first
// so router.param below can check access.
router.use(staff)

// ── Access helpers ────────────────────────────────────────────────────────────
const same = (a, b) => a != null && b != null && String(a) === String(b)
const isSenior = (a) => a.portal === 'management' || (a.portal === 'house' && a.scope?.level === 'senior')
const canManage = (a, houseId) => isSenior(a) || (a.portal === 'house' && same(a.scope?.house, houseId))
const canView = (a, houseId) => canManage(a, houseId) || a.portal === 'domestic'
const who = (a) => a.displayName || a.username || 'House office'
const isId = (v) => mongoose.isValidObjectId(v)
const text = (v) => (typeof v === 'string' ? v.trim() : '')
const dayStr = (d = new Date()) => new Date(d).toISOString().slice(0, 10)
const DAY = 864e5

const STUDENT_FIELDS = 'firstName lastName studentId classLevel program gender passportPhoto avatar status campus'
const studentCard = (s) => s && ({
  _id: s._id,
  name: `${s.firstName} ${s.lastName}`,
  studentId: s.studentId || null,
  classLevel: s.classLevel || null,
  program: s.program || null,
  photo: s.passportPhoto || s.avatar || null,
})

function fail(res, err) {
  console.error(err)
  res.status(500).json({ error: 'Server error' })
}

// Houses this account may look at (null = all)
function visibleHouseIds(a) {
  if (isSenior(a) || a.portal === 'domestic') return null
  return a.scope?.house && isId(a.scope.house) ? [String(a.scope.house)] : []
}

// Load :houseId and check the account may view it. req.canManage says whether it may change it.
router.param('houseId', async (req, res, next, houseId) => {
  try {
    if (!isId(houseId)) return res.status(404).json({ error: 'House not found' })
    if (!canView(req.adminUser, houseId)) return res.status(403).json({ error: 'You can only work with your own house' })
    const house = await AchiHouse.findById(houseId)
    if (!house) return res.status(404).json({ error: 'House not found' })
    req.house = house
    req.canManage = canManage(req.adminUser, houseId)
    next()
  } catch (err) { fail(res, err) }
})

const manage = (req, res, next) => (req.canManage ? next() : res.status(403).json({ error: 'Only this house’s staff can do that' }))
const inHouse = (house, studentId) => (house.students || []).some((s) => same(s, studentId))

// ── Summary across houses ─────────────────────────────────────────────────────
router.get('/summary', async (req, res) => {
  try {
    const ids = visibleHouseIds(req.adminUser)
    const houses = await AchiHouse.find(ids ? { _id: { $in: ids } } : {}).select('name type gender points students').lean()
    const hIds = houses.map((h) => h._id)
    const weekAgo = new Date(Date.now() - 7 * DAY)
    const [exeats, rolls, merits, logs] = await Promise.all([
      Exeat.find({ house: { $in: hIds }, status: { $in: ['pending', 'approved', 'out'] } }).lean(),
      RollCall.find({ house: { $in: hIds }, date: { $gte: dayStr(weekAgo) } }).lean(),
      MeritEntry.find({ house: { $in: hIds }, date: { $gte: weekAgo } }).lean(),
      HouseLog.find({ house: { $in: hIds }, $or: [{ date: { $gte: weekAgo } }, { 'referral.status': 'proposed' }] }).lean(),
    ])
    const now = Date.now()
    const today = dayStr()
    const by = (list, h) => list.filter((x) => same(x.house, h._id))
    const result = houses.map((h) => {
      const hr = by(rolls, h).sort((a, b) => (a.date + a.session < b.date + b.session ? 1 : -1))
      const latest = hr[0]
      const count = (r, st) => (r?.entries || []).filter((e) => e.status === st).length
      const he = by(exeats, h)
      const hm = by(merits, h)
      const hl = by(logs, h)
      return {
        _id: h._id,
        name: h.name,
        type: h.type,
        gender: h.gender,
        points: h.points || 0,
        students: (h.students || []).length,
        latestRollCall: latest ? { date: latest.date, session: latest.session, absent: count(latest, 'absent'), sick: count(latest, 'sick'), takenByName: latest.takenByName } : null,
        rollCallToday: hr.some((r) => r.date === today),
        absencesThisWeek: hr.reduce((n, r) => n + count(r, 'absent'), 0),
        pendingExeats: he.filter((e) => e.status === 'pending').length,
        outNow: he.filter((e) => e.status === 'out').length,
        overdue: he.filter((e) => e.status === 'out' && new Date(e.to).getTime() < now).length,
        meritsThisWeek: hm.filter((m) => m.points > 0).reduce((n, m) => n + m.points, 0),
        demeritsThisWeek: hm.filter((m) => m.points < 0).reduce((n, m) => n - m.points, 0),
        logsThisWeek: hl.filter((l) => new Date(l.date).getTime() >= weekAgo.getTime()).length,
        unacknowledged: hl.filter((l) => !(l.acks || []).length).length,
        openReferrals: hl.filter((l) => l.referral?.status === 'proposed').length,
      }
    }).sort((a, b) => a.name.localeCompare(b.name))
    res.json({ houses: result })
  } catch (err) { fail(res, err) }
})

// ── Logbook (cross-house reads, acks, comments) ───────────────────────────────
const LOG_KINDS = ['report', 'inspection', 'incident', 'maintenance', 'discipline', 'other']
const SEVERITIES = ['Minor', 'Major', 'Expulsion']

async function serializeLogs(logs, admin) {
  const houseIds = [...new Set(logs.map((l) => String(l.house)))]
  const studentIds = [...new Set(logs.filter((l) => l.student).map((l) => String(l.student)))]
  const [houses, students] = await Promise.all([
    houseIds.length ? AchiHouse.find({ _id: { $in: houseIds } }).select('name').lean() : [],
    studentIds.length ? Student.find({ _id: { $in: studentIds } }).select(STUDENT_FIELDS).lean() : [],
  ])
  return logs.map((l) => ({
    _id: l._id,
    house: { _id: l.house, name: houses.find((h) => same(h._id, l.house))?.name || 'House' },
    kind: l.kind,
    title: l.title,
    body: l.body || '',
    date: l.date,
    photos: l.photos || [],
    student: l.student ? studentCard(students.find((s) => same(s._id, l.student))) || { _id: l.student, name: 'Unknown student' } : null,
    severity: l.severity || null,
    referral: l.referral?.status ? l.referral : null,
    acks: l.acks || [],
    comments: l.comments || [],
    createdBy: l.createdBy,
    createdByName: l.createdByName,
    createdAt: l.createdAt,
    ...(admin ? {
      canDelete: canManage(admin, l.house) && (isSenior(admin) || same(l.createdBy, admin._id)) && l.referral?.status !== 'accepted',
      canAck: (admin.portal !== 'house' || isSenior(admin)) && !(l.acks || []).some((k) => same(k.by, admin._id)),
    } : {}),
  }))
}

router.get('/logs', async (req, res) => {
  try {
    const ids = visibleHouseIds(req.adminUser)
    const q = {}
    if (req.query.houseId) {
      if (!isId(req.query.houseId) || (ids && !ids.includes(String(req.query.houseId)))) return res.status(403).json({ error: 'You can only see your own house’s logbook' })
      q.house = req.query.houseId
    } else if (ids) q.house = { $in: ids }
    if (LOG_KINDS.includes(req.query.kind)) q.kind = req.query.kind
    if (['proposed', 'accepted', 'declined'].includes(req.query.referral)) q['referral.status'] = req.query.referral
    const logs = await HouseLog.find(q).sort({ date: -1, createdAt: -1 }).limit(300).lean()
    res.json({ logs: await serializeLogs(logs, req.adminUser) })
  } catch (err) { fail(res, err) }
})

async function loadLog(req, res) {
  if (!isId(req.params.logId)) { res.status(404).json({ error: 'Entry not found' }); return null }
  const log = await HouseLog.findById(req.params.logId)
  if (!log || !canView(req.adminUser, log.house)) { res.status(404).json({ error: 'Entry not found' }); return null }
  return log
}

router.post('/logs/:logId/ack', async (req, res) => {
  try {
    const log = await loadLog(req, res); if (!log) return
    const a = req.adminUser
    if (a.portal === 'house' && !isSenior(a)) return res.status(403).json({ error: 'The senior housemaster or Domestic office acknowledges entries' })
    if (!(log.acks || []).some((k) => same(k.by, a._id))) {
      log.acks = [...(log.acks || []), { by: a._id, byName: who(a), portal: a.portal === 'house' ? 'senior house' : a.portal, at: new Date() }]
      await log.save()
    }
    const [out] = await serializeLogs([typeof log.toObject === 'function' ? log.toObject() : log], req.adminUser)
    res.json(out)
  } catch (err) { fail(res, err) }
})

router.post('/logs/:logId/comments', async (req, res) => {
  try {
    const log = await loadLog(req, res); if (!log) return
    const t = text(req.body?.text)
    if (!t) return res.status(400).json({ error: 'Write a comment first' })
    if (t.length > 1000) return res.status(400).json({ error: 'Keep comments under 1000 characters' })
    const a = req.adminUser
    log.comments = [...(log.comments || []), { by: a._id, byName: who(a), portal: a.portal === 'house' && isSenior(a) ? 'senior house' : a.portal, text: t, at: new Date() }]
    await log.save()
    const [out] = await serializeLogs([typeof log.toObject === 'function' ? log.toObject() : log], req.adminUser)
    res.status(201).json(out)
  } catch (err) { fail(res, err) }
})

router.delete('/logs/:logId', async (req, res) => {
  try {
    const log = await loadLog(req, res); if (!log) return
    const a = req.adminUser
    if (!canManage(a, log.house) || !(isSenior(a) || same(log.createdBy, a._id))) return res.status(403).json({ error: 'Only the person who filed it (or the senior housemaster) can remove it' })
    if (log.referral?.status === 'accepted') return res.status(409).json({ error: 'Domestic has already opened a case from this entry' })
    await HouseLog.deleteOne({ _id: log._id })
    res.json({ ok: true })
  } catch (err) { fail(res, err) }
})

// ── Student profile sheet + pastoral notes ────────────────────────────────────
router.get('/:houseId/students/:studentId', async (req, res) => {
  try {
    const { studentId } = req.params
    if (!isId(studentId) || !inHouse(req.house, studentId)) return res.status(404).json({ error: 'Student is not in this house' })
    const student = await Student.findById(studentId)
      .select('firstName middleName lastName studentId classLevel program gender dob passportPhoto avatar status campus email guardians hometown homeAddress disability disabilityNote prefectPosition')
      .lean()
    if (!student) return res.status(404).json({ error: 'Student not found' })

    const [achievement, merits, exeats, rolls, notes, reports] = await Promise.all([
      Achievement.findOne({ studentId }).select('disciplinaryCases').lean(),
      MeritEntry.find({ student: studentId }).sort({ date: -1 }).limit(50).lean(),
      Exeat.find({ student: studentId }).sort({ createdAt: -1 }).limit(20).lean(),
      RollCall.find({ house: req.house._id, 'entries.student': studentId }).sort({ date: -1 }).limit(60).lean(),
      req.canManage ? PastoralNote.find({ student: studentId }).sort({ createdAt: -1 }).limit(100).lean() : Promise.resolve(null),
      Report.find({ submitterId: studentId, anonymous: { $ne: true } }).sort({ createdAt: -1 }).limit(10).lean(),
    ])
    const house = req.house
    const alloc = (house.allocations || []).find((x) => same(x.student, studentId))
    const dorm = alloc ? (house.dorms || []).find((d) => same(d._id, alloc.dorm)) : null
    const prefect = (house.prefects || []).find((p) => same(p.student, studentId))
    const attendance = rolls.map((r) => ({ date: r.date, session: r.session, ...(r.entries || []).find((e) => same(e.student, studentId)) }))
      .map(({ student: _s, ...rest }) => rest)
    res.json({
      student,
      house: { _id: house._id, name: house.name },
      dorm: dorm ? { _id: dorm._id, name: dorm.name, bed: alloc.bed || null } : null,
      prefectRole: prefect?.role || null,
      meritTotal: merits.reduce((n, m) => n + (m.points || 0), 0),
      merits,
      exeats,
      attendance,
      attendanceSummary: ['present', 'absent', 'exeat', 'sick', 'excused'].reduce((o, k) => ({ ...o, [k]: attendance.filter((x) => x.status === k).length }), {}),
      dcCases: achievement?.disciplinaryCases || [],
      reports: reports.map((r) => ({ _id: r._id, type: r.type, subject: r.subject, status: r.status, createdAt: r.createdAt })),
      notes: notes && notes.map((n) => ({ ...n, canRemove: isSenior(req.adminUser) || same(n.createdBy, req.adminUser._id) })),  // null when this account may not see pastoral notes
    })
  } catch (err) { fail(res, err) }
})

const NOTE_CATEGORIES = ['welfare', 'health', 'family', 'behaviour', 'academic', 'other']
router.post('/:houseId/students/:studentId/notes', manage, async (req, res) => {
  try {
    const { studentId } = req.params
    if (!isId(studentId) || !inHouse(req.house, studentId)) return res.status(404).json({ error: 'Student is not in this house' })
    const t = text(req.body?.text)
    if (!t) return res.status(400).json({ error: 'Write the note first' })
    if (t.length > 3000) return res.status(400).json({ error: 'Keep notes under 3000 characters' })
    const category = NOTE_CATEGORIES.includes(req.body?.category) ? req.body.category : 'welfare'
    const note = await PastoralNote.create({ student: studentId, house: req.house._id, category, text: t, createdBy: req.adminUser._id, createdByName: who(req.adminUser) })
    res.status(201).json(note)
  } catch (err) { fail(res, err) }
})

router.delete('/:houseId/notes/:noteId', manage, async (req, res) => {
  try {
    if (!isId(req.params.noteId)) return res.status(404).json({ error: 'Note not found' })
    const note = await PastoralNote.findById(req.params.noteId).lean()
    if (!note || !same(note.house, req.house._id)) return res.status(404).json({ error: 'Note not found' })
    if (!isSenior(req.adminUser) && !same(note.createdBy, req.adminUser._id)) return res.status(403).json({ error: 'Only the person who wrote it can remove it' })
    await PastoralNote.deleteOne({ _id: note._id })
    res.json({ ok: true })
  } catch (err) { fail(res, err) }
})

// ── Roll call ─────────────────────────────────────────────────────────────────
const ROLL_STATUSES = ['present', 'absent', 'exeat', 'sick', 'excused']
const SESSIONS = ['morning', 'evening']
const validDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(new Date(d).getTime())

router.get('/:houseId/rollcall', async (req, res) => {
  try {
    const date = validDay(req.query.date) ? req.query.date : dayStr()
    const session = SESSIONS.includes(req.query.session) ? req.query.session : (new Date().getUTCHours() < 12 ? 'morning' : 'evening')
    const ids = (req.house.students || []).map(String)
    const [students, existing, exeats] = await Promise.all([
      Student.find({ _id: { $in: ids } }).select(STUDENT_FIELDS).lean(),
      RollCall.findOne({ house: req.house._id, date, session }).lean(),
      Exeat.find({ house: req.house._id, status: { $in: ['approved', 'out'] }, from: { $lte: new Date(`${date}T23:59:59Z`) }, to: { $gte: new Date(`${date}T00:00:00Z`) } }).lean(),
    ])
    const onExeat = new Set(exeats.map((e) => String(e.student)))
    const entries = students
      .sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`))
      .map((s) => {
        const saved = existing?.entries?.find((e) => same(e.student, s._id))
        return { student: studentCard(s), status: saved?.status || (onExeat.has(String(s._id)) ? 'exeat' : 'present'), note: saved?.note || '', onExeat: onExeat.has(String(s._id)) }
      })
    res.json({ date, session, taken: !!existing, takenByName: existing?.takenByName || null, updatedAt: existing?.updatedAt || null, entries })
  } catch (err) { fail(res, err) }
})

router.put('/:houseId/rollcall', manage, async (req, res) => {
  try {
    const { date, session, entries } = req.body || {}
    if (!validDay(date)) return res.status(400).json({ error: 'Give the date of the roll call' })
    if (date > dayStr(Date.now() + DAY)) return res.status(400).json({ error: 'A roll call can’t be in the future' })
    if (!SESSIONS.includes(session)) return res.status(400).json({ error: 'Choose morning or evening' })
    if (!Array.isArray(entries) || !entries.length) return res.status(400).json({ error: 'Mark at least one student' })
    const seen = new Set()
    const clean = []
    for (const e of entries) {
      if (!isId(e?.studentId) || !inHouse(req.house, e.studentId)) return res.status(400).json({ error: 'Every student must belong to this house' })
      if (!ROLL_STATUSES.includes(e.status)) return res.status(400).json({ error: `Unknown status “${e?.status}”` })
      if (seen.has(String(e.studentId))) continue
      seen.add(String(e.studentId))
      clean.push({ student: e.studentId, status: e.status, note: text(e.note).slice(0, 200) || undefined })
    }
    const doc = await RollCall.findOneAndUpdate(
      { house: req.house._id, date, session },
      { $set: { entries: clean, takenBy: req.adminUser._id, takenByName: who(req.adminUser) } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean()
    const counts = ROLL_STATUSES.reduce((o, k) => ({ ...o, [k]: clean.filter((x) => x.status === k).length }), {})
    res.json({ date, session, counts, takenByName: doc?.takenByName, updatedAt: doc?.updatedAt })
  } catch (err) { fail(res, err) }
})

router.get('/:houseId/rollcall/history', async (req, res) => {
  try {
    const days = Math.min(90, Math.max(1, parseInt(req.query.days, 10) || 14))
    const rolls = await RollCall.find({ house: req.house._id, date: { $gte: dayStr(Date.now() - days * DAY) } }).sort({ date: -1 }).lean()
    const absentIds = [...new Set(rolls.flatMap((r) => (r.entries || []).filter((e) => e.status === 'absent').map((e) => String(e.student))))]
    const students = absentIds.length ? await Student.find({ _id: { $in: absentIds } }).select(STUDENT_FIELDS).lean() : []
    res.json({
      history: rolls
        .sort((a, b) => (a.date + a.session < b.date + b.session ? 1 : -1))
        .map((r) => ({
          date: r.date,
          session: r.session,
          takenByName: r.takenByName,
          counts: ROLL_STATUSES.reduce((o, k) => ({ ...o, [k]: (r.entries || []).filter((e) => e.status === k).length }), {}),
          absent: (r.entries || []).filter((e) => e.status === 'absent').map((e) => studentCard(students.find((s) => same(s._id, e.student))) || { _id: e.student, name: 'Unknown' }),
        })),
    })
  } catch (err) { fail(res, err) }
})

// ── Exeats ────────────────────────────────────────────────────────────────────
async function withStudents(list) {
  const ids = [...new Set(list.map((x) => String(x.student)))]
  const students = ids.length ? await Student.find({ _id: { $in: ids } }).select(STUDENT_FIELDS).lean() : []
  return list.map((x) => ({ ...x, student: studentCard(students.find((s) => same(s._id, x.student))) || { _id: x.student, name: 'Unknown student' } }))
}

router.get('/:houseId/exeats', async (req, res) => {
  try {
    const q = { house: req.house._id }
    const s = req.query.status
    if (s === 'active') q.status = { $in: ['pending', 'approved', 'out'] }
    else if (['pending', 'approved', 'declined', 'cancelled', 'out', 'returned'].includes(s)) q.status = s
    const list = await Exeat.find(q).sort({ from: -1 }).limit(300).lean()
    res.json({ exeats: await withStudents(list) })
  } catch (err) { fail(res, err) }
})

const EXEAT_MOVES = {
  approve:  { from: ['pending'], to: 'approved' },
  decline:  { from: ['pending', 'approved'], to: 'declined' },
  out:      { from: ['approved'], to: 'out' },
  returned: { from: ['out'], to: 'returned' },
}
router.patch('/:houseId/exeats/:exeatId', manage, async (req, res) => {
  try {
    if (!isId(req.params.exeatId)) return res.status(404).json({ error: 'Exeat not found' })
    const exeat = await Exeat.findById(req.params.exeatId)
    if (!exeat || !same(exeat.house, req.house._id)) return res.status(404).json({ error: 'Exeat not found' })
    const move = EXEAT_MOVES[req.body?.action]
    if (!move) return res.status(400).json({ error: 'Unknown action' })
    if (!move.from.includes(exeat.status)) return res.status(409).json({ error: `This exeat is already ${exeat.status}` })
    const note = text(req.body?.note).slice(0, 500)
    if (req.body.action === 'decline' && !note) return res.status(400).json({ error: 'Tell the student why it was declined' })
    exeat.status = move.to
    if (req.body.action === 'approve' || req.body.action === 'decline') {
      exeat.decidedBy = req.adminUser._id
      exeat.decidedByName = who(req.adminUser)
      exeat.decidedAt = new Date()
      if (note) exeat.decisionNote = note
    }
    if (req.body.action === 'out') exeat.leftAt = new Date()
    if (req.body.action === 'returned') exeat.returnedAt = new Date()
    await exeat.save()
    const plain = typeof exeat.toObject === 'function' ? exeat.toObject() : { ...exeat }
    emitToUser(String(exeat.student), 'exeat-updated', plain)
    const [out] = await withStudents([plain])
    res.json(out)
  } catch (err) { fail(res, err) }
})

// ── Merits & demerits ─────────────────────────────────────────────────────────
router.get('/:houseId/merits', async (req, res) => {
  try {
    const all = await MeritEntry.find({ house: req.house._id }).sort({ date: -1 }).lean()
    const ids = (req.house.students || []).map(String)
    const students = await Student.find({ _id: { $in: ids } }).select(STUDENT_FIELDS).lean()
    const totals = new Map(ids.map((id) => [id, { merits: 0, demerits: 0 }]))
    all.forEach((m) => {
      const t = totals.get(String(m.student)); if (!t) return
      if (m.points > 0) t.merits += m.points; else t.demerits -= m.points
    })
    const leaderboard = students.map((s) => {
      const t = totals.get(String(s._id)) || { merits: 0, demerits: 0 }
      return { student: studentCard(s), merits: t.merits, demerits: t.demerits, net: t.merits - t.demerits }
    }).sort((a, b) => b.net - a.net || a.student.name.localeCompare(b.student.name))
    const a = req.adminUser
    const entries = (await withStudents(all.slice(0, 200))).map((m) => ({ ...m, canRemove: req.canManage && (isSenior(a) || same(m.awardedBy, a._id)) }))
    res.json({ entries, leaderboard })
  } catch (err) { fail(res, err) }
})

router.post('/:houseId/merits', manage, async (req, res) => {
  try {
    const { studentId } = req.body || {}
    const points = Number(req.body?.points)
    const reason = text(req.body?.reason)
    if (!isId(studentId) || !inHouse(req.house, studentId)) return res.status(400).json({ error: 'Choose a student from this house' })
    if (!Number.isInteger(points) || points === 0 || Math.abs(points) > 50) return res.status(400).json({ error: 'Points must be a whole number from -50 to 50, not 0' })
    if (!reason) return res.status(400).json({ error: 'Give a reason' })
    if (reason.length > 300) return res.status(400).json({ error: 'Keep the reason under 300 characters' })
    const countsForHouse = !!req.body?.countsForHouse
    const entry = await MeritEntry.create({ student: studentId, house: req.house._id, points, reason, countsForHouse, awardedBy: req.adminUser._id, awardedByName: who(req.adminUser), date: new Date() })
    if (countsForHouse) await AchiHouse.updateOne({ _id: req.house._id }, { $inc: { points } })
    const plain = typeof entry.toObject === 'function' ? entry.toObject() : { ...entry }
    emitToUser(String(studentId), 'merit-awarded', plain)
    const [out] = await withStudents([plain])
    res.status(201).json(out)
  } catch (err) { fail(res, err) }
})

router.delete('/:houseId/merits/:meritId', manage, async (req, res) => {
  try {
    if (!isId(req.params.meritId)) return res.status(404).json({ error: 'Entry not found' })
    const m = await MeritEntry.findById(req.params.meritId).lean()
    if (!m || !same(m.house, req.house._id)) return res.status(404).json({ error: 'Entry not found' })
    if (!isSenior(req.adminUser) && !same(m.awardedBy, req.adminUser._id)) return res.status(403).json({ error: 'Only the person who gave it can take it back' })
    await MeritEntry.deleteOne({ _id: m._id })
    if (m.countsForHouse) await AchiHouse.updateOne({ _id: req.house._id }, { $inc: { points: -m.points } })
    res.json({ ok: true })
  } catch (err) { fail(res, err) }
})

// ── Notices ───────────────────────────────────────────────────────────────────
router.get('/:houseId/notices', async (req, res) => {
  try {
    const notices = await HouseNotice.find({ house: req.house._id }).sort({ createdAt: -1 }).limit(100).lean()
    res.json({ notices })
  } catch (err) { fail(res, err) }
})

router.post('/:houseId/notices', manage, async (req, res) => {
  try {
    const title = text(req.body?.title)
    const body = text(req.body?.body)
    if (!title || !body) return res.status(400).json({ error: 'Give the notice a title and a message' })
    if (title.length > 120) return res.status(400).json({ error: 'Keep the title under 120 characters' })
    if (body.length > 2000) return res.status(400).json({ error: 'Keep the message under 2000 characters' })
    const priority = req.body?.priority === 'urgent' ? 'urgent' : 'normal'
    const notice = await HouseNotice.create({ house: req.house._id, title, body, priority, createdBy: req.adminUser._id, createdByName: who(req.adminUser) })
    const plain = typeof notice.toObject === 'function' ? notice.toObject() : { ...notice }
    const payload = { ...plain, houseName: req.house.name };
    (req.house.students || []).forEach((s) => emitToUser(String(s), 'house-notice', payload))
    res.status(201).json(plain)
  } catch (err) { fail(res, err) }
})

router.delete('/:houseId/notices/:noticeId', manage, async (req, res) => {
  try {
    if (!isId(req.params.noticeId)) return res.status(404).json({ error: 'Notice not found' })
    const n = await HouseNotice.findById(req.params.noticeId).lean()
    if (!n || !same(n.house, req.house._id)) return res.status(404).json({ error: 'Notice not found' })
    await HouseNotice.deleteOne({ _id: n._id })
    res.json({ ok: true })
  } catch (err) { fail(res, err) }
})

// ── Dorms, beds and prefects ──────────────────────────────────────────────────
async function dormView(house) {
  const ids = (house.students || []).map(String)
  const students = await Student.find({ _id: { $in: ids } }).select(STUDENT_FIELDS).lean()
  const card = (id) => studentCard(students.find((s) => same(s._id, id))) || { _id: id, name: 'Unknown student' }
  const allocations = (house.allocations || []).filter((a) => ids.includes(String(a.student)))
  return {
    dorms: (house.dorms || []).map((d) => ({ _id: d._id, name: d.name, capacity: d.capacity || 0, occupied: allocations.filter((a) => same(a.dorm, d._id)).length })),
    allocations: allocations.map((a) => ({ student: card(a.student), dorm: a.dorm, bed: a.bed || '' })),
    prefects: (house.prefects || []).filter((p) => ids.includes(String(p.student))).map((p) => ({ student: card(p.student), role: p.role })),
    unallocated: students.filter((s) => !allocations.some((a) => same(a.student, s._id))).map(studentCard),
  }
}

router.get('/:houseId/dorms', async (req, res) => {
  try { res.json(await dormView(req.house)) } catch (err) { fail(res, err) }
})

router.put('/:houseId/dorms', manage, async (req, res) => {
  try {
    const list = req.body?.dorms
    if (!Array.isArray(list) || list.length > 60) return res.status(400).json({ error: 'Send the list of dormitories' })
    const names = new Set()
    const next = []
    for (const d of list) {
      const name = text(d?.name)
      const capacity = Number(d?.capacity) || 0
      if (!name) return res.status(400).json({ error: 'Every dormitory needs a name' })
      if (name.length > 60) return res.status(400).json({ error: 'Keep dormitory names short' })
      if (names.has(name.toLowerCase())) return res.status(400).json({ error: `“${name}” is listed twice` })
      if (!Number.isInteger(capacity) || capacity < 0 || capacity > 500) return res.status(400).json({ error: 'Capacity must be a whole number' })
      names.add(name.toLowerCase())
      const existing = d._id && (req.house.dorms || []).find((x) => same(x._id, d._id))
      next.push(existing ? { _id: existing._id, name, capacity } : { _id: new mongoose.Types.ObjectId(), name, capacity })
    }
    const keep = new Set(next.map((d) => String(d._id)))
    req.house.dorms = next
    // Students in a dorm that was removed lose their bed
    req.house.allocations = (req.house.allocations || []).filter((a) => a.dorm && keep.has(String(a.dorm)))
    await req.house.save()
    res.json(await dormView(req.house))
  } catch (err) { fail(res, err) }
})

router.put('/:houseId/allocations', manage, async (req, res) => {
  try {
    const { studentId, dormId } = req.body || {}
    const bed = text(req.body?.bed).slice(0, 20)
    if (!isId(studentId) || !inHouse(req.house, studentId)) return res.status(400).json({ error: 'Choose a student from this house' })
    const rest = (req.house.allocations || []).filter((a) => !same(a.student, studentId))
    if (dormId) {
      const dorm = (req.house.dorms || []).find((d) => same(d._id, dormId))
      if (!dorm) return res.status(400).json({ error: 'That dormitory doesn’t exist' })
      const inDorm = rest.filter((a) => same(a.dorm, dorm._id))
      if (dorm.capacity && inDorm.length >= dorm.capacity) return res.status(409).json({ error: `${dorm.name} is full (${dorm.capacity} beds)` })
      if (bed && inDorm.some((a) => (a.bed || '').toLowerCase() === bed.toLowerCase())) return res.status(409).json({ error: `Bed ${bed} in ${dorm.name} is already taken` })
      rest.push({ student: studentId, dorm: dorm._id, bed: bed || undefined })
    }
    req.house.allocations = rest
    await req.house.save()
    res.json(await dormView(req.house))
  } catch (err) { fail(res, err) }
})

router.put('/:houseId/prefects', manage, async (req, res) => {
  try {
    const list = req.body?.prefects
    if (!Array.isArray(list) || list.length > 40) return res.status(400).json({ error: 'Send the list of prefects' })
    const next = []
    for (const p of list) {
      const role = text(p?.role)
      if (!isId(p?.studentId) || !inHouse(req.house, p.studentId)) return res.status(400).json({ error: 'Prefects must be students of this house' })
      if (!role || role.length > 60) return res.status(400).json({ error: 'Give each prefect a role' })
      if (next.some((x) => same(x.student, p.studentId) && x.role.toLowerCase() === role.toLowerCase())) continue
      next.push({ student: p.studentId, role })
    }
    req.house.prefects = next
    await req.house.save()
    res.json(await dormView(req.house))
  } catch (err) { fail(res, err) }
})

// ── File a logbook entry ──────────────────────────────────────────────────────
router.post('/:houseId/logs', manage, async (req, res) => {
  try {
    const b = req.body || {}
    const kind = b.kind
    const title = text(b.title)
    const body = text(b.body)
    if (!LOG_KINDS.includes(kind)) return res.status(400).json({ error: 'Choose what kind of record this is' })
    if (!title) return res.status(400).json({ error: 'Give the record a title' })
    if (title.length > 150) return res.status(400).json({ error: 'Keep the title under 150 characters' })
    if (body.length > 5000) return res.status(400).json({ error: 'Keep the details under 5000 characters' })
    const date = b.date ? new Date(b.date) : new Date()
    if (Number.isNaN(date.getTime())) return res.status(400).json({ error: 'The date is not valid' })
    if (date.getTime() > Date.now() + DAY) return res.status(400).json({ error: 'The date can’t be in the future' })
    const photos = Array.isArray(b.photos) ? b.photos.filter((u) => typeof u === 'string' && u.trim()).slice(0, 6) : []
    const doc = { house: req.house._id, kind, title, body: body || undefined, date, photos, createdBy: req.adminUser._id, createdByName: who(req.adminUser) }
    if (kind === 'discipline') {
      if (!isId(b.studentId) || !inHouse(req.house, b.studentId)) return res.status(400).json({ error: 'Choose the student this is about' })
      if (!SEVERITIES.includes(b.severity)) return res.status(400).json({ error: 'Choose how serious it is' })
      if (!body) return res.status(400).json({ error: 'Describe what happened for the Domestic office' })
      doc.student = b.studentId
      doc.severity = b.severity
      doc.referral = { status: 'proposed' }
    }
    const log = await HouseLog.create(doc)
    const [out] = await serializeLogs([typeof log.toObject === 'function' ? log.toObject() : log], req.adminUser)
    res.status(201).json(out)
  } catch (err) { fail(res, err) }
})

module.exports = router
module.exports.serializeLogs = serializeLogs
