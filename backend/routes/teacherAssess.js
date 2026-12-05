/**
 * teacherAssess.js — /api/portal/assess/*  (Teacher Portal → Class Assessment)
 *
 * A teacher records class assessments (exercises, homework, projects…) for
 * any class that takes the subject they teach, and enters scores.
 *
 *   GET    /context                         — default subject, classes the teacher works with, current term
 *   GET    /?classId=&subject=&term=&year=   — class list + assessments for that class and subject
 *   POST   /                                — { classId, subject, name, type, customType?, maxScore, date?, term?, notes? }
 *   PUT    /:id                             — same fields (creator or HOD of the department)
 *   DELETE /:id                             — creator or HOD of the department
 *   PUT    /:id/scores                      — { scores: [{ student, score?, absent? }] }
 *
 * Who sees what: a teacher sees their own assessments for the class; the
 * class teacher and the department's HOD / assistant also see everyone
 * else's (read-only unless HOD).
 */

const express  = require('express')
const mongoose = require('mongoose')
const { Teacher, AchiClass, Subject, ClassAssessment, TopicCompletion, TermCalendar } = require('../schema')
const { requireUser } = require('../middleware/auth')
const { academicYearOf, termContext, fail, sendError } = require('../utils/syllabus')
const C = require('../utils/curriculum')

const router = express.Router()
router.use(requireUser('teacher'))

const TYPES = ['exercise', 'homework', 'project', 'custom']
const TERMS = ['Term 1', 'Term 2', 'Term 3']
const isId = (v) => mongoose.isValidObjectId(v)

async function me(req) {
  const t = await Teacher.findById(req.auth.id).select('firstName lastName role department subject classTeacherOf').populate('subject', 'name').lean()
  if (!t) throw fail(401, 'Teacher account not found')
  return t
}

const isHodOf = (t, cls) => ['hod', 'hod_assistant'].includes(t.role) && cls.department === t.department
const isClassTeacher = (t, cls) => String(cls.classTeacher || '') === String(t._id) || String(t.classTeacherOf || '') === String(cls._id)
const canEdit = (t, cls, a) => String(a.createdBy?._id || a.createdBy) === String(t._id) || (t.role === 'hod' && cls.department === t.department)

function curriculumName(dbName) {
  if (!dbName) return null
  if (C.isSubject(dbName)) return dbName
  return C.ALL_SUBJECTS.find((s) => C.aliasesOf(s).some((a) => a.toLowerCase() === dbName.toLowerCase())) || null
}

async function loadClass(id, { students = false } = {}) {
  if (!isId(id)) throw fail(400, 'Choose a class')
  let q = AchiClass.findById(id).select('name department yearGroup classTeacher students')
  if (students) q = q.populate('students', 'firstName lastName studentId')
  const cls = await q.lean()
  if (!cls) throw fail(404, 'That class no longer exists')
  return cls
}

function checkSubject(subject, cls) {
  if (!C.isSubject(subject)) throw fail(400, 'Choose a subject')
  if (!C.subjectsFor(cls.department).includes(subject)) throw fail(400, `${cls.department} classes don't take ${subject}`)
}

// Matches records saved with subjectName, and older ones saved with a Subject ref only.
async function subjectFilter(subject) {
  const ids = (await Subject.find({ name: { $in: C.aliasesOf(subject) } }).select('_id').lean()).map((s) => s._id)
  return { $or: [{ subjectName: subject }, { subjectName: null, subject: { $in: ids } }] }
}

function cleanDetails(b) {
  const name = String(b.name || '').trim().slice(0, 120)
  if (!name) throw fail(400, 'Give the assessment a name')
  const type = TYPES.includes(b.type) ? b.type : 'exercise'
  const maxScore = Number(b.maxScore)
  if (!Number.isFinite(maxScore) || maxScore <= 0 || maxScore > 1000) throw fail(400, 'Max score must be between 1 and 1000')
  const date = b.date ? new Date(b.date) : new Date()
  if (Number.isNaN(date.getTime())) throw fail(400, 'Invalid date')
  return {
    name, type, maxScore, date,
    customType: type === 'custom' ? String(b.customType || '').trim().slice(0, 40) || 'Custom' : undefined,
    term: TERMS.includes(b.term) ? b.term : undefined,
    academicYear: academicYearOf(date),
    notes: String(b.notes || '').trim().slice(0, 1000) || undefined,
  }
}

const shape = (a, t, cls) => ({
  _id: a._id, name: a.name, type: a.type, customType: a.customType, maxScore: a.maxScore,
  date: a.date, term: a.term, academicYear: a.academicYear, notes: a.notes,
  createdBy: a.createdBy?._id || a.createdBy,
  createdByName: a.createdBy?.firstName ? `${a.createdBy.firstName} ${a.createdBy.lastName}` : null,
  mine: String(a.createdBy?._id || a.createdBy) === String(t._id),
  canEdit: canEdit(t, cls, a),
  scores: (a.scores || []).map((s) => ({ student: String(s.student), score: s.score ?? null, absent: !!s.absent })),
  updatedAt: a.updatedAt,
})

// ── Context ──────────────────────────────────────────────────────────────────

router.get('/context', async (req, res) => {
  try {
    const t = await me(req)
    const year = academicYearOf()
    const [term, completions, mine] = await Promise.all([
      termContext(TermCalendar),
      TopicCompletion.find({ teacher: t._id, academicYear: year }).select('class subject').lean(),
      ClassAssessment.find({ createdBy: t._id, academicYear: year }).select('class subjectName').lean(),
    ])
    // Class + subject pairs this teacher already works with, for quick picking.
    const pairs = new Map()
    const add = (classId, subject) => { if (classId && subject) pairs.set(`${classId}|${subject}`, { classId: String(classId), subject }) }
    completions.forEach((c) => add(c.class, c.subject))
    mine.forEach((a) => add(a.class, a.subjectName))
    const defaultSubject = curriculumName(t.subject?.name)
    if (t.classTeacherOf && defaultSubject) {
      const own = await AchiClass.findById(t.classTeacherOf).select('department').lean()
      if (own && C.subjectsFor(own.department).includes(defaultSubject)) add(t.classTeacherOf, defaultSubject)
    }
    const classes = await AchiClass.find({ _id: { $in: [...pairs.values()].map((p) => p.classId) } }).select('name department yearGroup').lean()
    const byId = Object.fromEntries(classes.map((c) => [String(c._id), c]))
    res.json({
      academicYear: year,
      term: term.term,
      defaultSubject,
      classTeacherOf: t.classTeacherOf ? String(t.classTeacherOf) : null,
      recent: [...pairs.values()].filter((p) => byId[p.classId]).map((p) => ({ ...p, class: byId[p.classId] }))
        .sort((a, b) => a.class.name.localeCompare(b.class.name, undefined, { numeric: true })),
    })
  } catch (err) { sendError(res, err) }
})

// ── List ─────────────────────────────────────────────────────────────────────

router.get('/', async (req, res) => {
  try {
    const t = await me(req)
    const cls = await loadClass(req.query.classId, { students: true })
    const subject = String(req.query.subject || '')
    checkSubject(subject, cls)
    const year = /^\d{4}\/\d{2}$/.test(req.query.year || '') ? req.query.year : academicYearOf()

    const filter = { class: cls._id, ...(await subjectFilter(subject)) }
    // Older records have no academicYear; keep them visible in the year of their date.
    filter.$and = [{ $or: [{ academicYear: year }, { academicYear: null, date: { $gte: new Date(Number(year.slice(0, 4)), 8, 1), $lt: new Date(Number(year.slice(0, 4)) + 1, 8, 1) } }] }]
    if (TERMS.includes(req.query.term)) filter.$and.push({ $or: [{ term: req.query.term }, { term: null }] })
    const seesAll = isClassTeacher(t, cls) || isHodOf(t, cls)
    if (!seesAll) filter.createdBy = t._id

    const list = await ClassAssessment.find(filter).populate('createdBy', 'firstName lastName').sort({ date: -1, createdAt: -1 }).lean()
    const students = (cls.students || []).filter(Boolean)
      .sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`))
    res.json({
      academicYear: year,
      class: { _id: cls._id, name: cls.name, department: cls.department, yearGroup: cls.yearGroup },
      subject,
      seesAll,
      students,
      assessments: list.map((a) => shape(a, t, cls)),
    })
  } catch (err) { sendError(res, err) }
})

// ── Create / edit / delete ───────────────────────────────────────────────────

router.post('/', async (req, res) => {
  try {
    const t = await me(req)
    const cls = await loadClass(req.body.classId)
    const subject = String(req.body.subject || '')
    checkSubject(subject, cls)
    const details = cleanDetails(req.body)
    if (!details.term) details.term = (await termContext(TermCalendar, details.date)).term
    const subjectDoc = await Subject.findOne({ name: { $in: C.aliasesOf(subject) } }).select('_id').lean()
    const doc = await ClassAssessment.create({ ...details, class: cls._id, subjectName: subject, subject: subjectDoc?._id, createdBy: t._id })
    const full = await ClassAssessment.findById(doc._id).populate('createdBy', 'firstName lastName').lean()
    res.status(201).json(shape(full, t, cls))
  } catch (err) { sendError(res, err) }
})

async function editable(req) {
  const t = await me(req)
  if (!isId(req.params.id)) throw fail(400, 'Invalid assessment')
  const doc = await ClassAssessment.findById(req.params.id)
  if (!doc) throw fail(404, 'Assessment not found')
  const cls = await loadClass(doc.class, { students: false })
  if (!canEdit(t, cls, doc)) throw fail(403, 'Only the teacher who set this assessment (or the HOD) can change it')
  return { t, doc, cls }
}

router.put('/:id', async (req, res) => {
  try {
    const { t, doc, cls } = await editable(req)
    const details = cleanDetails(req.body)
    const over = (doc.scores || []).some((s) => s.score != null && s.score > details.maxScore)
    if (over) throw fail(400, `Some students already scored more than ${details.maxScore}. Fix those scores first.`)
    Object.assign(doc, details, { term: details.term || doc.term })
    await doc.save()
    const full = await ClassAssessment.findById(doc._id).populate('createdBy', 'firstName lastName').lean()
    res.json(shape(full, t, cls))
  } catch (err) { sendError(res, err) }
})

router.delete('/:id', async (req, res) => {
  try {
    const { doc } = await editable(req)
    await doc.deleteOne()
    res.json({ ok: true })
  } catch (err) { sendError(res, err) }
})

router.put('/:id/scores', async (req, res) => {
  try {
    const { t, doc, cls } = await editable(req)
    const roster = new Set((await AchiClass.findById(cls._id).select('students').lean()).students.map(String))
    const out = []
    for (const s of Array.isArray(req.body.scores) ? req.body.scores : []) {
      const id = String(s.student || '')
      if (!roster.has(id)) continue
      if (s.absent) { out.push({ student: id, absent: true }); continue }
      if (s.score === '' || s.score == null) continue           // not scored yet
      const n = Number(s.score)
      if (!Number.isFinite(n) || n < 0 || n > doc.maxScore) throw fail(400, `Scores must be between 0 and ${doc.maxScore}`)
      out.push({ student: id, score: Math.round(n * 100) / 100 })
    }
    doc.scores = out
    await doc.save()
    const full = await ClassAssessment.findById(doc._id).populate('createdBy', 'firstName lastName').lean()
    res.json(shape(full, t, cls))
  } catch (err) { sendError(res, err) }
})

module.exports = router
