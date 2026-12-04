export const FORMS = ['SHS 1', 'SHS 2', 'SHS 3']
export const TERMS = ['Term 1', 'Term 2', 'Term 3']
export const PROGRAMS = ['All', 'General Science', 'General Arts', 'Home Economics', 'Visual Arts', 'Agriculture']
export const STREAMS = PROGRAMS.filter((p) => p !== 'All')

// Ghana's academic year runs Sept → July.
export function currentAcademicYear(d = new Date()) {
  const y = d.getFullYear()
  const start = d.getMonth() >= 8 ? y : y - 1
  return `${start}/${String(start + 1).slice(-2)}`
}

export const STATUS_META = {
  published: { label: 'Published', tone: 'success' },
  editing:   { label: 'Published · draft changes', tone: 'accent' },
  draft:     { label: 'Draft', tone: 'neutral' },
  pending:   { label: 'Waiting for review', tone: 'warning' },
  rejected:  { label: 'Changes requested', tone: 'danger' },
  hidden:    { label: 'Not published', tone: 'neutral' },
}

/**
 * Progress of a syllabus. Pass the current week of term to also get how many
 * topics should be done by now (topics planned for weeks already finished)
 * and whether the class is two or more topics behind.
 */
export const progressOf = (topics = [], week = null) => {
  const done = topics.filter((t) => t.completed).length
  const expected = week ? topics.filter((t) => (t.weekNumber || 0) < week).length : null
  return {
    done, total: topics.length,
    pct: topics.length ? Math.round((done / topics.length) * 100) : 0,
    expected, behind: expected != null && expected - done >= 2,
  }
}

/** Is this syllabus for the term the calendar says we're in? */
export const isCurrent = (s, term) => !!term && s.academicYear === term.academicYear && s.term === term.term

/** The week of term to use for a syllabus (null if it isn't this term's or there are no term dates). */
export const weekFor = (s, term) => (isCurrent(s, term) && term.week ? term.week : null)

/**
 * The topic a class should be on: the one planned for this week when term
 * dates are set, otherwise the first one not yet covered.
 * Returns { topic, kind: 'this-week' | 'up-next' | 'done' } or null.
 */
export function focusTopic(topics = [], week = null) {
  if (!topics.length) return null
  const sorted = [...topics].sort((a, b) => (a.weekNumber || 0) - (b.weekNumber || 0))
  if (week) {
    const planned = sorted.find((t) => t.weekNumber === week)
    if (planned) return { topic: planned, kind: 'this-week' }
  }
  const next = sorted.find((t) => !t.completed)
  return next ? { topic: next, kind: 'up-next' } : { topic: sorted[sorted.length - 1], kind: 'done' }
}

/** "Week 6 of 13 · Term 1 2026/27" style label for a term context. */
export function termLabel(term) {
  if (!term) return ''
  const base = `${term.term} ${term.academicYear}`
  if (term.source !== 'calendar') return base
  if (!term.inTerm) return `${base} starts ${new Date(term.startDate).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`
  return `Week ${term.week}${term.weeks ? ` of ${term.weeks}` : ''} · ${base}`
}

export const metaLine = (s) => [s.form, s.term, s.academicYear, s.program && s.program !== 'All' ? s.program : null].filter(Boolean).join(' · ')

/** A stable hue (0–359) per subject name, so each course keeps its colour. */
export function subjectHue(name = '') {
  let h = 0
  for (const ch of String(name).toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}
