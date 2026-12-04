/**
 * utils/syllabus.js — shared by the public, Teacher Portal and Academics
 * syllabus routes: input cleaning, term/week maths and progress.
 */

const FORMS    = ['SHS 1', 'SHS 2', 'SHS 3']
const TERMS    = ['Term 1', 'Term 2', 'Term 3']
const PROGRAMS = ['General Science', 'General Arts', 'Home Economics', 'Visual Arts', 'Agriculture', 'All']
const ATTACH_TYPES = new Set(['pdf', 'image', 'doc', 'link', 'video', 'audio'])
const WEEK = 7 * 24 * 60 * 60 * 1000

const fail = (status, message) => Object.assign(new Error(message), { status })

const strList = (v) => (Array.isArray(v) ? v : String(v || '').split('\n'))
  .map((s) => String(s).trim()).filter(Boolean).slice(0, 40)

function cleanTopics(topics) {
  if (!Array.isArray(topics)) return []
  return topics.slice(0, 60).map((t, i) => ({
    ...(t._id && /^[a-f0-9]{24}$/i.test(String(t._id)) ? { _id: t._id } : {}),
    weekNumber: Number.isFinite(Number(t.weekNumber)) && Number(t.weekNumber) > 0 ? Math.min(60, Number(t.weekNumber)) : i + 1,
    topicTitle: String(t.topicTitle || '').trim().slice(0, 200),
    subtopics:  strList(t.subtopics),
    objectives: strList(t.objectives),
    resources:  strList(t.resources),
    completed:  !!t.completed,
    completedAt: t.completed ? (t.completedAt || new Date()) : undefined,
  })).filter((t) => t.topicTitle)
}

function cleanAttachments(list) {
  if (!Array.isArray(list)) return []
  return list.slice(0, 20)
    .filter((a) => a && /^https?:\/\//.test(a.url || ''))
    .map((a) => ({ name: String(a.name || 'Attachment').slice(0, 120), url: a.url, type: ATTACH_TYPES.has(a.type) ? a.type : 'link' }))
}

// Checks the fields that identify a syllabus. Returns the cleaned values.
function cleanDetails(body, { partial = false } = {}) {
  const out = {}
  const has = (k) => body[k] !== undefined
  if (!partial || has('subject')) {
    const subject = String(body.subject || '').trim()
    if (!subject) throw fail(400, 'Subject is required')
    out.subject = subject.slice(0, 120)
  }
  if (!partial || has('form')) {
    if (!FORMS.includes(body.form)) throw fail(400, 'Choose a form')
    out.form = body.form
  }
  if (!partial || has('term')) {
    if (!TERMS.includes(body.term)) throw fail(400, 'Choose a term')
    out.term = body.term
  }
  if (!partial || has('academicYear')) {
    if (!/^\d{4}\/\d{2,4}$/.test(String(body.academicYear || ''))) throw fail(400, 'Academic year looks like 2025/26')
    out.academicYear = body.academicYear
  }
  if (!partial || has('program')) {
    const program = body.program || 'All'
    if (!PROGRAMS.includes(program)) throw fail(400, 'Choose a programme')
    out.program = program
  }
  return out
}

// Ghana's academic year runs Sept → July.
function academicYearOf(d = new Date()) {
  const start = d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1
  return `${start}/${String(start + 1).slice(-2)}`
}

// Rough term by month, used when Academics hasn't set term dates.
function estimatedTerm(d = new Date()) {
  const m = d.getMonth()
  if (m >= 8) return 'Term 1'   // Sep–Dec
  if (m <= 3) return 'Term 2'   // Jan–Apr
  return 'Term 3'               // May–Aug
}

const weekOf = (start, d = new Date()) => Math.max(1, Math.floor((d - new Date(start)) / WEEK) + 1)
const weeksIn = (start, end) => Math.max(1, Math.ceil((new Date(end) - new Date(start) + 1) / WEEK))

/**
 * Which term we're in and which week of it, from TermCalendar when set.
 * { academicYear, term, week|null, weeks|null, startDate, endDate, source: 'calendar'|'estimate', inTerm }
 * Between terms it returns the next term to start (week null, inTerm false).
 */
async function termContext(TermCalendar, d = new Date()) {
  const current = await TermCalendar.findOne({ startDate: { $lte: d }, endDate: { $gte: d } }).lean()
  if (current) {
    return {
      academicYear: current.academicYear, term: current.term,
      week: weekOf(current.startDate, d), weeks: weeksIn(current.startDate, current.endDate),
      startDate: current.startDate, endDate: current.endDate, source: 'calendar', inTerm: true,
    }
  }
  const next = await TermCalendar.findOne({ startDate: { $gt: d } }).sort({ startDate: 1 }).lean()
  if (next && next.startDate - d < 120 * 24 * 60 * 60 * 1000) {
    return {
      academicYear: next.academicYear, term: next.term, week: null, weeks: weeksIn(next.startDate, next.endDate),
      startDate: next.startDate, endDate: next.endDate, source: 'calendar', inTerm: false,
    }
  }
  return { academicYear: academicYearOf(d), term: estimatedTerm(d), week: null, weeks: null, startDate: null, endDate: null, source: 'estimate', inTerm: true }
}

/**
 * Coverage of a syllabus against the calendar.
 * expected = topics planned for weeks that have already finished.
 */
function progressOf(topics = [], week = null) {
  const total = topics.length
  const done = topics.filter((t) => t.completed).length
  const expected = week ? topics.filter((t) => (t.weekNumber || 0) < week).length : null
  return {
    done, total,
    pct: total ? Math.round((done / total) * 100) : 0,
    expected,
    behind: expected != null && expected - done >= 2,
  }
}

function sendError(res, err) {
  if (err.status) return res.status(err.status).json({ error: err.message })
  if (err.code === 11000) return res.status(409).json({ error: 'A syllabus for that subject, form, term, year and programme already exists' })
  if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ error: err.message })
  console.error(err)
  res.status(500).json({ error: err.message })
}


// ── Lesson notes on the Syllabus page ─────────────────────────────────────────
// A teacher's note shows under a syllabus when it's marked for the syllabus,
// Academics hasn't hidden it, the term matches, it was written during that
// academic year, and its subject matches (or, with no subject, it's by the
// syllabus's teacher). A note tied to a class must be for that form, and for
// that programme unless the syllabus is for "All".
const escapeRx = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function yearRange(academicYear) {
  const start = Number(String(academicYear || '').slice(0, 4))
  if (!Number.isFinite(start) || start < 2000) return null
  return { $gte: new Date(start, 8, 1), $lt: new Date(start + 1, 8, 1) }
}

async function notesFilterFor(syllabus, { Subject, AchiClass }) {
  const subjects = await Subject.find({ name: new RegExp(`^${escapeRx(syllabus.subject.trim())}$`, 'i') }).select('_id').lean()
  const subjectMatch = [{ subject: { $in: subjects.map((x) => x._id) } }]
  if (syllabus.teacherId) subjectMatch.push({ subject: null, teacher: syllabus.teacherId })

  const classFilter = { yearGroup: syllabus.form }
  if (syllabus.program && syllabus.program !== 'All') classFilter.department = syllabus.program
  const classes = await AchiClass.find(classFilter).select('_id').lean()

  const filter = {
    visibleOn: 'syllabus',
    syllabusHidden: null,
    term: syllabus.term,
    $and: [
      { $or: subjectMatch },
      { $or: [{ class: null }, { class: { $in: classes.map((c) => c._id) } }] },
    ],
  }
  const range = yearRange(syllabus.academicYear)
  if (range) filter.createdAt = range
  return filter
}

module.exports = {
  notesFilterFor,
  FORMS, TERMS, PROGRAMS, fail, strList,
  cleanTopics, cleanAttachments, cleanDetails,
  academicYearOf, estimatedTerm, weekOf, weeksIn, termContext, progressOf, sendError,
}
