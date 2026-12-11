/**
 * teacherPortal.js -- Teacher Portal API routes
 *
 * Mount in index.js as:
 *   app.use('/api/portal', require('./routes/teacherPortal'))
 *
 * All routes check that the requesting teacher owns the class they are
 * reading/writing (via ?teacherId= query or body.teacherId).
 * HOD routes accept any class in their department.
 */

const express = require('express');
const router  = express.Router();
const { requireUser, mustBeSelf } = require('../middleware/auth');

// Signed-in teacher only. The ownership checks below trust teacherId, so it
// must be the caller's own: query/body teacherId and the :id in
// /teacher/:id/* and /hod/:id/* are all bound to the session token.
router.use(requireUser('teacher'));
router.use(mustBeSelf({ query: ['teacherId'], body: ['teacherId', 'markedBy', 'updatedBy'] }));
router.use(['/teacher/:id', '/hod/:id'], (req, res, next) => mustBeSelf({ params: ['id'] })(req, res, next));

const {
  Teacher, Student, Subject,
  AchiClass, Timetable,
  ClassAttendance, ClassAssessment, RosterDoc, LessonNote,
} = require('../schema')
const TT = require('../utils/timetable')

// ---------------------------------------------------------------------------
// HELPERS
// ---------------------------------------------------------------------------

// Minimal auth guard: teacher must exist and own the class (or be HOD of dept)
async function resolveTeacher(teacherId) {
  if (!teacherId) return null
  return Teacher.findById(teacherId).select('-password').lean()
}

function ownsClass(teacher, cls) {
  if (!teacher || !cls) return false
  // Class teacher of that exact class
  if (cls.classTeacher && cls.classTeacher.toString() === teacher._id.toString()) return true
  // HOD / assistant of the department
  if (['hod','hod_assistant'].includes(teacher.role) && cls.department === teacher.department) return true
  return false
}

// ---------------------------------------------------------------------------
// TEACHER PROFILE
//   GET /api/portal/teacher/:id/profile
// ---------------------------------------------------------------------------

router.get('/teacher/:id/profile', async (req, res) => {
  try {
    const teacher = await Teacher.findById(req.params.id)
      .select('-password')
      .populate('classTeacherOf', 'name department yearGroup')
      .populate('subject', 'name code')
      .lean()
    if (!teacher) return res.status(404).json({ error: 'Not found' })
    res.json(teacher)
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// ---------------------------------------------------------------------------
// CLASS STUDENTS
//   GET /api/portal/class/:classId/students?teacherId=
//   Returns the full student list for this class (for populating pickers).
// ---------------------------------------------------------------------------

router.get('/class/:classId/students', async (req, res) => {
  try {
    const cls     = await AchiClass.findById(req.params.classId).lean()
    const teacher = await resolveTeacher(req.query.teacherId)
    if (!cls || !ownsClass(teacher, cls)) return res.status(403).json({ error: 'Forbidden' })

    const students = await Student.find({ _id: { $in: cls.students } })
      .select('firstName lastName studentId gender house classLevel prefectPosition _id')
      .sort({ lastName: 1 })
      .lean()
    res.json(students)
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// ---------------------------------------------------------------------------
// CLASS REGISTER (ATTENDANCE)
//   GET  /api/portal/class/:classId/register?date=YYYY-MM-DD&teacherId=
//   POST /api/portal/class/:classId/register
//        body: { teacherId, date, records: [{ studentId, status }] }
// ---------------------------------------------------------------------------

router.get('/class/:classId/register', async (req, res) => {
  try {
    const cls     = await AchiClass.findById(req.params.classId).lean()
    const teacher = await resolveTeacher(req.query.teacherId)
    if (!cls || !ownsClass(teacher, cls)) return res.status(403).json({ error: 'Forbidden' })

    const query = { class: cls._id }
    if (req.query.date) {
      const d = new Date(req.query.date)
      const next = new Date(d); next.setDate(next.getDate() + 1)
      query.date = { $gte: d, $lt: next }
    }

    const records = await ClassAttendance.find(query)
      .populate('records.student', 'firstName lastName studentId')
      .sort({ date: -1 })
      .lean()

    // Also return class student list for the register grid
    const students = await Student.find({ _id: { $in: cls.students } })
      .select('firstName lastName studentId _id')
      .lean()

    res.json({ records, students })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

router.post('/class/:classId/register', async (req, res) => {
  try {
    const cls     = await AchiClass.findById(req.params.classId).lean()
    const teacher = await resolveTeacher(req.body.teacherId)
    if (!cls || !ownsClass(teacher, cls)) return res.status(403).json({ error: 'Forbidden' })

    const date = new Date(req.body.date)
    const next = new Date(date); next.setDate(next.getDate() + 1)

    const doc = await ClassAttendance.findOneAndUpdate(
      { class: cls._id, date: { $gte: date, $lt: next } },
      {
        class:    cls._id,
        date,
        markedBy: teacher._id,
        records:  req.body.records || [],
      },
      { upsert: true, new: true }
    )
    res.json(doc)
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// ---------------------------------------------------------------------------
// CLASS ROSTER (rich-text)
//   GET /api/portal/class/:classId/roster?teacherId=
//   PUT /api/portal/class/:classId/roster
//       body: { teacherId, title, content }
// ---------------------------------------------------------------------------

router.get('/class/:classId/roster', async (req, res) => {
  try {
    const cls     = await AchiClass.findById(req.params.classId).lean()
    const teacher = await resolveTeacher(req.query.teacherId)
    if (!cls || !ownsClass(teacher, cls)) return res.status(403).json({ error: 'Forbidden' })

    const roster = await RosterDoc.findOne({ class: cls._id }).lean()
    res.json(roster || { class: cls._id, title: 'Class Roster', content: '' })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

router.put('/class/:classId/roster', async (req, res) => {
  try {
    const cls     = await AchiClass.findById(req.params.classId).lean()
    const teacher = await resolveTeacher(req.body.teacherId)
    if (!cls || !ownsClass(teacher, cls)) return res.status(403).json({ error: 'Forbidden' })

    const doc = await RosterDoc.findOneAndUpdate(
      { class: cls._id },
      { class: cls._id, title: req.body.title || 'Class Roster', content: req.body.content || '', updatedBy: teacher._id },
      { upsert: true, new: true }
    )
    res.json(doc)
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// ---------------------------------------------------------------------------
// CLASS ASSESSMENTS
//   GET  /api/portal/class/:classId/assessments?teacherId=
//   POST /api/portal/assessments
//        body: { teacherId, name, type, customType, maxScore, subjectId, classId, date }
//   GET  /api/portal/assessments/:id?teacherId=
//   PATCH /api/portal/assessments/:id/scores
//        body: { teacherId, scores: [{ studentId, score }] }
// ---------------------------------------------------------------------------

router.get('/class/:classId/assessments', async (req, res) => {
  try {
    const cls     = await AchiClass.findById(req.params.classId).lean()
    const teacher = await resolveTeacher(req.query.teacherId)
    if (!cls || !ownsClass(teacher, cls)) return res.status(403).json({ error: 'Forbidden' })

    const list = await ClassAssessment.find({ class: cls._id })
      .populate('subject', 'name code')
      .populate('scores.student', 'firstName lastName studentId')
      .sort({ date: -1 })
      .lean()
    res.json(list)
  } catch (err) { res.status(500).json({ error: err.message }) }
})

router.post('/assessments', async (req, res) => {
  try {
    const cls     = await AchiClass.findById(req.body.classId).lean()
    const teacher = await resolveTeacher(req.body.teacherId)
    if (!cls || !ownsClass(teacher, cls)) return res.status(403).json({ error: 'Forbidden' })

    const doc = await ClassAssessment.create({
      name:       req.body.name,
      type:       req.body.type,
      customType: req.body.customType || undefined,
      maxScore:   req.body.maxScore,
      subject:    req.body.subjectId || undefined,
      class:      cls._id,
      date:       req.body.date || new Date(),
      createdBy:  teacher._id,
    })
    res.status(201).json(doc)
  } catch (err) { res.status(500).json({ error: err.message }) }
})

router.get('/assessments/:id', async (req, res) => {
  try {
    const doc = await ClassAssessment.findById(req.params.id)
      .populate('subject', 'name code')
      .populate('scores.student', 'firstName lastName studentId')
      .lean()
    if (!doc) return res.status(404).json({ error: 'Not found' })

    const cls     = await AchiClass.findById(doc.class).lean()
    const teacher = await resolveTeacher(req.query.teacherId)
    if (!ownsClass(teacher, cls)) return res.status(403).json({ error: 'Forbidden' })

    res.json(doc)
  } catch (err) { res.status(500).json({ error: err.message }) }
})

router.patch('/assessments/:id/scores', async (req, res) => {
  try {
    const doc     = await ClassAssessment.findById(req.params.id).lean()
    if (!doc) return res.status(404).json({ error: 'Not found' })
    const cls     = await AchiClass.findById(doc.class).lean()
    const teacher = await resolveTeacher(req.body.teacherId)
    if (!ownsClass(teacher, cls)) return res.status(403).json({ error: 'Forbidden' })

    // Upsert each score entry
    const scores = req.body.scores || []
    const updated = await ClassAssessment.findByIdAndUpdate(
      doc._id,
      { $set: { scores } },
      { new: true }
    ).populate('scores.student', 'firstName lastName studentId')

    res.json(updated)
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// ---------------------------------------------------------------------------
// TEACHER SCHEDULE (timetable aggregated to their own periods only)
//   GET /api/portal/teacher/:id/schedule?term=Term+1
// ---------------------------------------------------------------------------

router.get('/teacher/:id/schedule', async (req, res) => {
  try {
    const teacher = await Teacher.findById(req.params.id).select('-password').lean()
    if (!teacher) return res.status(404).json({ error: 'Not found' })

    const term = req.query.term || 'Term 1'

    // Find all timetables that have a period taught by this teacher
    // Drafts stay with the department until the HOD publishes them.
    const timetables = await Timetable.find({ term, published: { $ne: false } })
      .populate('class', 'name department yearGroup')
      .populate('periods.subject', 'name')
      .lean()

    // Filter periods to only this teacher's
    const schedule = {}  // day -> [{ startTime, endTime, subject, class }]
    for (const tt of timetables) {
      for (const p of tt.periods) {
        if (p.teacher && p.teacher.toString() === teacher._id.toString()) {
          if (!schedule[p.day]) schedule[p.day] = []
          schedule[p.day].push({
            startTime: p.startTime,
            endTime:   p.endTime,
            subject:   p.subject,
            class:     tt.class,
          })
        }
      }
    }

    // Sort each day's periods by startTime
    for (const day of Object.keys(schedule)) {
      schedule[day].sort((a, b) => a.startTime.localeCompare(b.startTime))
    }

    res.json({ teacher: { _id: teacher._id, firstName: teacher.firstName, lastName: teacher.lastName, department: teacher.department }, term, schedule })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// ---------------------------------------------------------------------------
// LESSON NOTES
//   GET  /api/portal/teacher/:id/lesson-notes?term=
//   POST /api/portal/lesson-notes
//        body: { teacherId, subjectId, classId, term, title, content, visibleOn }
//   PUT  /api/portal/lesson-notes/:id
// ---------------------------------------------------------------------------

router.get('/teacher/:id/lesson-notes', async (req, res) => {
  try {
    const query = { teacher: req.params.id }
    if (req.query.term) query.term = req.query.term

    const notes = await LessonNote.find(query)
      .populate('subject', 'name code')
      .populate('class', 'name')
      .sort({ createdAt: -1 })
      .lean()
    res.json(notes)
  } catch (err) { res.status(500).json({ error: err.message }) }
})

router.post('/lesson-notes', async (req, res) => {
  try {
    const teacher = await resolveTeacher(req.body.teacherId)
    if (!teacher) return res.status(403).json({ error: 'Forbidden' })

    const doc = await LessonNote.create({
      teacher:   teacher._id,
      subject:   req.body.subjectId || undefined,
      class:     req.body.classId   || undefined,
      term:      req.body.term      || 'Term 1',
      title:     req.body.title,
      content:   req.body.content   || '',
      visibleOn: req.body.visibleOn || ['syllabus','library'],
    })
    res.status(201).json(doc)
  } catch (err) { res.status(500).json({ error: err.message }) }
})

router.put('/lesson-notes/:id', async (req, res) => {
  try {
    const doc = await LessonNote.findById(req.params.id).lean()
    if (!doc) return res.status(404).json({ error: 'Not found' })

    const teacher = await resolveTeacher(req.body.teacherId)
    if (!teacher || doc.teacher.toString() !== teacher._id.toString()) {
      return res.status(403).json({ error: 'Forbidden' })
    }

    const updated = await LessonNote.findByIdAndUpdate(
      doc._id,
      { title: req.body.title, content: req.body.content, visibleOn: req.body.visibleOn, term: req.body.term },
      { new: true }
    )
    res.json(updated)
  } catch (err) { res.status(500).json({ error: err.message }) }
})

//   DELETE /api/portal/lesson-notes/:id?teacherId=   (author only)
router.delete('/lesson-notes/:id', async (req, res) => {
  try {
    const doc = await LessonNote.findById(req.params.id).select('teacher').lean()
    if (!doc) return res.status(404).json({ error: 'Not found' })
    const teacher = await resolveTeacher(req.query.teacherId)
    if (!teacher || doc.teacher.toString() !== teacher._id.toString()) {
      return res.status(403).json({ error: 'You can only delete your own notes' })
    }
    await LessonNote.deleteOne({ _id: doc._id })
    res.json({ ok: true })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// ---------------------------------------------------------------------------
// HOD: class list for their department
//   GET /api/portal/hod/:id/classes?yearGroup=SHS+1
// ---------------------------------------------------------------------------

router.get('/hod/:id/classes', async (req, res) => {
  try {
    const teacher = await Teacher.findById(req.params.id).select('-password').lean()
    if (!teacher || !['hod','hod_assistant'].includes(teacher.role)) {
      return res.status(403).json({ error: 'Forbidden' })
    }

    const query = { department: teacher.department }
    if (req.query.yearGroup) query.yearGroup = req.query.yearGroup

    const classes = await AchiClass.find(query)
      .populate('classTeacher', 'firstName lastName staffId')
      .sort({ yearGroup: 1, name: 1 })
      .lean()
    res.json(classes)
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// ---------------------------------------------------------------------------
// HOD TIMETABLE BUILDER
//   GET  /hod/:id/subjects                      department + core subjects
//   GET  /hod/:id/teachers?scope=all            department (or all) teachers
//   GET  /hod/:id/department?term=              Department page: teachers + load, classes
//   GET  /hod/:id/timetables?term=              status of every class in the department
//   GET  /hod/:id/busy?term=&exclude=classId    when each teacher is booked elsewhere
//   GET  /hod/:id/timetable/:classId?term=      one class's timetable
//   PUT  /hod/:id/timetable/:classId            save (draft or publish)
//        body: { term, slots, periods: [{ day, startTime, subject, teacher, label }], publish, allowClashes }
// ---------------------------------------------------------------------------

async function loadHod(id) {
  const hod = await Teacher.findById(id).select('-password').lean()
  return hod && ['hod', 'hod_assistant'].includes(hod.role) ? hod : null
}

async function hodClass(req) {
  const hod = await loadHod(req.params.id)
  if (!hod) return { error: [403, 'The Timetable Builder is for HODs and HOD assistants'] }
  if (!/^[a-f\d]{24}$/i.test(req.params.classId)) return { error: [404, 'Class not found'] }
  const cls = await AchiClass.findById(req.params.classId).lean()
  if (!cls) return { error: [404, 'Class not found'] }
  if (cls.department !== hod.department) return { error: [403, 'That class is in another department'] }
  return { hod, cls }
}

const termOf = (t) => (TT.TERMS.includes(t) ? t : null)
const teacherName = (t) => (t ? `${t.firstName || ''} ${t.lastName || ''}`.trim() : '')

// Every other class's periods for a term, for clash checks.
async function otherTimetables(term, excludeClassId) {
  const rows = await Timetable.find({ term, class: { $ne: excludeClassId } })
    .select('class periods')
    .populate('class', 'name')
    .lean()
  return rows.map((r) => ({ classId: String(r.class?._id || r.class), className: r.class?.name || 'another class', periods: r.periods }))
}

router.get('/hod/:id/subjects', async (req, res) => {
  try {
    const hod = await loadHod(req.params.id)
    if (!hod) return res.status(403).json({ error: 'Forbidden' })
    const subjects = await Subject.find({
      $or: [{ departments: hod.department }, { departments: { $size: 0 } }, { departments: { $exists: false } }],
    }).select('name code departments').sort({ name: 1 }).lean()
    res.json(subjects.map((s) => ({ _id: s._id, name: s.name, code: s.code, core: !s.departments?.length })))
  } catch (err) { res.status(500).json({ error: err.message }) }
})

router.get('/hod/:id/teachers', async (req, res) => {
  try {
    const hod = await loadHod(req.params.id)
    if (!hod) return res.status(403).json({ error: 'Forbidden' })
    const query = req.query.scope === 'all'
      ? { status: { $nin: ['Retired', 'Resigned'] } }
      : { department: hod.department }
    const teachers = await Teacher.find(query)
      .select('firstName lastName staffId department yearGroup role subject status')
      .populate('subject', 'name code')
      .sort({ lastName: 1, firstName: 1 })
      .lean()
    res.json(teachers)
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// Department overview for the HOD's Department page: every teacher with their
// contacts and teaching load for the term (from all timetables, drafts
// included, so the HOD sees the load they are planning), plus each class's
// form teacher and timetable status.
router.get('/hod/:id/department', async (req, res) => {
  try {
    const hod = await loadHod(req.params.id)
    if (!hod) return res.status(403).json({ error: 'Forbidden' })
    const term = termOf(req.query.term) || 'Term 1'
    const [teachers, classes] = await Promise.all([
      Teacher.find({ department: hod.department })
        .select('firstName lastName staffId department yearGroup role subject subjects status email phone photo gender qualification')
        .populate('subject', 'name code')
        .sort({ lastName: 1, firstName: 1 })
        .lean(),
      AchiClass.find({ department: hod.department })
        .select('name yearGroup classTeacher students')
        .populate('classTeacher', 'firstName lastName')
        .lean(),
    ])
    const ids = teachers.map((t) => t._id)
    const timetables = await Timetable.find({ term, $or: [{ 'periods.teacher': { $in: ids } }, { class: { $in: classes.map((c) => c._id) } }] })
      .select('class slots periods published updatedAt')
      .populate('class', 'name')
      .populate('periods.subject', 'name')
      .populate('periods.teacher', 'firstName lastName')
      .lean()

    const load = {}
    for (const tt of timetables) {
      for (const p of tt.periods) {
        if (!p.teacher?._id) continue
        const l = (load[p.teacher._id] ||= { periods: 0, days: {}, classes: new Set(), subjects: new Set() })
        l.periods += 1
        l.days[p.day] = (l.days[p.day] || 0) + 1
        if (tt.class?.name) l.classes.add(tt.class.name)
        if (p.subject?.name) l.subjects.add(p.subject.name)
      }
    }
    const byClass = new Map(timetables.map((tt) => [String(tt.class?._id || tt.class), tt]))
    // What each class is taught, and by whom: one row per subject (or activity) and teacher.
    const lessonsOf = (tt) => {
      const rows = new Map()
      const days = {}
      for (const p of tt.periods) {
        days[p.day] = (days[p.day] || 0) + 1
        const subject = p.subject?.name || p.label || 'Unassigned'
        const key = `${subject}|${p.teacher?._id || ''}`
        const row = rows.get(key) || { subject, teacher: teacherName(p.teacher), teacherId: p.teacher?._id || null, periods: 0, activity: !p.subject && !!p.label }
        row.periods += 1
        rows.set(key, row)
      }
      return { days, subjects: [...rows.values()].sort((a, b) => b.periods - a.periods || a.subject.localeCompare(b.subject)) }
    }
    const formOf = {}
    for (const c of classes) if (c.classTeacher?._id) (formOf[c.classTeacher._id] ||= []).push(c.name)

    const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true })
    res.json({
      department: hod.department,
      term,
      teachers: teachers.map((t) => {
        const l = load[t._id]
        return {
          ...t,
          load: {
            periods: l?.periods || 0,
            days: l?.days || {},
            classes: l ? [...l.classes].sort(byName) : [],
            subjects: l ? [...l.subjects].sort(byName) : [],
          },
          formClasses: (formOf[t._id] || []).sort(byName),
        }
      }),
      classes: classes.sort((a, b) => byName(a.name, b.name)).map((c) => {
        const tt = byClass.get(String(c._id))
        const lessons = tt ? TT.slotsFor(tt).filter((s) => s.kind === 'lesson').length * TT.DAYS.length : 0
        return {
          _id: c._id,
          name: c.name,
          yearGroup: c.yearGroup,
          students: c.students?.length || 0,
          classTeacher: c.classTeacher ? teacherName(c.classTeacher) : '',
          classTeacherId: c.classTeacher?._id || null,
          timetable: !tt ? 'none' : tt.published === false ? 'draft' : 'published',
          filled: tt?.periods.length || 0,
          total: lessons,
          updatedAt: tt?.updatedAt || null,
          ...(tt ? lessonsOf(tt) : { days: {}, subjects: [] }),
        }
      }),
    })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

router.get('/hod/:id/timetables', async (req, res) => {
  try {
    const hod = await loadHod(req.params.id)
    if (!hod) return res.status(403).json({ error: 'Forbidden' })
    const term = termOf(req.query.term) || 'Term 1'
    const classes = await AchiClass.find({ department: hod.department }).select('_id').lean()
    const rows = await Timetable.find({ term, class: { $in: classes.map((c) => c._id) } })
      .select('class slots periods published updatedAt')
      .lean()
    res.json(rows.map((r) => {
      const lessons = TT.slotsFor(r).filter((s) => s.kind === 'lesson').length
      return {
        classId: r.class,
        filled: r.periods.length,
        total: lessons * TT.DAYS.length,
        published: r.published !== false,
        updatedAt: r.updatedAt,
      }
    }))
  } catch (err) { res.status(500).json({ error: err.message }) }
})

router.get('/hod/:id/busy', async (req, res) => {
  try {
    const hod = await loadHod(req.params.id)
    if (!hod) return res.status(403).json({ error: 'Forbidden' })
    const term = termOf(req.query.term) || 'Term 1'
    const exclude = /^[a-f\d]{24}$/i.test(req.query.exclude || '') ? req.query.exclude : null
    const busy = {}
    for (const o of await otherTimetables(term, exclude)) {
      for (const p of o.periods) {
        if (!p.teacher) continue
        ;(busy[p.teacher] ||= []).push({ day: p.day, start: p.startTime, end: p.endTime, className: o.className })
      }
    }
    res.json(busy)
  } catch (err) { res.status(500).json({ error: err.message }) }
})

router.get('/hod/:id/timetable/:classId', async (req, res) => {
  try {
    const { error, cls } = await hodClass(req)
    if (error) return res.status(error[0]).json({ error: error[1] })
    const term = termOf(req.query.term) || 'Term 1'
    const tt = await Timetable.findOne({ class: cls._id, term })
      .populate('periods.subject', 'name code')
      .populate('periods.teacher', 'firstName lastName staffId')
      .populate('updatedBy', 'firstName lastName')
      .lean()
    if (!tt) return res.json({ class: cls._id, term, exists: false, published: false, slots: TT.DEFAULT_SLOTS, periods: [] })
    res.json({
      ...tt,
      exists: true,
      published: tt.published !== false,
      slots: TT.slotsFor(tt),
      updatedByName: teacherName(tt.updatedBy),
    })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

router.put('/hod/:id/timetable/:classId', async (req, res) => {
  try {
    const { error, hod, cls } = await hodClass(req)
    if (error) return res.status(error[0]).json({ error: error[1] })

    const term = termOf(req.body.term)
    if (!term) return res.status(400).json({ error: 'Choose Term 1, Term 2 or Term 3' })

    const sl = TT.normaliseSlots(req.body.slots || TT.DEFAULT_SLOTS)
    if (sl.error) return res.status(400).json({ error: sl.error })
    const pr = TT.normalisePeriods(req.body.periods || [], sl.slots)
    if (pr.error) return res.status(400).json({ error: pr.error })

    // Every subject and teacher named must exist. A teacher with no subject
    // chosen teaches their own.
    const teacherIds = [...new Set(pr.periods.map((p) => p.teacher).filter(Boolean))]
    const subjectIds = [...new Set(pr.periods.map((p) => p.subject).filter(Boolean))]
    const [teachers, subjectCount] = await Promise.all([
      Teacher.find({ _id: { $in: teacherIds } }).select('subject').lean(),
      Subject.countDocuments({ _id: { $in: subjectIds } }),
    ])
    if (teachers.length !== teacherIds.length) return res.status(400).json({ error: 'A chosen teacher no longer exists' })
    if (subjectCount !== subjectIds.length) return res.status(400).json({ error: 'A chosen subject no longer exists' })
    const ownSubject = new Map(teachers.map((t) => [String(t._id), t.subject ? String(t.subject) : null]))
    for (const p of pr.periods) if (p.teacher && !p.subject && !p.label && ownSubject.get(p.teacher)) p.subject = ownSubject.get(p.teacher)

    // A teacher can't be in two classes at once. Drafts may be saved with
    // clashes when the HOD says so; a published timetable may not have any.
    const publish = req.body.publish === true
    const clashes = TT.findClashes(pr.periods, await otherTimetables(term, cls._id))
    if (clashes.length && (publish || req.body.allowClashes !== true)) {
      return res.status(409).json({
        error: publish
          ? `Can't publish: ${clashes.length} ${clashes.length === 1 ? 'period clashes' : 'periods clash'} with other classes`
          : `${clashes.length} ${clashes.length === 1 ? 'period clashes' : 'periods clash'} with other classes`,
        clashes,
      })
    }

    const existing = await Timetable.findOne({ class: cls._id, term }).select('published publishedAt createdBy').lean()
    // Saving a published timetable keeps it published (teachers see the latest
    // version) unless the HOD unpublishes it, or it now has clashes: a
    // published timetable never does, so it goes back to being a draft.
    const published = publish ? true
      : req.body.unpublish === true || clashes.length ? false
        : existing ? existing.published !== false : false
    const doc = await Timetable.findOneAndUpdate(
      { class: cls._id, term },
      {
        $set: {
          class: cls._id, term,
          slots: sl.slots,
          periods: pr.periods,
          updatedBy: hod._id,
          published,
          ...(publish ? { publishedAt: new Date() } : {}),
        },
        $setOnInsert: { createdBy: hod._id },
      },
      { upsert: true, new: true },
    )
      .populate('periods.subject', 'name code')
      .populate('periods.teacher', 'firstName lastName staffId')
      .lean()
    res.json({ ...doc, exists: true, published: doc.published !== false, slots: TT.slotsFor(doc), clashes, updatedByName: teacherName(hod) })
  } catch (err) { res.status(500).json({ error: err.message }) }
})


// HOD: appoint / stand down an HOD assistant in their own department
//   PATCH /api/portal/hod/:id/teachers/:teacherId/role   body: { role: 'teacher'|'hod_assistant' }
// Only the HOD (not the assistant) may do this; appointing a HOD is Management's job.

const HOD_ASSIGNABLE = ['teacher', 'hod_assistant']

router.patch('/hod/:id/teachers/:teacherId/role', async (req, res) => {
  try {
    const { role } = req.body
    if (!HOD_ASSIGNABLE.includes(role)) {
      return res.status(400).json({ error: 'A HOD can set a teacher to "teacher" or "hod_assistant". Ask Management to appoint a HOD.' })
    }
    const hod = await Teacher.findById(req.params.id).select('role department').lean()
    if (!hod || hod.role !== 'hod') return res.status(403).json({ error: 'Only the Head of Department can change roles' })
    if (String(req.params.teacherId) === String(hod._id)) return res.status(400).json({ error: "You can't change your own role" })

    const target = await Teacher.findById(req.params.teacherId).select('role department firstName lastName')
    if (!target) return res.status(404).json({ error: 'Teacher not found' })
    if (target.department !== hod.department) return res.status(403).json({ error: 'That teacher is not in your department' })
    if (target.role === 'hod') return res.status(403).json({ error: 'Only Management can change another HOD' })

    target.role = role
    await target.save()
    res.json({ _id: target._id, role: target.role, name: `${target.firstName} ${target.lastName}` })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

module.exports = router
