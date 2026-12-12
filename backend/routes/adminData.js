/**
 * adminData.js — /api/admin/data/*
 *
 * Four data-mode users: student, teacher, infrastructure, record.
 * Each only sees their mode's data.
 *
 * GET  /students          — student list (mode=student; online applicants not yet admitted are left out)
 * GET  /applications      — online applications (?status=Pending|Admitted|Waitlisted|Rejected, ?q=, paging)
 * GET  /applications/:id  — one application in full
 * PATCH /applications/:id — decide: { status, note, classLevel, housingGender }
 * GET  /students/:id      — single student (mode=student)
 * PATCH /students/:id     — update student profile fields (mode=student)
 * GET  /teachers          — teacher list (mode=teacher)
 * GET  /teachers/:id      — single teacher (mode=teacher)
 * PATCH /teachers/:id     — update teacher profile (mode=teacher)
 * GET  /infrastructure    — facility list (mode=infrastructure)
 * POST /infrastructure    — add facility (mode=infrastructure)
 * PATCH /infrastructure/:id — update facility (mode=infrastructure)
 * Lists accept ?q= search and ?page=&limit= (≤100)
 * GET  /records           — approval/record audit log (mode=record)
 * POST /students, /teachers — add one account: { record, username, temporaryPassword }
 * POST /students/import, /teachers/import — { rows: [...] } (≤500, from a CSV):
 *   { created: [{ row, name, username, temporaryPassword }], errors: [{ row, error }] }
 *   Sign-in ID = student / staff ID (assigned when blank); the temporary
 *   password is shown once and must be changed at first sign-in.
 * POST /students/:id/reset-password, /teachers/:id/reset-password
 *   — temporary password, shown once; the person picks a new one at sign-in.
 *     Lists take ?resetRequested=1 and report how many requests are waiting.
 */

const express   = require('express')
const mongoose  = require('mongoose')
const { Student, Teacher, Infrastructure, Approval, AuditLog } = require('../schema')
const { requireAdminPortal, requireAdminAny } = require('../middleware/adminAuth')
const { decide, DecisionError, DECISIONS } = require('../utils/admission')
const { resetToTemporary } = require('../utils/password')
const { createAccount, RowError, MAX_IMPORT } = require('../utils/accounts')

const router = express.Router()

// All routes require data portal (or management)
router.use(requireAdminPortal('data'))


const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// ?q= search over the given fields, ?page=&limit= paging (limit ≤ 100).
async function pagedFind(Model, req, baseFilter, searchFields, sort, select) {
  const filter = { ...baseFilter }
  const q = String(req.query.q || '').trim()
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i')
    filter.$or = searchFields.map((f) => ({ [f]: rx }))
  }
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100)
  const page = Math.max(Number(req.query.page) || 1, 1)
  const [total, items] = await Promise.all([
    Model.countDocuments(filter),
    Model.find(filter).select(select || '').sort(sort).skip((page - 1) * limit).limit(limit).lean(),
  ])
  return { total, page, pages: Math.max(1, Math.ceil(total / limit)), items }
}

// Helper: enforce scope.mode matches expected mode
function requireMode(mode) {
  return (req, res, next) => {
    const u = req.adminUser
    if (u.portal === 'management') return next()
    if (!u.scope || u.scope.mode !== mode) {
      return res.status(403).json({ error: `This account is scoped to mode "${u.scope?.mode}", not "${mode}"` })
    }
    next()
  }
}

// ── Students ──────────────────────────────────────────────────────────────────

router.get('/students', requireMode('student'), async (req, res) => {
  try {
    // Applicants show up here once admitted; until then they're in Applications.
    const filter = { 'admission.status': { $nin: ['Pending', 'Waitlisted', 'Rejected'] } }
    if (req.query.status)  filter.status    = req.query.status
    if (req.query.program) filter.program   = req.query.program
    if (req.query.campus)  filter.campus    = req.query.campus
    if (req.query.class)   filter.classLevel = req.query.class
    if (req.query.resetRequested) filter.passwordResetRequestedAt = { $exists: true }

    const r = await pagedFind(Student, req, filter, ['firstName', 'lastName', 'studentId', 'email', 'indexNumber'], { lastName: 1, firstName: 1 }, '-password -fingerprint -passkeys -tokenVersion')
    const resetRequests = await Student.countDocuments({ passwordResetRequestedAt: { $exists: true } })
    res.json({ ...r, count: r.items.length, students: r.items, resetRequests })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
})

router.get('/students/:id', requireMode('student'), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid student ID' })
    }
    const student = await Student.findById(req.params.id).select('-password -fingerprint -passkeys -tokenVersion').lean()
    if (!student) return res.status(404).json({ error: 'Student not found' })
    res.json(student)
  } catch (err) {
    console.error(err)
    res.status(err.name === 'ValidationError' || err.name === 'CastError' ? 400 : 500).json({ error: err.message })
  }
})

router.patch('/students/:id', requireMode('student'), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid student ID' })
    }
    // Prevent password / auth field overwrite
    const { password, username, role, fingerprint, passkeys, tokenVersion, admission, studentId, mustChangePassword, passwordResetRequestedAt, _id, __v, createdAt, updatedAt, ...safe } = req.body
    const student = await Student.findByIdAndUpdate(
      req.params.id,
      { $set: safe },
      { new: true, runValidators: true }
    ).select('-password -fingerprint -passkeys -tokenVersion').lean()
    if (!student) return res.status(404).json({ error: 'Student not found' })
    res.json(student)
  } catch (err) {
    console.error(err)
    res.status(err.name === 'ValidationError' || err.name === 'CastError' ? 400 : 500).json({ error: err.message })
  }
})

// ── Adding accounts (one, or many from a spreadsheet) ────────────────────────

function audit(req, action, collection, docId, label) {
  const u = req.adminUser
  return AuditLog.create({
    actor: { id: u._id, name: u.displayName || u.username, portal: u.portal },
    action, collection, docId, label,
  }).catch((e) => console.error('audit log failed', e.message))
}

const fullName = (r) => `${r.firstName || ''} ${r.lastName || ''}`.trim()

function addRoutes(path, kind, Model) {
  const canSetRole = (req) => req.adminUser.portal === 'management'

  router.post(`/${path}`, requireMode(kind), async (req, res) => {
    try {
      const r = await createAccount(kind, Model, req.body, { canSetRole: canSetRole(req) })
      await audit(req, 'create', path, String(r.record._id), fullName(r.record))
      res.status(201).json(r)
    } catch (err) {
      if (err instanceof RowError) return res.status(400).json({ error: err.message })
      console.error(err)
      res.status(500).json({ error: 'Server error' })
    }
  })

  // Rows are added one by one, so a bad row doesn't stop the rest; each
  // problem comes back with its row number to fix and import again.
  router.post(`/${path}/import`, requireMode(kind), async (req, res) => {
    const rows = req.body?.rows
    if (!Array.isArray(rows) || !rows.length) return res.status(400).json({ error: 'No rows to import' })
    if (rows.length > MAX_IMPORT) return res.status(400).json({ error: `Import at most ${MAX_IMPORT} rows at a time` })
    const created = []
    const errors = []
    for (let i = 0; i < rows.length; i++) {
      const row = Number(rows[i]?._row) || i + 1
      try {
        const r = await createAccount(kind, Model, rows[i], { canSetRole: canSetRole(req) })
        created.push({ row, _id: r.record._id, name: fullName(r.record), username: r.username, temporaryPassword: r.temporaryPassword })
      } catch (err) {
        if (!(err instanceof RowError)) console.error(err)
        errors.push({ row, name: fullName(rows[i] || {}), error: err instanceof RowError ? err.message : 'Server error' })
      }
    }
    if (created.length) await audit(req, 'account_import', path, null, `${created.length} ${path} added from a spreadsheet`)
    res.json({ created, errors })
  })
}

addRoutes('students', 'student', Student)
addRoutes('teachers', 'teacher', Teacher)

// ── Admissions (online applications) ──────────────────────────────────────────

const APPLICATION_LIST = 'studentId firstName middleName lastName gender dob program campus previousSchool jhsIndex passportPhoto admission house classLevel createdAt'

router.get('/applications', requireMode('student'), async (req, res) => {
  try {
    const filter = { admission: { $exists: true } }
    if (DECISIONS.includes(req.query.status)) filter['admission.status'] = req.query.status
    if (req.query.program) filter.program = req.query.program
    if (req.query.campus)  filter.campus  = req.query.campus
    const [r, grouped] = await Promise.all([
      pagedFind(Student, req, filter, ['firstName', 'lastName', 'studentId', 'jhsIndex', 'previousSchool'], { 'admission.submittedAt': -1 }, APPLICATION_LIST),
      Student.aggregate([{ $match: { admission: { $exists: true } } }, { $group: { _id: '$admission.status', n: { $sum: 1 } } }]),
    ])
    const counts = Object.fromEntries(DECISIONS.map((s) => [s, 0]))
    for (const g of grouped) if (g._id in counts) counts[g._id] = g.n
    res.json({ ...r, count: r.items.length, applications: r.items, counts })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
})

router.get('/applications/:id', requireMode('student'), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid application ID' })
    const s = await Student.findOne({ _id: req.params.id, admission: { $exists: true } }).select('-password -tokenVersion').lean()
    if (!s) return res.status(404).json({ error: 'Application not found' })
    s.passkeyCount = (s.passkeys || []).length
    delete s.passkeys
    res.json(s)
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
})

router.patch('/applications/:id', requireMode('student'), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid application ID' })
    const student = await Student.findOne({ _id: req.params.id, admission: { $exists: true } })
    if (!student) return res.status(404).json({ error: 'Application not found' })
    const who = req.adminUser.displayName || req.adminUser.username || 'Admissions'
    const { assignedHouse } = await decide(student, req.body || {}, who)
    res.json({ application: { _id: student._id, studentId: student.studentId, admission: student.admission, house: student.house, classLevel: student.classLevel, status: student.status }, assignedHouse })
  } catch (err) {
    if (err instanceof DecisionError) return res.status(err.status).json({ error: err.message })
    console.error(err)
    res.status(err.name === 'ValidationError' ? 400 : 500).json({ error: err.message })
  }
})
// Shared by the student and teacher reset routes.
function resetPasswordRoute(Model, collection, label) {
  return async (req, res) => {
    try {
      if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' })
      const r = await resetToTemporary(Model, req.params.id)
      if (!r) return res.status(404).json({ error: `${label} not found` })
      const u = req.adminUser
      await AuditLog.create({
        actor: { id: u._id, name: u.displayName || u.username, portal: u.portal },
        action: 'password_reset', collection, docId: String(r.doc._id),
        label: `${r.doc.firstName || ''} ${r.doc.lastName || ''}`.trim() || r.doc.username,
      }).catch((e) => console.error('audit log failed', e.message))
      res.json({ username: r.doc.username, temporaryPassword: r.password, record: r.doc })
    } catch (err) {
      console.error(err)
      res.status(500).json({ error: 'Server error' })
    }
  }
}

router.post('/students/:id/reset-password', requireMode('student'), resetPasswordRoute(Student, 'students', 'Student'))

// ── Teachers ──────────────────────────────────────────────────────────────────

router.get('/teachers', requireMode('teacher'), async (req, res) => {
  try {
    const filter = {}
    if (req.query.status)     filter.status     = req.query.status
    if (req.query.department) filter.department = req.query.department
    if (req.query.resetRequested) filter.passwordResetRequestedAt = { $exists: true }

    const r = await pagedFind(Teacher, req, filter, ['firstName', 'lastName', 'staffId', 'email', 'position'], { lastName: 1, firstName: 1 }, '-password')
    const resetRequests = await Teacher.countDocuments({ passwordResetRequestedAt: { $exists: true } })
    res.json({ ...r, count: r.items.length, teachers: r.items, resetRequests })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
})

router.get('/teachers/:id', requireMode('teacher'), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid teacher ID' })
    }
    const teacher = await Teacher.findById(req.params.id).select('-password').lean()
    if (!teacher) return res.status(404).json({ error: 'Teacher not found' })
    res.json(teacher)
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
})

router.patch('/teachers/:id', requireMode('teacher'), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid teacher ID' })
    }
    const { password, username, _id, __v, createdAt, updatedAt, role, tokenVersion, mustChangePassword, passwordResetRequestedAt, ...safe } = req.body
    // Portal role (teacher / HOD / HOD assistant) is set by Management, or by
    // the HOD from the Teacher Portal — not by the Data office.
    if (role !== undefined) {
      if (req.adminUser.portal !== 'management') return res.status(403).json({ error: 'Only Management (or the HOD, from the Teacher Portal) can change a teacher’s role' })
      safe.role = role
    }
    const teacher = await Teacher.findByIdAndUpdate(
      req.params.id,
      { $set: safe },
      { new: true, runValidators: true }
    ).select('-password').lean()
    if (!teacher) return res.status(404).json({ error: 'Teacher not found' })
    res.json(teacher)
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
})

router.post('/teachers/:id/reset-password', requireMode('teacher'), resetPasswordRoute(Teacher, 'teachers', 'Teacher'))

// ── Infrastructure ────────────────────────────────────────────────────────────

router.get('/infrastructure', requireMode('infrastructure'), async (req, res) => {
  try {
    const filter = {}
    if (req.query.category)  filter.category  = req.query.category
    if (req.query.condition) filter.condition = req.query.condition

    const r = await pagedFind(Infrastructure, req, filter, ['facilityName', 'location', 'inspectedBy'], { facilityName: 1 })
    res.json({ ...r, count: r.items.length, facilities: r.items })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
})

router.patch('/infrastructure/:id', requireMode('infrastructure'), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid facility ID' })
    }
    const { _id, __v, ...safe } = req.body
    const facility = await Infrastructure.findByIdAndUpdate(
      req.params.id,
      { $set: safe },
      { new: true, runValidators: true }
    ).lean()
    if (!facility) return res.status(404).json({ error: 'Facility not found' })
    res.json(facility)
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
})


// POST /api/admin/data/infrastructure — add a facility
router.post('/infrastructure', requireMode('infrastructure'), async (req, res) => {
  try {
    const { _id, __v, ...data } = req.body
    if (!String(data.facilityName || '').trim()) return res.status(400).json({ error: 'facilityName is required' })
    const facility = await Infrastructure.create(data)
    res.status(201).json(facility)
  } catch (err) {
    console.error(err)
    res.status(err.name === 'ValidationError' ? 400 : 500).json({ error: err.message })
  }
})

// ── Records / audit ───────────────────────────────────────────────────────────

router.get('/records', requireMode('record'), async (req, res) => {
  try {
    const filter = {}
    if (req.query.kind)   filter.kind   = req.query.kind
    if (req.query.status) filter.status = req.query.status

    const records = await Approval.find(filter)
      .sort({ createdAt: -1 })
      .limit(500)
      .lean()

    res.json({ count: records.length, records })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
})

module.exports = router
