const express  = require('express')
const mongoose = require('mongoose')
const { Report, Student, Teacher, AchiHouse } = require('../schema')
const { requireUser, mustBeSelf, rateLimit } = require('../middleware/auth')
const { requireAdminPortal } = require('../middleware/adminAuth')
const { emitToUser } = require('../socket')
const router   = express.Router()

/*
 * Reports written from Chat → Write Report.
 *
 *   Student / teacher
 *     GET   /api/reports/teachers?q=        teachers a "Feedback to Teacher" can go to
 *     GET   /api/reports/received/:userId   feedback addressed to this teacher
 *     PATCH /api/reports/received/:userId/:reportId/read
 *     GET   /api/reports/:userId            the user's own reports
 *     POST  /api/reports                    submit
 *
 *   Admin (house, academics; management sees everything)
 *     GET   /api/reports/admin/list?status=&type=
 *     PATCH /api/reports/admin/:id          { status, reviewNote }
 *
 * Each type goes to one portal (ROUTING). House accounts below senior level
 * only see reports written by students of their own house. Anonymous reports
 * never reveal who wrote them to reviewers or teachers.
 */

const TYPES = ['Incident Report', 'Absence Report', 'Feedback to Teacher', 'General Report']
const ROUTING = {
  'Incident Report':     'house',
  'Absence Report':      'academics',
  'Feedback to Teacher': 'academics',
  'General Report':      'management',
}
const STATUSES = ['pending', 'in_review', 'reviewed']
const LIMITS = { subject: 150, body: 5000, location: 120, reviewNote: 2000 }

// At most 10 reports an hour per person. Only reports that were actually
// filed count, so fixing a form mistake doesn't use up the allowance.
const SENT_WINDOW_MS = 60 * 60 * 1000
const SENT_MAX = 10
const sentLog = new Map() // userId -> [timestamps]
function recentSends(userId) {
  const cutoff = Date.now() - SENT_WINDOW_MS
  const list = (sentLog.get(userId) || []).filter((t) => t > cutoff)
  if (list.length) sentLog.set(userId, list); else sentLog.delete(userId)
  return list
}
// Burst guard against scripted floods (counts every attempt)
const submitLimiter = rateLimit({ windowMs: 60 * 1000, max: 20, key: (req) => `report:${req.auth?.id || req.ip}`, message: 'Too many attempts. Please wait a minute and try again.' })

const same = (a, b) => a != null && b != null && String(a) === String(b)

// Resolve a route param (Mongo ObjectId, studentId/staffId, or username) to a
// { id, role, name } tuple for the submitting user.
async function resolveUser(param) {
  if (mongoose.isValidObjectId(param)) {
    const student = await Student.findById(param).select('firstName lastName').lean()
    if (student) return { id: student._id, role: 'Student', name: `${student.firstName} ${student.lastName}` }
    const teacher = await Teacher.findById(param).select('firstName lastName').lean()
    if (teacher) return { id: teacher._id, role: 'Teacher', name: `${teacher.firstName} ${teacher.lastName}` }
    return null
  }
  const student = await Student.findOne({ $or: [{ studentId: param }, { username: param }] }).select('firstName lastName').lean()
  if (student) return { id: student._id, role: 'Student', name: `${student.firstName} ${student.lastName}` }
  const teacher = await Teacher.findOne({ $or: [{ staffId: param }, { username: param }] }).select('firstName lastName').lean()
  if (teacher) return { id: teacher._id, role: 'Teacher', name: `${teacher.firstName} ${teacher.lastName}` }
  return null
}

// A date from the form (YYYY-MM-DD). undefined when empty, null when invalid.
function parseDay(v) {
  if (v === undefined || v === null || v === '') return undefined
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

const clean = (v) => (typeof v === 'string' ? v.trim() : '')

// What the submitter sees of their own report
function forSubmitter(r) {
  return {
    _id: r._id,
    type: r.type,
    subject: r.subject,
    body: r.body,
    anonymous: !!r.anonymous,
    status: r.status || 'pending',
    routedTo: r.routedTo || ROUTING[r.type],
    teacherId: r.teacherId || null,
    teacherName: r.teacherName || null,
    incidentDate: r.incidentDate || null,
    location: r.location || null,
    absenceFrom: r.absenceFrom || null,
    absenceTo: r.absenceTo || null,
    reviewNote: r.reviewNote || null,
    reviewerName: r.reviewerName || null,
    reviewedAt: r.reviewedAt || null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }
}

// What a reviewer or teacher sees: identity removed for anonymous reports
function forReviewer(r) {
  const out = forSubmitter(r)
  out.submitterRole = r.submitterRole || null
  out.submitterName = r.anonymous ? null : (r.submitterName || null)
  out.submitterId = r.anonymous ? null : (r.submitterId || null)
  out.readByTeacherAt = r.readByTeacherAt || null
  return out
}

// ── Teachers a student can address feedback to ───────────────────────────────
router.get('/teachers', requireUser('student', 'teacher'), async (req, res) => {
  try {
    const q = clean(req.query.q).slice(0, 60)
    const filter = { status: { $nin: ['Retired', 'Resigned'] } }
    if (q) {
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
      filter.$or = [{ firstName: rx }, { lastName: rx }, { staffId: rx }, { subjects: rx }, { department: rx }]
    }
    const teachers = await Teacher.find(filter).select('firstName lastName photo subjects department').sort({ lastName: 1, firstName: 1 }).limit(20).lean()
    res.json(teachers
      .filter((t) => !same(t._id, req.auth.id))
      .map((t) => ({ _id: t._id, name: `${t.firstName} ${t.lastName}`, photo: t.photo || null, subjects: t.subjects || [], department: t.department || null })))
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

// ── Feedback addressed to a teacher ───────────────────────────────────────────
router.get('/received/:userId', requireUser('teacher'), mustBeSelf({ params: ['userId'] }), async (req, res) => {
  try {
    const user = await resolveUser(req.params.userId)
    if (!user || user.role !== 'Teacher') return res.status(404).json({ error: 'Teacher not found' })
    const reports = await Report.find({ type: 'Feedback to Teacher', teacherId: user.id }).sort({ createdAt: -1 }).limit(200).lean()
    res.json(reports.map(forReviewer))
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

router.patch('/received/:userId/:reportId/read', requireUser('teacher'), mustBeSelf({ params: ['userId'] }), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.reportId)) return res.status(404).json({ error: 'Report not found' })
    const user = await resolveUser(req.params.userId)
    if (!user || user.role !== 'Teacher') return res.status(404).json({ error: 'Teacher not found' })
    const report = await Report.findById(req.params.reportId)
    if (!report || !same(report.teacherId, user.id)) return res.status(404).json({ error: 'Report not found' })
    if (!report.readByTeacherAt) {
      report.readByTeacherAt = new Date()
      await report.save()
    }
    res.json(forReviewer(report))
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

// ── Admin review ──────────────────────────────────────────────────────────────

// Which reports an admin account may see
async function adminScope(admin) {
  if (admin.portal === 'management') return { filter: {} }
  if (admin.portal === 'academics') return { filter: { routedTo: 'academics' } }
  if (admin.portal === 'house') {
    if (admin.scope?.level === 'senior') return { filter: { routedTo: 'house' } }
    const houseId = admin.scope?.house
    if (!houseId || !mongoose.isValidObjectId(houseId)) return { filter: { _id: null } }
    const house = await AchiHouse.findById(houseId).select('students').lean()
    return { filter: { routedTo: 'house', submitterId: { $in: house?.students || [] } } }
  }
  return { filter: { _id: null } }
}

router.get('/admin/list', requireAdminPortal('house', 'academics'), async (req, res) => {
  try {
    const { filter } = await adminScope(req.adminUser)
    const query = { ...filter }
    if (STATUSES.includes(req.query.status)) query.status = req.query.status
    if (TYPES.includes(req.query.type)) query.type = req.query.type
    const reports = await Report.find(query).sort({ createdAt: -1 }).limit(500).lean()
    const all = await Report.find(filter).select('status').lean()
    const counts = { pending: 0, in_review: 0, reviewed: 0 }
    all.forEach((r) => { counts[r.status || 'pending'] = (counts[r.status || 'pending'] || 0) + 1 })
    res.json({ reports: reports.map(forReviewer), counts })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

router.patch('/admin/:id', requireAdminPortal('house', 'academics'), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Report not found' })
    const { filter } = await adminScope(req.adminUser)
    const report = await Report.findOne({ ...filter, _id: req.params.id })
    if (!report) return res.status(404).json({ error: 'Report not found' })

    const { status } = req.body || {}
    const note = req.body?.reviewNote
    if (status !== undefined && !STATUSES.includes(status)) return res.status(400).json({ error: 'Unknown status' })
    if (note !== undefined && typeof note !== 'string') return res.status(400).json({ error: 'reviewNote must be text' })
    if (typeof note === 'string' && note.trim().length > LIMITS.reviewNote) return res.status(400).json({ error: `Keep the reply under ${LIMITS.reviewNote} characters` })
    if (status === 'reviewed' && !(note ?? report.reviewNote ?? '').trim()) return res.status(400).json({ error: 'Write a short reply for the person who sent this before closing it' })

    if (typeof note === 'string') report.reviewNote = note.trim() || undefined
    if (status) report.status = status
    if (report.status === 'reviewed') {
      report.reviewedAt = report.reviewedAt && status !== 'reviewed' ? report.reviewedAt : new Date()
      report.reviewedBy = req.adminUser._id
      report.reviewerName = req.adminUser.displayName || req.adminUser.username || 'School office'
    } else {
      report.reviewedAt = undefined
    }
    await report.save()

    emitToUser(String(report.submitterId), 'report-updated', forSubmitter(report))
    res.json(forReviewer(report))
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

// ── The user's own reports ────────────────────────────────────────────────────
router.get('/:userId', requireUser('student', 'teacher'), mustBeSelf({ params: ['userId'] }), async (req, res) => {
  try {
    const user = await resolveUser(req.params.userId)
    if (!user) return res.status(404).json({ error: 'User not found' })

    const reports = await Report.find({ submitterId: user.id }).sort({ createdAt: -1 }).lean()
    res.json(reports.map(forSubmitter))
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

// ── Submit a new report ───────────────────────────────────────────────────────
router.post('/', requireUser('student', 'teacher'), mustBeSelf({ body: ['submitterId'] }), submitLimiter, async (req, res) => {
  try {
    const b = req.body || {}
    const type = b.type
    const subject = clean(b.subject)
    const body = clean(b.body)
    if (!b.submitterId || !type || !subject || !body)
      return res.status(400).json({ error: 'Choose a report type and fill in the subject and details' })
    if (!TYPES.includes(type)) return res.status(400).json({ error: 'Unknown report type' })
    if (subject.length > LIMITS.subject) return res.status(400).json({ error: `Keep the subject under ${LIMITS.subject} characters` })
    if (body.length > LIMITS.body) return res.status(400).json({ error: `Keep the details under ${LIMITS.body} characters` })

    const user = await resolveUser(b.submitterId)
    if (!user) return res.status(404).json({ error: 'Submitter not found' })
    const sent = recentSends(String(user.id))
    if (sent.length >= SENT_MAX) {
      res.set('Retry-After', String(Math.ceil((sent[0] + SENT_WINDOW_MS - Date.now()) / 1000)))
      return res.status(429).json({ error: 'You have sent a lot of reports in the last hour. Please wait a while before sending another.' })
    }

    // An absence can't be excused without knowing whose it is
    const anonymous = !!b.anonymous && type !== 'Absence Report'
    const doc = {
      submitterId:   user.id,
      submitterRole: user.role,
      submitterName: anonymous ? null : user.name,
      anonymous,
      type,
      subject,
      body,
      routedTo: ROUTING[type],
    }

    if (type === 'Feedback to Teacher') {
      if (!b.teacherId || !mongoose.isValidObjectId(b.teacherId)) return res.status(400).json({ error: 'Choose the teacher this feedback is for' })
      if (same(b.teacherId, user.id)) return res.status(400).json({ error: 'You cannot send feedback to yourself' })
      const teacher = await Teacher.findById(b.teacherId).select('firstName lastName').lean()
      if (!teacher) return res.status(400).json({ error: 'That teacher could not be found' })
      doc.teacherId = teacher._id
      doc.teacherName = `${teacher.firstName} ${teacher.lastName}`
    }

    const now = Date.now()
    if (type === 'Incident Report') {
      const when = parseDay(b.incidentDate)
      if (when === null) return res.status(400).json({ error: 'The incident date is not valid' })
      if (when && when.getTime() > now + 24 * 3600e3) return res.status(400).json({ error: 'The incident date cannot be in the future' })
      if (when) doc.incidentDate = when
      const location = clean(b.location)
      if (location.length > LIMITS.location) return res.status(400).json({ error: `Keep the location under ${LIMITS.location} characters` })
      if (location) doc.location = location
    }

    if (type === 'Absence Report') {
      const from = parseDay(b.absenceFrom)
      const to = parseDay(b.absenceTo)
      if (!from) return res.status(400).json({ error: 'Give the first day of the absence' })
      if (to === null) return res.status(400).json({ error: 'The last day of the absence is not valid' })
      if (to && to < from) return res.status(400).json({ error: 'The last day cannot be before the first day' })
      doc.absenceFrom = from
      doc.absenceTo = to || from
    }

    const report = await Report.create(doc)
    sentLog.set(String(user.id), [...recentSends(String(user.id)), Date.now()])

    if (doc.teacherId) emitToUser(String(doc.teacherId), 'report-received', forReviewer(report))
    res.status(201).json(forSubmitter(report))
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

module.exports = router
module.exports.ROUTING = ROUTING
