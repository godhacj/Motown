// Timetable rules shared by the HOD builder routes (and their tests).
//
// A timetable is one class's week for one term. It has its own period
// structure (slots: lessons and breaks with start/end times) and a list of
// filled periods. A period sits in a lesson slot and holds a subject and/or a
// teacher, or just a label for an activity ("Assembly", "Games").

const DAYS  = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
const TERMS = ['Term 1', 'Term 2', 'Term 3']
const TIME  = /^([01]\d|2[0-3]):[0-5]\d$/
const OBJECT_ID = /^[a-f\d]{24}$/i

const DEFAULT_SLOTS = [
  { start: '07:30', end: '08:10', kind: 'lesson' },
  { start: '08:10', end: '08:50', kind: 'lesson' },
  { start: '08:50', end: '09:30', kind: 'lesson' },
  { start: '09:30', end: '10:10', kind: 'lesson' },
  { start: '10:10', end: '10:30', kind: 'break', label: 'Break' },
  { start: '10:30', end: '11:10', kind: 'lesson' },
  { start: '11:10', end: '11:50', kind: 'lesson' },
  { start: '11:50', end: '12:30', kind: 'lesson' },
  { start: '12:30', end: '13:30', kind: 'break', label: 'Lunch' },
  { start: '13:30', end: '14:10', kind: 'lesson' },
  { start: '14:10', end: '14:50', kind: 'lesson' },
]

const MAX_SLOTS = 16
const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }
const overlaps = (a, b) => toMin(a.start) < toMin(b.end) && toMin(b.start) < toMin(a.end)
const str = (v) => (v == null ? '' : String(v._id || v)).trim()

// The period structure a stored timetable uses: its own slots, or (for older
// timetables saved before slots existed) the lesson times its periods use,
// with a break wherever there is a gap between them.
function slotsFor(tt) {
  if (tt?.slots?.length) return tt.slots.map(({ start, end, kind, label }) => ({ start, end, kind, ...(label ? { label } : {}) }))
  const seen = new Map()
  for (const p of tt?.periods || []) {
    if (TIME.test(p.startTime) && TIME.test(p.endTime) && !seen.has(p.startTime)) seen.set(p.startTime, p.endTime)
  }
  if (!seen.size) return DEFAULT_SLOTS.map((s) => ({ ...s }))
  const lessons = [...seen].map(([start, end]) => ({ start, end, kind: 'lesson' })).sort((a, b) => toMin(a.start) - toMin(b.start))
  const out = []
  lessons.forEach((s, i) => {
    const prev = lessons[i - 1]
    if (prev && toMin(s.start) > toMin(prev.end)) out.push({ start: prev.end, end: s.start, kind: 'break', label: 'Break' })
    out.push(s)
  })
  return out
}

// Check and tidy a period structure sent by the builder.
function normaliseSlots(input) {
  if (!Array.isArray(input) || !input.length) return { error: 'Add at least one period' }
  if (input.length > MAX_SLOTS) return { error: `A day can have at most ${MAX_SLOTS} periods and breaks` }
  const slots = []
  for (const s of input) {
    const start = str(s?.start), end = str(s?.end)
    if (!TIME.test(start) || !TIME.test(end)) return { error: 'Each period needs a start and end time (HH:MM)' }
    if (toMin(start) >= toMin(end)) return { error: `A period must end after it starts (${start}–${end})` }
    const kind = s.kind === 'break' ? 'break' : 'lesson'
    const label = str(s.label).slice(0, 30)
    slots.push({ start, end, kind, ...(label ? { label } : {}) })
  }
  slots.sort((a, b) => toMin(a.start) - toMin(b.start))
  for (let i = 1; i < slots.length; i++) {
    if (overlaps(slots[i - 1], slots[i])) return { error: `${slots[i - 1].start}–${slots[i - 1].end} overlaps ${slots[i].start}–${slots[i].end}` }
  }
  if (!slots.some((s) => s.kind === 'lesson')) return { error: 'Add at least one lesson period' }
  return { slots }
}

// Check and tidy the filled periods against the slots they must sit in.
function normalisePeriods(input, slots) {
  if (!Array.isArray(input)) return { error: 'periods must be a list' }
  const lessonAt = new Map(slots.filter((s) => s.kind === 'lesson').map((s) => [s.start, s]))
  const taken = new Set()
  const periods = []
  for (const p of input) {
    const day = str(p?.day), startTime = str(p?.startTime)
    if (!DAYS.includes(day)) return { error: `Unknown day "${day}"` }
    const slot = lessonAt.get(startTime)
    if (!slot) return { error: `${day} ${startTime} is not a lesson period` }
    const key = `${day} ${startTime}`
    if (taken.has(key)) return { error: `${key} is filled twice` }
    taken.add(key)
    const subject = str(p.subject ?? p.subjectId), teacher = str(p.teacher ?? p.teacherId)
    if (subject && !OBJECT_ID.test(subject)) return { error: `${key}: unknown subject` }
    if (teacher && !OBJECT_ID.test(teacher)) return { error: `${key}: unknown teacher` }
    const label = str(p.label).slice(0, 40)
    if (!subject && !teacher && !label) continue   // an empty cell
    periods.push({
      day, startTime, endTime: slot.end,
      ...(subject ? { subject } : {}),
      ...(teacher ? { teacher } : {}),
      ...(label ? { label } : {}),
    })
  }
  return { periods }
}

// Periods in `periods` whose teacher is already teaching another class at an
// overlapping time. `others` is [{ className, periods }] for the same term.
function findClashes(periods, others) {
  const clashes = []
  for (const p of periods) {
    if (!p.teacher) continue
    const mine = { start: p.startTime, end: p.endTime }
    for (const o of others) {
      const hit = (o.periods || []).find((q) =>
        q.day === p.day && q.teacher && str(q.teacher) === str(p.teacher)
        && TIME.test(q.startTime) && TIME.test(q.endTime)
        && overlaps(mine, { start: q.startTime, end: q.endTime }))
      if (hit) {
        clashes.push({ day: p.day, startTime: p.startTime, teacher: str(p.teacher), className: o.className, otherStart: hit.startTime })
        break
      }
    }
  }
  return clashes
}

module.exports = { DAYS, TERMS, TIME, DEFAULT_SLOTS, MAX_SLOTS, toMin, slotsFor, normaliseSlots, normalisePeriods, findClashes }
