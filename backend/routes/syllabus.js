/**
 * syllabus.js — /api/syllabus/*  (Syllabus page: programmes, subjects, Track Completion)
 *
 * Public
 *   GET /programs                    — core subjects, programmes + electives, forms
 *   GET /overview                    — resource counts per subject
 *   GET /subject?name=&program=&form= — one subject: topics per form, materials,
 *                                      draft & outline, general assignments, lesson notes
 *   GET /classes?program=&form=      — classes to pick from
 *
 * Student (signed in) — Track Completion
 *   GET /tracking                    — saved class + subjects and teachers' ticks
 *   PUT /tracking                    — { program, classId, electives: [4] } save and return the same
 *
 * Teacher (signed in) — Track Completion
 *   GET /teach                       — this teacher's classes and their progress
 *   GET /teach/sheet?subject=&classId= — topics for that subject + form, with ticks
 *   PUT /teach/sheet                 — { subject, classId, completed: [topicId] } save
 */

const express  = require('express')
const mongoose = require('mongoose')
const { Student, Teacher, AchiClass, Subject, LessonNote, SubjectTopics, SubjectResource, TopicCompletion } = require('../schema')
const { requireUser } = require('../middleware/auth')
const { academicYearOf, fail, sendError } = require('../utils/syllabus')
const C = require('../utils/curriculum')

const router = express.Router()

// ── Helpers ──────────────────────────────────────────────────────────────────

const yearRange = (academicYear) => {
  const start = Number(String(academicYear).slice(0, 4))
  return { $gte: new Date(start, 8, 1), $lt: new Date(start + 1, 8, 1) }
}

/** Topics for a subject, by form: { 'SHS 1': [{ _id, title }], … } */
async function topicsByForm(subject) {
  const docs = await SubjectTopics.find({ subject }).lean()
  const out = Object.fromEntries(C.FORMS.map((f) => [f, []]))
  for (const d of docs) out[d.form] = d.topics.map((t) => ({ _id: String(t._id), title: t.title }))
  return out
}

/** Progress of one completion record against the subject's current topic list. */
function progress(topics, record) {
  const done = new Map((record?.completed || []).map((c) => [String(c.topic), c.at]))
  const list = topics.map((t) => ({ ...t, completed: done.has(t._id), at: done.get(t._id) || null }))
  const count = list.filter((t) => t.completed).length
  return { topics: list, done: count, total: list.length, percent: list.length ? Math.round((count / list.length) * 100) : 0 }
}

async function loadClass(id) {
  if (!id || !mongoose.isValidObjectId(id)) throw fail(400, 'Choose a class')
  const cls = await AchiClass.findById(id).select('name department yearGroup').lean()
  if (!cls) throw fail(404, 'That class no longer exists')
  return cls
}

/** Curriculum name for a teacher's Subject record (e.g. "Mathematics" → "Core Mathematics"). */
function curriculumName(dbName) {
  if (!dbName) return null
  if (C.isSubject(dbName)) return dbName
  return C.ALL_SUBJECTS.find((s) => C.aliasesOf(s).some((a) => a.toLowerCase() === dbName.toLowerCase())) || null
}

// ── Public ───────────────────────────────────────────────────────────────────

router.get('/programs', (req, res) => {
  res.json({ core: C.CORE, programs: C.PROGRAMS, forms: C.FORMS, electiveCount: C.ELECTIVE_COUNT, academicYear: academicYearOf() })
})

// How many materials / outlines / assignments each subject has (for subject cards).
router.get('/overview', async (req, res) => {
  try {
    const rows = await SubjectResource.aggregate([{ $group: { _id: { s: '$subject', k: '$kind' }, n: { $sum: 1 } } }])
    const counts = {}
    for (const r of rows) (counts[r._id.s] ||= { material: 0, outline: 0, assignment: 0 })[r._id.k] = r.n
    res.json({ counts })
  } catch (err) { sendError(res, err) }
})

router.get('/classes', async (req, res) => {
  try {
    const filter = {}
    if (C.programByName(req.query.program)) filter.department = req.query.program
    if (C.FORMS.includes(req.query.form)) filter.yearGroup = req.query.form
    const classes = await AchiClass.find(filter).select('name department yearGroup').lean()
    // "SHS 1 General Science 2" before "… 10"
    classes.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    res.json(classes)
  } catch (err) { sendError(res, err) }
})

router.get('/subject', async (req, res) => {
  try {
    const subject = String(req.query.name || '')
    if (!C.isSubject(subject)) throw fail(404, 'Subject not found')
    const form = C.FORMS.includes(req.query.form) ? req.query.form : null
    const program = C.programByName(req.query.program)?.name || null

    const resFilter = { subject }
    if (form) resFilter.$or = [{ form }, { form: null }]
    const year = academicYearOf()

    // Lesson notes teachers shared to the syllabus this school year.
    const subjects = await Subject.find({ name: { $in: C.aliasesOf(subject) } }).select('_id').lean()
    const classFilter = {}
    if (program) classFilter.department = program
    if (form) classFilter.yearGroup = form
    const classes = Object.keys(classFilter).length ? await AchiClass.find(classFilter).select('_id').lean() : null
    const noteFilter = {
      visibleOn: 'syllabus', syllabusHidden: null,
      subject: { $in: subjects.map((s) => s._id) },
      createdAt: yearRange(year),
      ...(classes ? { $or: [{ class: null }, { class: { $in: classes.map((c) => c._id) } }] } : {}),
    }

    const [topics, resources, notes] = await Promise.all([
      topicsByForm(subject),
      SubjectResource.find(resFilter).sort({ createdAt: -1 }).lean(),
      LessonNote.find(noteFilter).select('title content class teacher updatedAt')
        .populate('teacher', 'firstName lastName').populate('class', 'name')
        .sort({ updatedAt: -1 }).limit(40).lean(),
    ])
    const byKind = { material: [], outline: [], assignment: [] }
    for (const r of resources) byKind[r.kind]?.push(r)

    res.json({
      subject, core: C.CORE.includes(subject), topics, resources: byKind,
      notes: notes.map((n) => ({
        _id: n._id, title: n.title, content: n.content || '', updatedAt: n.updatedAt,
        className: n.class?.name || null,
        teacherName: n.teacher ? `${n.teacher.firstName} ${n.teacher.lastName}` : null,
      })),
    })
  } catch (err) { sendError(res, err) }
})

// ── Student: Track Completion ────────────────────────────────────────────────

async function studentTracking(student) {
  const year = academicYearOf()
  const tr = student.tracking
  const suggest = { program: student.program || null, form: student.classLevel || null }
  if (!tr?.class) return { profile: null, suggest, academicYear: year, subjects: [] }

  const cls = await AchiClass.findById(tr.class).select('name department yearGroup').lean()
  if (!cls) return { profile: null, suggest, academicYear: year, subjects: [] }

  const subjects = [...C.CORE, ...tr.electives]
  const [topicDocs, records] = await Promise.all([
    SubjectTopics.find({ subject: { $in: subjects }, form: cls.yearGroup }).lean(),
    TopicCompletion.find({ academicYear: year, class: cls._id, subject: { $in: subjects } }).lean(),
  ])
  const topicsOf = Object.fromEntries(topicDocs.map((d) => [d.subject, d.topics.map((t) => ({ _id: String(t._id), title: t.title }))]))
  const recordOf = Object.fromEntries(records.map((r) => [r.subject, r]))

  return {
    academicYear: year,
    suggest,
    profile: { program: tr.program || cls.department, class: cls, electives: tr.electives, savedAt: tr.savedAt },
    subjects: subjects.map((subject) => {
      const r = recordOf[subject]
      return {
        subject, core: C.CORE.includes(subject),
        teacherName: r?.teacherName || null, updatedAt: r?.updatedAt || null,
        ...progress(topicsOf[subject] || [], r),
      }
    }),
  }
}

router.get('/tracking', requireUser('student'), async (req, res) => {
  try {
    const student = await Student.findById(req.auth.id).select('program classLevel tracking').lean()
    if (!student) throw fail(404, 'Student record not found')
    res.json(await studentTracking(student))
  } catch (err) { sendError(res, err) }
})

router.put('/tracking', requireUser('student'), async (req, res) => {
  try {
    const program = C.programByName(req.body.program)
    if (!program) throw fail(400, 'Choose your programme')
    const cls = await loadClass(req.body.classId)
    if (cls.department !== program.name) throw fail(400, `${cls.name} isn't a ${program.name} class`)
    const electives = [...new Set((Array.isArray(req.body.electives) ? req.body.electives : []).map(String))]
    if (electives.length !== C.ELECTIVE_COUNT) throw fail(400, `Choose exactly ${C.ELECTIVE_COUNT} electives`)
    const wrong = electives.find((e) => !program.electives.includes(e))
    if (wrong) throw fail(400, `${wrong} isn't an elective in ${program.name}`)

    const student = await Student.findByIdAndUpdate(
      req.auth.id,
      { $set: { tracking: { program: program.name, class: cls._id, electives, savedAt: new Date() } } },
      { new: true, projection: 'program classLevel tracking' },
    ).lean()
    if (!student) throw fail(404, 'Student record not found')
    res.json(await studentTracking(student))
  } catch (err) { sendError(res, err) }
})

// ── Teacher: Track Completion ────────────────────────────────────────────────

const teach = express.Router()
teach.use(requireUser('teacher'))

teach.get('/', async (req, res) => {
  try {
    const year = academicYearOf()
    const [teacher, records] = await Promise.all([
      Teacher.findById(req.auth.id).select('firstName lastName subject classTeacherOf').populate('subject', 'name').lean(),
      TopicCompletion.find({ teacher: req.auth.id, academicYear: year }).populate('class', 'name department yearGroup').sort({ updatedAt: -1 }).lean(),
    ])
    if (!teacher) throw fail(404, 'Teacher account not found')

    const topicDocs = records.length
      ? await SubjectTopics.find({ $or: records.map((r) => ({ subject: r.subject, form: r.form })) }).lean()
      : []
    const topicsKey = Object.fromEntries(topicDocs.map((d) => [`${d.subject}|${d.form}`, d.topics.map((t) => ({ _id: String(t._id), title: t.title }))]))
    res.json({
      academicYear: year,
      defaultSubject: curriculumName(teacher.subject?.name),
      classes: records.filter((r) => r.class).map((r) => {
        const p = progress(topicsKey[`${r.subject}|${r.form}`] || [], r)
        return { _id: r._id, subject: r.subject, class: r.class, done: p.done, total: p.total, percent: p.percent, updatedAt: r.updatedAt }
      }),
    })
  } catch (err) { sendError(res, err) }
})

async function sheetContext(subject, classId) {
  if (!C.isSubject(subject)) throw fail(400, 'Choose a subject')
  const cls = await loadClass(classId)
  if (!C.subjectsFor(cls.department).includes(subject)) throw fail(400, `${cls.department} classes don't take ${subject}`)
  return cls
}

teach.get('/sheet', async (req, res) => {
  try {
    const subject = String(req.query.subject || '')
    const cls = await sheetContext(subject, req.query.classId)
    const year = academicYearOf()
    const [topics, record] = await Promise.all([
      topicsByForm(subject),
      TopicCompletion.findOne({ academicYear: year, class: cls._id, subject }).lean(),
    ])
    const owner = record && String(record.teacher) !== req.auth.id ? record.teacherName || 'another teacher' : null
    res.json({ academicYear: year, subject, class: cls, owner, updatedAt: record?.updatedAt || null, ...progress(topics[cls.yearGroup], record) })
  } catch (err) { sendError(res, err) }
})

teach.put('/sheet', async (req, res) => {
  try {
    const subject = String(req.body.subject || '')
    const cls = await sheetContext(subject, req.body.classId)
    const year = academicYearOf()
    const [topicDoc, existing, teacher] = await Promise.all([
      SubjectTopics.findOne({ subject, form: cls.yearGroup }).lean(),
      TopicCompletion.findOne({ academicYear: year, class: cls._id, subject }),
      Teacher.findById(req.auth.id).select('firstName lastName').lean(),
    ])
    if (!teacher) throw fail(404, 'Teacher account not found')
    if (existing && String(existing.teacher) !== req.auth.id) {
      throw fail(409, `${existing.teacherName || 'Another teacher'} is already tracking ${subject} for ${cls.name}. Ask Academics if this class has been reassigned to you.`)
    }
    const valid = new Set((topicDoc?.topics || []).map((t) => String(t._id)))
    const want = new Set((Array.isArray(req.body.completed) ? req.body.completed : []).map(String).filter((id) => valid.has(id)))
    const prevAt = new Map((existing?.completed || []).map((c) => [String(c.topic), c.at]))
    const now = new Date()
    const completed = [...want].map((id) => ({ topic: id, at: prevAt.get(id) || now }))
    const total = valid.size
    const percent = total ? Math.round((completed.length / total) * 100) : 0

    const doc = existing || new TopicCompletion({ academicYear: year, class: cls._id, subject, teacher: teacher._id })
    Object.assign(doc, { form: cls.yearGroup, program: cls.department, teacherName: `${teacher.firstName} ${teacher.lastName}`, completed, total, percent })
    await doc.save()

    const topics = (topicDoc?.topics || []).map((t) => ({ _id: String(t._id), title: t.title }))
    res.json({ academicYear: year, subject, class: cls, owner: null, updatedAt: doc.updatedAt, ...progress(topics, doc.toObject()) })
  } catch (err) { sendError(res, err) }
})

router.use('/teach', teach)

module.exports = router
