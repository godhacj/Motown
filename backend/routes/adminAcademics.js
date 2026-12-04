/**
 * adminAcademics.js — /api/admin/academics/*
 *
 * GET  /overview         — class/subject/teacher counts (academics or management)
 * GET  /assessments      — query: ?year=&form=&term= (academics or management)
 * GET  /attendance       — query: ?year=&form=&term= (academics or management)
 *
 * Syllabus review (teachers submit from the Teacher Portal):
 * GET    /syllabus?view=pending|published|unpublished|all&q=&form=&term=&year=&id=  — list
 * POST   /syllabus/:id/review   — { decision: 'approved'|'rejected', note }
 * PATCH  /syllabus/:id/publish  — { isPublished } take live version down / back up
 * DELETE /syllabus/:id          — delete permanently
 *
 * Syllabus authoring + planning:
 * GET    /syllabus/teachers     — teacher picker
 * POST   /syllabus              — Academics writes a syllabus (live, optionally published)
 * PUT    /syllabus/:id          — Academics edits the live version / reassigns / publishes
 * GET    /syllabus/calendar     — term dates for ?year=
 * PUT    /syllabus/calendar     — { academicYear, terms: [{ term, startDate, endDate }] }
 * GET    /syllabus/coverage     — subject × form grid for ?year=&term=&program=
 *
 * Lesson notes teachers share to the Syllabus page:
 * GET    /notes?state=shown|hidden|all&q=&term=&syllabusId=  — list (syllabusId: notes under that syllabus)
 * GET    /notes/:id             — one note with its content
 * PATCH  /notes/:id             — { hidden, note } take a note off / put it back on the Syllabus page
 *
 * Syllabus by programme (utils/curriculum.js):
 * GET    /curriculum/topics?subject=          — topic lists for each form
 * PUT    /curriculum/topics                   — { subject, form, topics: [{ _id?, title }] }
 * GET    /curriculum/resources?subject=&kind= — materials / outlines / general assignments
 * POST   /curriculum/resources                — { subject, kind, form?, title, description?, url?, fileName?, dueDate? }
 * PUT    /curriculum/resources/:id            — same fields
 * DELETE /curriculum/resources/:id
 * GET    /curriculum/completion?program=&form=&subject=&q= — every teacher × class × subject this year
 * PATCH  /curriculum/completion/:id           — { teacherId } hand a class's record (and its ticks) to another teacher
 */

const express    = require('express')
const mongoose   = require('mongoose')
const { Assessment, Attendance, AchiClass, Subject, Teacher, Syllabus, Approval, TermCalendar, AuditLog, LessonNote, SubjectTopics, SubjectResource, TopicCompletion } = require('../schema')
const C = require('../utils/curriculum')
const {
  FORMS, TERMS, PROGRAMS, fail, cleanTopics, cleanAttachments, cleanDetails,
  termContext, weekOf, weeksIn, progressOf, sendError, notesFilterFor, academicYearOf,
} = require('../utils/syllabus')
const { requireAdminPortal } = require('../middleware/adminAuth')

const router = express.Router()
const guard  = requireAdminPortal('academics')

// GET /api/admin/academics/overview
router.get('/overview', guard, async (req, res) => {
  try {
    const [classes, subjects, teachers] = await Promise.all([
      AchiClass.countDocuments(),
      Subject.countDocuments(),
      Teacher.countDocuments({ status: 'Active' }),
    ])
    res.json({ classes, subjects, activeTeachers: teachers })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
})

// GET /api/admin/academics/assessments
router.get('/assessments', guard, async (req, res) => {
  try {
    const filter = {}
    if (req.query.year)  filter.academicYear = req.query.year
    if (req.query.form)  filter.form         = req.query.form
    if (req.query.term)  filter.term         = req.query.term

    const docs = await Assessment.find(filter)
      .sort({ createdAt: -1 })
      .limit(500)
      .lean()

    res.json({ count: docs.length, assessments: docs })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
})

// GET /api/admin/academics/attendance
router.get('/attendance', guard, async (req, res) => {
  try {
    const filter = {}
    if (req.query.year)  filter.academicYear = req.query.year
    if (req.query.form)  filter.form         = req.query.form
    if (req.query.term)  filter.term         = req.query.term

    const docs = await Attendance.find(filter)
      .sort({ createdAt: -1 })
      .limit(500)
      .lean()

    res.json({ count: docs.length, attendance: docs })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
})

// ── Syllabus review ───────────────────────────────────────────────────────────

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function validSyllabusId(req, res, next) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid syllabus ID' })
  next()
}

router.get('/syllabus', guard, async (req, res) => {
  try {
    const view = req.query.view || 'pending'
    const filter = {}
    if (view === 'pending') filter['draft.state'] = 'pending'
    else if (view === 'published') filter.isPublished = { $ne: false }
    else if (view === 'unpublished') filter.isPublished = false
    if (req.query.id) {
      if (!mongoose.isValidObjectId(req.query.id)) return res.status(400).json({ error: 'Invalid syllabus ID' })
      filter._id = req.query.id
    }
    if (FORMS.includes(req.query.form)) filter.form = req.query.form
    if (TERMS.includes(req.query.term)) filter.term = req.query.term
    if (req.query.year) filter.academicYear = String(req.query.year)
    if (req.query.q) {
      const rx = new RegExp(escapeRegex(String(req.query.q)), 'i')
      filter.$or = [{ subject: rx }, { teacherName: rx }, { form: rx }, { program: rx }]
    }
    const items = await Syllabus.find(filter).sort({ 'draft.submittedAt': -1, updatedAt: -1 }).limit(500).lean()
    const pending = await Syllabus.countDocuments({ 'draft.state': 'pending' })
    res.json({ count: items.length, pending, items })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
})

router.post('/syllabus/:id/review', guard, validSyllabusId, async (req, res) => {
  try {
    const { decision } = req.body
    const note = String(req.body.note || '').trim()
    if (!['approved', 'rejected'].includes(decision)) return res.status(400).json({ error: 'decision must be "approved" or "rejected"' })
    if (decision === 'rejected' && !note) return res.status(400).json({ error: 'Tell the teacher what to change' })

    const doc = await Syllabus.findById(req.params.id)
    if (!doc) return res.status(404).json({ error: 'Syllabus not found' })
    if (doc.draft?.state !== 'pending') return res.status(409).json({ error: 'This syllabus is not waiting for review' })

    const user = req.adminUser
    const now = new Date()
    const approvalId = doc.draft.approvalId

    if (decision === 'approved') {
      doc.overview = doc.draft.overview
      doc.topics = doc.draft.topics
      doc.fileAttachments = doc.draft.fileAttachments
      doc.isPublished = true
      doc.publishedAt = now
      doc.draft = undefined
    } else {
      doc.draft.state = 'rejected'
      doc.draft.reviewNote = note
      doc.draft.reviewedAt = now
      doc.draft.approvalId = undefined
      doc.markModified('draft')
    }
    doc.lastReview = { decision, note, by: user.displayName || user.username, at: now }
    await doc.save()

    if (approvalId) {
      const approval = await Approval.findById(approvalId)
      if (approval && approval.status === 'pending') {
        approval.status = decision
        approval.decidedBy = user._id
        approval.decidedAt = now
        approval.note = note
        const step = approval.chain?.find((s) => s.status === 'pending')
        if (step) Object.assign(step, { status: decision, decidedBy: user._id, decidedAt: now, note })
        approval.markModified('chain')
        await approval.save()
      }
    }
    res.json(doc.toObject())
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
})

router.patch('/syllabus/:id/publish', guard, validSyllabusId, async (req, res) => {
  try {
    const doc = await Syllabus.findById(req.params.id)
    if (!doc) return res.status(404).json({ error: 'Syllabus not found' })
    const next = !!req.body.isPublished
    if (next && !doc.topics?.length) return res.status(400).json({ error: 'This syllabus has no approved content to publish yet' })
    doc.isPublished = next
    if (next && !doc.publishedAt) doc.publishedAt = new Date()
    await doc.save()
    res.json(doc.toObject())
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
})

router.delete('/syllabus/:id', guard, validSyllabusId, async (req, res) => {
  try {
    const doc = await Syllabus.findByIdAndDelete(req.params.id).lean()
    if (!doc) return res.status(404).json({ error: 'Syllabus not found' })
    if (doc.draft?.approvalId) {
      await Approval.updateOne({ _id: doc.draft.approvalId, status: 'pending' }, { $set: { status: 'rejected', note: 'Syllabus deleted by Academics', decidedAt: new Date() } })
    }
    res.json({ message: 'Syllabus deleted', id: req.params.id })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
})

// ── Syllabus authoring (Academics writes or edits directly) ──────────────────
// Academics is the approver, so its edits go straight to the live version.
// A teacher's draft, if any, is left alone and still comes through review.

async function audit(req, action, doc, fields) {
  const u = req.adminUser
  try {
    await AuditLog.create({
      actor: { id: u._id, name: u.displayName || u.username, portal: u.portal },
      action, collection: 'syllabus', docId: String(doc._id),
      label: `${doc.subject} · ${doc.form} ${doc.term} ${doc.academicYear}`, fields,
    })
  } catch (err) { console.error('audit log failed', err.message) }
}

// Resolves the teacher a syllabus is assigned to. '' / null clears it.
async function assignedTeacher(body) {
  if (!body.teacherId) {
    const name = String(body.teacherName || '').trim().slice(0, 120)
    return { teacherId: undefined, teacherName: name || undefined }
  }
  if (!mongoose.isValidObjectId(body.teacherId)) throw fail(400, 'Invalid teacher')
  const t = await Teacher.findById(body.teacherId).select('firstName lastName').lean()
  if (!t) throw fail(400, 'That teacher no longer exists')
  return { teacherId: t._id, teacherName: `${t.firstName} ${t.lastName}` }
}

// GET /syllabus/teachers — picker for assigning a syllabus
router.get('/syllabus/teachers', guard, async (req, res) => {
  try {
    const teachers = await Teacher.find({ status: { $ne: 'Resigned' } })
      .select('firstName lastName department yearGroup subject role')
      .populate('subject', 'name')
      .sort({ lastName: 1, firstName: 1 })
      .lean()
    res.json({
      teachers: teachers.map((t) => ({
        _id: t._id, name: `${t.firstName} ${t.lastName}`, department: t.department,
        yearGroup: t.yearGroup, subject: t.subject?.name || null, role: t.role,
      })),
    })
  } catch (err) { sendError(res, err) }
})

// POST /syllabus — { subject, form, term, academicYear, program, teacherId?, overview, topics, fileAttachments, publish }
router.post('/syllabus', guard, async (req, res) => {
  try {
    const details = cleanDetails(req.body)
    const topics = cleanTopics(req.body.topics)
    const publish = !!req.body.publish
    if (publish && !topics.length) throw fail(400, 'Add at least one topic before publishing')
    const doc = await Syllabus.create({
      ...details,
      ...(await assignedTeacher(req.body)),
      overview: String(req.body.overview || '').slice(0, 4000),
      topics,
      fileAttachments: cleanAttachments(req.body.fileAttachments),
      isPublished: publish,
      publishedAt: publish ? new Date() : undefined,
    })
    await audit(req, 'create', doc)
    res.status(201).json(doc.toObject())
  } catch (err) { sendError(res, err) }
})


// ── Term dates ────────────────────────────────────────────────────────────────

// GET /syllabus/calendar?year= — the three terms of one academic year
router.get('/syllabus/calendar', guard, async (req, res) => {
  try {
    const ctx = await termContext(TermCalendar)
    const academicYear = /^\d{4}\/\d{2,4}$/.test(String(req.query.year || '')) ? req.query.year : ctx.academicYear
    const [rows, years] = await Promise.all([
      TermCalendar.find({ academicYear }).lean(),
      TermCalendar.distinct('academicYear'),
    ])
    res.json({
      academicYear, current: ctx,
      years: [...new Set([...years, ctx.academicYear])].sort(),
      terms: TERMS.map((term) => {
        const r = rows.find((x) => x.term === term)
        return { term, startDate: r?.startDate || null, endDate: r?.endDate || null }
      }),
    })
  } catch (err) { sendError(res, err) }
})

// PUT /syllabus/calendar — { academicYear, terms: [{ term, startDate, endDate }] }
// Dates are YYYY-MM-DD. A term with both dates blank is removed.
const DAY = 24 * 60 * 60 * 1000
const parseDay = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? new Date(`${v}T00:00:00`) : null)

router.put('/syllabus/calendar', guard, async (req, res) => {
  try {
    const { academicYear } = req.body
    if (!/^\d{4}\/\d{2,4}$/.test(String(academicYear || ''))) throw fail(400, 'Academic year looks like 2025/26')
    const terms = Array.isArray(req.body.terms) ? req.body.terms : []
    const by = req.adminUser.displayName || req.adminUser.username

    const parsed = terms.filter((t) => TERMS.includes(t.term)).map((t) => {
      const start = parseDay(t.startDate)
      const endDay = parseDay(t.endDate)
      if (!t.startDate && !t.endDate) return { term: t.term, start: null, end: null }
      if (!start || !endDay) throw fail(400, `${t.term}: enter both a start and an end date`)
      // End of the last day, so the final day still counts as in term.
      return { term: t.term, start, end: new Date(endDay.getTime() + DAY - 1) }
    })
    for (const t of parsed) {
      if (!t.start) continue
      if (t.end <= t.start) throw fail(400, `${t.term}: the end date must be after the start date`)
      if (t.end - t.start > 26 * 7 * DAY) throw fail(400, `${t.term}: a term can't be longer than 26 weeks`)
    }
    const set = parsed.filter((t) => t.start).sort((a, b) => a.start - b.start)
    for (let i = 1; i < set.length; i++) {
      if (set[i].start <= set[i - 1].end) throw fail(400, `${set[i - 1].term} and ${set[i].term} overlap`)
    }
    // Terms of other years must not overlap these either.
    for (const t of set) {
      const clash = await TermCalendar.findOne({ academicYear: { $ne: academicYear }, startDate: { $lte: t.end }, endDate: { $gte: t.start } }).lean()
      if (clash) throw fail(400, `${t.term} overlaps ${clash.term} ${clash.academicYear}`)
    }

    for (const t of parsed) {
      if (!t.start) await TermCalendar.deleteOne({ academicYear, term: t.term })
      else await TermCalendar.findOneAndUpdate(
        { academicYear, term: t.term },
        { $set: { startDate: t.start, endDate: t.end, updatedBy: by } },
        { upsert: true, runValidators: true }
      )
    }
    res.json({ ok: true })
  } catch (err) { sendError(res, err) }
})

// ── Coverage ──────────────────────────────────────────────────────────────────
// GET /syllabus/coverage?year=&term=&program=
// For one programme: every subject it takes × SHS 1–3, with the syllabus
// status, progress, and whether the class is behind the term calendar.
// summary: the same counts for every programme.

const norm = (s) => String(s || '').trim().toLowerCase()
const STREAMS = PROGRAMS.filter((p) => p !== 'All')

function cellFor(list, week) {
  if (!list.length) return null
  const s = list[0]
  const state = s.draft?.state
  const live = s.isPublished !== false
  const status = state === 'pending' ? 'pending' : state === 'rejected' ? 'rejected' : live ? 'published' : s.draft ? 'draft' : 'hidden'
  return {
    syllabusId: s._id, status, live, program: s.program,
    teacherName: s.teacherName || null,
    ...progressOf(live ? s.topics : [], live ? week : null),
  }
}

router.get('/syllabus/coverage', guard, async (req, res) => {
  try {
    const ctx = await termContext(TermCalendar)
    const academicYear = /^\d{4}\/\d{2,4}$/.test(String(req.query.year || '')) ? req.query.year : ctx.academicYear
    const term = TERMS.includes(req.query.term) ? req.query.term : ctx.term
    const program = STREAMS.includes(req.query.program) ? req.query.program : STREAMS[0]

    const cal = await TermCalendar.findOne({ academicYear, term }).lean()
    let week = null
    if (cal) {
      const now = new Date()
      if (now > cal.endDate) week = weeksIn(cal.startDate, cal.endDate) + 1   // term over: every week is due
      else if (now >= cal.startDate) week = weekOf(cal.startDate, now)
    }

    const [subjects, syllabi] = await Promise.all([
      Subject.find().select('name code departments').sort({ name: 1 }).lean(),
      Syllabus.find({ academicYear, term }).select('subject form program teacherName isPublished draft.state topics.weekNumber topics.completed').lean(),
    ])

    // What students actually see wins: a live syllabus first, then the
    // programme's own over an "All" one.
    const pick = (subject, form, stream) => syllabi
      .filter((s) => norm(s.subject) === norm(subject) && s.form === form && (s.program === stream || s.program === 'All'))
      .sort((a, b) => ((b.isPublished !== false) - (a.isPublished !== false)) || ((a.program === 'All') - (b.program === 'All')))

    const takes = (sub, stream) => !sub.departments?.length || sub.departments.includes(stream)
    const known = new Set(subjects.map((s) => norm(s.name)))
    const cellsOf = (name, stream) => Object.fromEntries(FORMS.map((f) => [f, cellFor(pick(name, f, stream), week)]))

    const rowsFor = (stream) => {
      const rows = subjects.filter((s) => takes(s, stream)).map((s) => ({
        subject: s.name, code: s.code || null, core: !s.departments?.length, extra: false, cells: cellsOf(s.name, stream),
      }))
      // Syllabi for subjects missing from the Subjects list still show up.
      const extras = [...new Set(syllabi
        .filter((s) => (s.program === stream || s.program === 'All') && !known.has(norm(s.subject)))
        .map((s) => s.subject))]
      for (const name of extras) rows.push({ subject: name, code: null, core: false, extra: true, cells: cellsOf(name, stream) })
      return rows.sort((a, b) => (b.core - a.core) || a.subject.localeCompare(b.subject))
    }

    const tally = (rows) => {
      const t = { slots: 0, published: 0, pending: 0, missing: 0, behind: 0 }
      for (const r of rows) for (const f of FORMS) {
        const c = r.cells[f]
        if (r.extra && !c) continue // not a known subject for that form
        t.slots++
        if (!c || !c.live) t.missing++
        if (c?.live) t.published++
        if (c?.status === 'pending') t.pending++
        if (c?.behind) t.behind++
      }
      return t
    }

    const rows = rowsFor(program)
    res.json({
      academicYear, term, program, week,
      weeks: cal ? weeksIn(cal.startDate, cal.endDate) : null,
      calendarSet: !!cal,
      current: ctx,
      summary: STREAMS.map((p) => ({ program: p, ...tally(p === program ? rows : rowsFor(p)) })),
      rows,
    })
  } catch (err) { sendError(res, err) }
})


// PUT /syllabus/:id — any of the POST fields; publish toggles visibility.
// Registered last so /syllabus/calendar etc. aren't taken as an id.
router.put('/syllabus/:id', guard, validSyllabusId, async (req, res) => {
  try {
    const doc = await Syllabus.findById(req.params.id)
    if (!doc) throw fail(404, 'Syllabus not found')
    const b = req.body
    Object.assign(doc, cleanDetails(b, { partial: true }))
    if (b.teacherId !== undefined || b.teacherName !== undefined) Object.assign(doc, await assignedTeacher(b))
    if (b.overview !== undefined) doc.overview = String(b.overview || '').slice(0, 4000)
    if (b.topics !== undefined) doc.topics = cleanTopics(b.topics)
    if (b.fileAttachments !== undefined) doc.fileAttachments = cleanAttachments(b.fileAttachments)
    if (b.publish !== undefined) {
      if (b.publish && !doc.topics.length) throw fail(400, 'Add at least one topic before publishing')
      doc.isPublished = !!b.publish
      if (doc.isPublished && !doc.publishedAt) doc.publishedAt = new Date()
    }
    const fields = doc.modifiedPaths().filter((p) => !p.includes('.'))
    await doc.save()
    if (fields.length) await audit(req, 'update', doc, fields)
    res.json(doc.toObject())
  } catch (err) { sendError(res, err) }
})

// ── Lesson notes on the Syllabus page ─────────────────────────────────────────

const noteRow = (n) => ({
  _id: n._id,
  title: n.title,
  term: n.term,
  subject: n.subject?.name || null,
  className: n.class?.name || null,
  form: n.class?.yearGroup || null,
  teacherName: n.teacher ? `${n.teacher.firstName} ${n.teacher.lastName}` : null,
  hidden: n.syllabusHidden || null,
  createdAt: n.createdAt,
  updatedAt: n.updatedAt,
})

const populateNote = (q) => q
  .populate('teacher', 'firstName lastName')
  .populate('subject', 'name')
  .populate('class', 'name yearGroup')

router.get('/notes', guard, async (req, res) => {
  try {
    let filter = { visibleOn: 'syllabus' }
    if (req.query.syllabusId) {
      if (!mongoose.isValidObjectId(req.query.syllabusId)) throw fail(400, 'Invalid syllabus ID')
      const s = await Syllabus.findById(req.query.syllabusId).select('subject form term academicYear program teacherId').lean()
      if (!s) throw fail(404, 'Syllabus not found')
      filter = await notesFilterFor(s, { Subject, AchiClass })
      delete filter.syllabusHidden
    }
    const state = req.query.state || 'all'
    if (state === 'shown') filter.syllabusHidden = null
    else if (state === 'hidden') filter.syllabusHidden = { $ne: null }
    if (TERMS.includes(req.query.term)) filter.term = req.query.term
    if (req.query.q) {
      const rx = new RegExp(escapeRegex(String(req.query.q)), 'i')
      const [teachers, subjects] = await Promise.all([
        Teacher.find({ $or: [{ firstName: rx }, { lastName: rx }] }).select('_id').lean(),
        Subject.find({ name: rx }).select('_id').lean(),
      ])
      const qOr = { $or: [{ title: rx }, { teacher: { $in: teachers.map((t) => t._id) } }, { subject: { $in: subjects.map((x) => x._id) } }] }
      filter.$and = [...(filter.$and || []), qOr]
    }
    const [docs, hiddenCount] = await Promise.all([
      populateNote(LessonNote.find(filter).select('-content').sort({ updatedAt: -1 }).limit(300)).lean(),
      LessonNote.countDocuments({ visibleOn: 'syllabus', syllabusHidden: { $ne: null } }),
    ])
    res.json({ items: docs.map(noteRow), hidden: hiddenCount })
  } catch (err) { sendError(res, err) }
})

router.get('/notes/:id', guard, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) throw fail(400, 'Invalid note ID')
    const n = await populateNote(LessonNote.findById(req.params.id)).lean()
    if (!n) throw fail(404, 'Note not found')
    res.json({ ...noteRow(n), content: n.content || '', visibleOn: n.visibleOn || [] })
  } catch (err) { sendError(res, err) }
})

router.patch('/notes/:id', guard, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) throw fail(400, 'Invalid note ID')
    const doc = await LessonNote.findById(req.params.id)
    if (!doc) throw fail(404, 'Note not found')
    const u = req.adminUser
    doc.syllabusHidden = req.body.hidden
      ? { by: u.displayName || u.username, note: String(req.body.note || '').trim().slice(0, 300) || undefined, at: new Date() }
      : undefined
    await doc.save()
    try {
      await AuditLog.create({
        actor: { id: u._id, name: u.displayName || u.username, portal: u.portal },
        action: 'update', collection: 'lessonNote', docId: String(doc._id),
        label: `${doc.title} · ${req.body.hidden ? 'hidden from' : 'shown on'} Syllabus`, fields: ['syllabusHidden'],
      })
    } catch (err) { console.error('audit log failed', err.message) }
    const n = await populateNote(LessonNote.findById(doc._id).select('-content')).lean()
    res.json(noteRow(n))
  } catch (err) { sendError(res, err) }
})

// ── Syllabus by programme ─────────────────────────────────────────────────────

const actorName = (req) => req.adminUser.displayName || req.adminUser.username

router.get('/curriculum/topics', guard, async (req, res) => {
  try {
    const subject = String(req.query.subject || '')
    if (!C.isSubject(subject)) throw fail(400, 'Unknown subject')
    const docs = await SubjectTopics.find({ subject }).lean()
    const forms = Object.fromEntries(C.FORMS.map((f) => [f, { topics: [], isDemo: false, updatedAt: null, updatedBy: null }]))
    for (const d of docs) forms[d.form] = { topics: d.topics, isDemo: !!d.isDemo, updatedAt: d.updatedAt, updatedBy: d.updatedBy }
    res.json({ subject, forms })
  } catch (err) { sendError(res, err) }
})

router.put('/curriculum/topics', guard, async (req, res) => {
  try {
    const { subject, form } = req.body
    if (!C.isSubject(subject)) throw fail(400, 'Unknown subject')
    if (!C.FORMS.includes(form)) throw fail(400, 'Unknown form')
    const topics = (Array.isArray(req.body.topics) ? req.body.topics : []).slice(0, 80)
      .map((t) => ({
        ...(t._id && mongoose.isValidObjectId(t._id) ? { _id: t._id } : {}),
        title: String(t.title || '').trim().slice(0, 200),
      }))
      .filter((t) => t.title)
    // Keeping _ids keeps teachers' ticks attached to topics that were only renamed or moved.
    const doc = await SubjectTopics.findOneAndUpdate(
      { subject, form },
      { $set: { topics, isDemo: false, updatedBy: actorName(req) } },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    ).lean()
    res.json(doc)
  } catch (err) { sendError(res, err) }
})

function cleanResource(b) {
  if (!C.isSubject(b.subject)) throw fail(400, 'Unknown subject')
  if (!['material', 'outline', 'assignment'].includes(b.kind)) throw fail(400, 'Unknown section')
  const title = String(b.title || '').trim().slice(0, 160)
  if (!title) throw fail(400, 'Enter a title')
  const url = String(b.url || '').trim()
  if (url && !/^https?:\/\//i.test(url)) throw fail(400, 'Links must start with http:// or https://')
  const due = b.dueDate ? new Date(b.dueDate) : null
  return {
    subject: b.subject, kind: b.kind, title,
    form: C.FORMS.includes(b.form) ? b.form : null,
    description: String(b.description || '').trim().slice(0, 2000) || undefined,
    url: url || undefined,
    fileName: String(b.fileName || '').trim().slice(0, 160) || undefined,
    dueDate: due && !Number.isNaN(due.getTime()) ? due : null,
  }
}

router.get('/curriculum/resources', guard, async (req, res) => {
  try {
    const filter = {}
    if (C.isSubject(req.query.subject)) filter.subject = req.query.subject
    if (['material', 'outline', 'assignment'].includes(req.query.kind)) filter.kind = req.query.kind
    res.json({ items: await SubjectResource.find(filter).sort({ createdAt: -1 }).limit(500).lean() })
  } catch (err) { sendError(res, err) }
})

router.post('/curriculum/resources', guard, async (req, res) => {
  try {
    const doc = await SubjectResource.create({ ...cleanResource(req.body), createdBy: actorName(req) })
    res.status(201).json(doc.toObject())
  } catch (err) { sendError(res, err) }
})

router.put('/curriculum/resources/:id', guard, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) throw fail(400, 'Invalid ID')
    const doc = await SubjectResource.findByIdAndUpdate(req.params.id, { $set: cleanResource(req.body) }, { new: true }).lean()
    if (!doc) throw fail(404, 'Not found')
    res.json(doc)
  } catch (err) { sendError(res, err) }
})

router.delete('/curriculum/resources/:id', guard, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) throw fail(400, 'Invalid ID')
    const doc = await SubjectResource.findByIdAndDelete(req.params.id).lean()
    if (!doc) throw fail(404, 'Not found')
    res.json({ ok: true })
  } catch (err) { sendError(res, err) }
})

router.get('/curriculum/completion', guard, async (req, res) => {
  try {
    const year = /^\d{4}\/\d{2}$/.test(req.query.year || '') ? req.query.year : academicYearOf()
    const filter = { academicYear: year }
    if (C.programByName(req.query.program)) filter.program = req.query.program
    if (C.FORMS.includes(req.query.form)) filter.form = req.query.form
    if (C.isSubject(req.query.subject)) filter.subject = req.query.subject
    if (req.query.q) filter.teacherName = new RegExp(escapeRegex(String(req.query.q)), 'i')

    const records = await TopicCompletion.find(filter).populate('class', 'name department yearGroup').lean()
    const pairs = [...new Set(records.map((r) => `${r.subject}|${r.form}`))].map((k) => { const [subject, form] = k.split('|'); return { subject, form } })
    const topicDocs = pairs.length ? await SubjectTopics.find({ $or: pairs }).lean() : []
    const topicIds = Object.fromEntries(topicDocs.map((d) => [`${d.subject}|${d.form}`, new Set(d.topics.map((t) => String(t._id)))]))

    const rows = records.filter((r) => r.class).map((r) => {
      const ids = topicIds[`${r.subject}|${r.form}`] || new Set()
      const done = r.completed.filter((c) => ids.has(String(c.topic))).length
      const last = r.completed.reduce((m, c) => (c.at && (!m || c.at > m) ? c.at : m), null)
      return {
        _id: r._id, teacher: r.teacher, teacherName: r.teacherName, subject: r.subject,
        class: r.class, form: r.form, program: r.program,
        done, total: ids.size, percent: ids.size ? Math.round((done / ids.size) * 100) : 0,
        lastTicked: last, updatedAt: r.updatedAt,
      }
    }).sort((a, b) => (a.teacherName || '').localeCompare(b.teacherName || '') || a.class.name.localeCompare(b.class.name, undefined, { numeric: true }))

    res.json({ academicYear: year, rows })
  } catch (err) { sendError(res, err) }
})

router.patch('/curriculum/completion/:id', guard, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) throw fail(400, 'Invalid ID')
    if (!mongoose.isValidObjectId(req.body.teacherId)) throw fail(400, 'Choose a teacher')
    const [doc, t] = await Promise.all([
      TopicCompletion.findById(req.params.id),
      Teacher.findById(req.body.teacherId).select('firstName lastName').lean(),
    ])
    if (!doc) throw fail(404, 'Record not found')
    if (!t) throw fail(400, 'That teacher no longer exists')
    const from = doc.teacherName
    doc.teacher = t._id
    doc.teacherName = `${t.firstName} ${t.lastName}`
    await doc.save()
    try {
      const u = req.adminUser
      await AuditLog.create({
        actor: { id: u._id, name: actorName(req), portal: u.portal },
        action: 'update', collection: 'topicCompletion', docId: String(doc._id),
        label: `${doc.subject} · ${from} → ${doc.teacherName}`, fields: ['teacher'],
      })
    } catch (err) { console.error('audit log failed', err.message) }
    res.json({ ok: true, teacherName: doc.teacherName })
  } catch (err) { sendError(res, err) }
})

module.exports = router
