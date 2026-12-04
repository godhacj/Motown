import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useOutletContext, useSearchParams, Link } from 'react-router-dom'
import { FiBookOpen, FiUser, FiAlertTriangle, FiCheckCircle, FiCalendar, FiPrinter, FiLink, FiCheck, FiList, FiFileText, FiArrowRight } from 'react-icons/fi'
import '../../styles/advanced/Syllabus.css'
import '../../styles/PageContent.css'
import { Icons } from '../../assets/icons'
import API from '../../config/api'
import { Modal, Empty, Stats, Toolbar, Button, Tabs, Loading, Pill } from '../../components/admin/AdminKit'
import SyllabusView, { ProgressBar, ProgressRing } from '../../components/syllabus/SyllabusView'
import LessonNotes from '../../components/syllabus/LessonNotes'
import { FORMS, TERMS, STREAMS, progressOf, focusTopic, weekFor, isCurrent, termLabel, metaLine, subjectHue } from '../../components/syllabus/syllabusMeta'

const SIDE_MENU = [
  { title: 'Home', to: '/', icon: Icons.home },
  { title: 'Gallery', to: '/gallery', icon: Icons.gallery },
  { title: 'Library', to: '/library', icon: Icons.library },
  { title: 'Page', to: '/page', icon: Icons.page },
  { title: 'Map', to: '/map', icon: Icons.map },
  { title: 'PTA Shop', to: '/pta-shop', icon: Icons.shopping },
  { title: 'About', to: '/about', icon: Icons.about },
  { title: 'Settings', to: '/settings', icon: Icons.settings },
]

const VIEW_KEY = 'syllabusView'

function readProfile() {
  try { return JSON.parse(localStorage.getItem('signedInProfile') || 'null') } catch { return null }
}

const getJSON = (path) => fetch(`${API}${path}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))

const FOCUS_LABEL = { 'this-week': 'This week', 'up-next': 'Up next', done: 'All topics covered' }

/** Small chip saying where we are in the school year. */
function TermChip({ term }) {
  if (!term) return null
  return (
    <span className="syl-term" title={term.source === 'calendar' ? 'From the school term dates' : 'Estimated from the month. Academics hasn’t set term dates yet'}>
      <FiCalendar aria-hidden="true" /> {termLabel(term)}
    </span>
  )
}

/** One course card. Shows where the class is when it's this term's syllabus. */
function CourseCard({ s, term, onOpen, showMeta = true }) {
  const week = weekFor(s, term)
  const focus = isCurrent(s, term) ? focusTopic(s.topics, week) : null
  const { behind } = progressOf(s.topics, week)
  return (
    <article className={`sv-card syl-card${behind ? ' is-behind' : ''}`} style={{ '--sv-hue': subjectHue(s.subject) }}>
      <button type="button" className="syl-card__hit" onClick={() => onOpen(s)} aria-label={`Open ${s.subject} syllabus`} />
      <div className="syl-card__top">
        <span className="syl-card__mono" aria-hidden="true">{s.subject.slice(0, 2)}</span>
        <div className="syl-card__title">
          <h3>{s.subject}</h3>
          <span><FiUser aria-hidden="true" /> {s.teacherName || 'Teacher TBA'}</span>
        </div>
        <ProgressRing topics={s.topics} week={week} />
      </div>
      {showMeta && <div className="syl-card__tags">{metaLine(s).split(' · ').map((t) => <span key={t}>{t}</span>)}</div>}
      {focus ? (
        <div className={`syl-card__focus is-${focus.kind}`}>
          <small>{FOCUS_LABEL[focus.kind]}{focus.kind !== 'done' && ` · Week ${focus.topic.weekNumber}`}</small>
          <span>{focus.kind === 'done' ? 'Revision and assessment' : focus.topic.topicTitle}</span>
        </div>
      ) : s.overview ? <p className="sv-card__overview">{s.overview}</p> : null}
      <div className="syl-card__foot">
        {behind ? <Pill tone="warning"><FiAlertTriangle aria-hidden="true" /> Behind plan</Pill> : <span className="syl-card__count">{s.topics?.length || 0} topics</span>}
        <span className="syl-card__go" aria-hidden="true">View <FiArrowRight /></span>
      </div>
    </article>
  )
}

/** Signed-in student: their form + programme for the current term. */
function MySyllabus({ mine, term, loading, error, onOpen, onBrowse }) {
  if (loading) return <Loading variant="cards" count={4} />
  if (error) return <Empty text="Couldn't load your syllabus right now. Please try again shortly." />
  if (!mine?.form) {
    return (
      <Empty
        icon={FiBookOpen}
        text="Your class isn't on record yet, so we can't pick your subjects. You can still browse every course."
        action={<Button onClick={onBrowse}>Browse all courses</Button>}
      />
    )
  }
  const { items, showing } = mine
  if (!items.length) {
    return (
      <Empty
        icon={FiBookOpen}
        text={`No syllabi have been published for ${mine.form}${mine.program ? ` ${mine.program}` : ''} yet. Check back once your teachers have shared them.`}
        action={<Button variant="ghost" onClick={onBrowse}>Browse all courses</Button>}
      />
    )
  }

  const focusList = showing?.current
    ? items.map((s) => ({ s, focus: focusTopic(s.topics, weekFor(s, term)) })).filter((x) => x.focus && x.focus.kind !== 'done')
    : []
  const behind = items.filter((s) => progressOf(s.topics, weekFor(s, term)).behind).length
  const totals = items.reduce((a, s) => { const p = progressOf(s.topics); return { done: a.done + p.done, total: a.total + p.total } }, { done: 0, total: 0 })
  const inCalendarWeek = term?.source === 'calendar' && term.inTerm && showing.current

  return (
    <>
      {!showing.current && (
        <div className="sv-note is-info">
          <strong>Showing {showing.term} {showing.academicYear}</strong>
          Nothing has been published for {term?.term} {term?.academicYear} yet, so this is the newest term available.
        </div>
      )}

      <Stats items={[
        { label: 'Subjects', value: items.length },
        { label: 'Topics covered', value: totals.total ? `${Math.round((totals.done / totals.total) * 100)}%` : '—', tone: 'success' },
        { label: inCalendarWeek ? 'Week of term' : 'Term', value: inCalendarWeek ? term.week : showing.term },
        { label: 'Behind plan', value: behind, tone: behind ? 'warning' : undefined },
      ]} />

      {focusList.length > 0 && (
        <section className="syl-section">
          <h2>{term?.week ? `Week ${term.week} at a glance` : 'Where each class is'}</h2>
          <ul className="syl-focus">
            {focusList.map(({ s, focus }) => (
              <li key={s._id} style={{ '--sv-hue': subjectHue(s.subject) }}>
                <button type="button" onClick={() => onOpen(s)} className={`syl-focus__item is-${focus.kind}`}>
                  <span className="syl-focus__subject">{s.subject}</span>
                  <span className="syl-focus__topic">{focus.topic.topicTitle}</span>
                  <small>{FOCUS_LABEL[focus.kind]} · Week {focus.topic.weekNumber}{focus.topic.completed ? ' · covered' : ''}</small>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="syl-section">
        <h2>Your subjects</h2>
        <div className="sv-grid syl-grid">
          {items.map((s) => <CourseCard key={s._id} s={s} term={term} onOpen={onOpen} showMeta={false} />)}
        </div>
      </section>
    </>
  )
}

/** Every published syllabus, with filters. */
function AllCourses({ items, term, loading, error, query, onOpen, defaults }) {
  const [form, setForm] = useState(defaults.form || '')
  const [termF, setTermF] = useState('')
  const [program, setProgram] = useState(defaults.program || '')
  const [year, setYear] = useState('')

  const years = useMemo(() => [...new Set(items.map((s) => s.academicYear))].sort().reverse(), [items])

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return items.filter((s) =>
      (!form || s.form === form) &&
      (!termF || s.term === termF) &&
      (!year || s.academicYear === year) &&
      // "All" syllabi (e.g. English) apply to every programme
      (!program || s.program === program || s.program === 'All') &&
      (!needle || [s.subject, s.teacherName, s.overview, ...(s.topics || []).map((t) => t.topicTitle)].join(' ').toLowerCase().includes(needle)))
  }, [items, form, termF, program, year, query])

  // Current term first, then newest year, then subject.
  const sorted = useMemo(() => [...visible].sort((a, b) =>
    (isCurrent(b, term) - isCurrent(a, term)) || b.academicYear.localeCompare(a.academicYear) ||
    a.term.localeCompare(b.term) || a.subject.localeCompare(b.subject) || a.form.localeCompare(b.form)), [visible, term])

  const topicCount = visible.reduce((n, s) => n + (s.topics?.length || 0), 0)
  const covered = visible.reduce((n, s) => n + (s.topics || []).filter((t) => t.completed).length, 0)
  const filtered = form || termF || program || year

  return (
    <>
      <Stats items={[
        { label: 'Courses', value: visible.length },
        { label: 'Topics', value: topicCount },
        { label: 'Covered so far', value: topicCount ? `${Math.round((covered / topicCount) * 100)}%` : '—', tone: 'success' },
        { label: 'Teachers', value: new Set(visible.map((s) => s.teacherName).filter(Boolean)).size },
      ]} />

      <Toolbar>
        <select value={form} onChange={(e) => setForm(e.target.value)} aria-label="Form">
          <option value="">All forms</option>{FORMS.map((f) => <option key={f}>{f}</option>)}
        </select>
        <select value={termF} onChange={(e) => setTermF(e.target.value)} aria-label="Term">
          <option value="">All terms</option>{TERMS.map((t) => <option key={t}>{t}</option>)}
        </select>
        <select value={program} onChange={(e) => setProgram(e.target.value)} aria-label="Programme">
          <option value="">All programmes</option>{STREAMS.map((p) => <option key={p}>{p}</option>)}
        </select>
        {years.length > 1 && (
          <select value={year} onChange={(e) => setYear(e.target.value)} aria-label="Academic year">
            <option value="">All years</option>{years.map((y) => <option key={y}>{y}</option>)}
          </select>
        )}
        {filtered && <Button variant="ghost" size="sm" onClick={() => { setForm(''); setTermF(''); setProgram(''); setYear('') }}>Clear filters</Button>}
      </Toolbar>

      {loading ? <Loading variant="cards" /> : error ? (
        <Empty text="Couldn't load the syllabus right now. Please try again shortly." />
      ) : !sorted.length ? (
        <Empty icon={FiBookOpen} text={items.length ? 'No courses match those filters.' : 'No syllabi have been published yet.'} />
      ) : (
        <div className="sv-grid syl-grid">
          {sorted.map((s) => <CourseCard key={s._id} s={s} term={term} onOpen={onOpen} />)}
        </div>
      )}
    </>
  )
}

/** The course dialog: weekly plan + lesson notes, with print and share. */
function CourseModal({ course, term, onClose }) {
  const [tab, setTab] = useState('plan')
  const [noteCount, setNoteCount] = useState(null)
  const [copied, setCopied] = useState(false)
  const week = weekFor(course, term)
  const { behind } = progressOf(course.topics, week)

  const copyLink = async () => {
    const url = `${window.location.origin}/syllabus?course=${course._id}`
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1800) } catch { window.prompt('Copy this link', url) }
  }

  const print = () => {
    setTab('plan')
    document.body.classList.add('syl-printing')
    const done = () => { document.body.classList.remove('syl-printing'); window.removeEventListener('afterprint', done) }
    window.addEventListener('afterprint', done)
    setTimeout(() => window.print(), 50)
  }

  return (
    <Modal
      title={course.subject}
      subtitle={`${metaLine(course)} — ${course.teacherName || 'Teacher TBA'}`}
      width={800}
      onClose={onClose}
      footer={(
        <>
          <Button variant="ghost" onClick={copyLink}>{copied ? <><FiCheck /> Link copied</> : <><FiLink /> Copy link</>}</Button>
          <Button variant="ghost" onClick={print}><FiPrinter /> Print</Button>
          <Button onClick={onClose}>Close</Button>
        </>
      )}
    >
      <div className="syl-modal" style={{ '--sv-hue': subjectHue(course.subject) }}>
        <div className="syl-modal__print-head" aria-hidden="true">
          <strong>{course.subject}</strong>
          <span>{metaLine(course)} · {course.teacherName || 'Teacher TBA'}</span>
        </div>
        <Tabs
          tabs={[
            { id: 'plan', label: 'Weekly plan', icon: FiList },
            { id: 'notes', label: 'Lesson notes', icon: FiFileText, ...(noteCount ? { count: noteCount } : {}) },
          ]}
          value={tab}
          onChange={setTab}
        />
        {tab === 'plan' ? (
          <>
            {behind && (
              <div className="sv-note"><strong><FiAlertTriangle aria-hidden="true" /> Behind the weekly plan</strong>Some topics planned for earlier weeks haven't been marked as covered yet.</div>
            )}
            <SyllabusView overview={course.overview} topics={course.topics} attachments={course.fileAttachments} currentWeek={week} />
          </>
        ) : null}
        {/* Kept mounted so the tab count loads with the dialog. */}
        <div hidden={tab !== 'notes'}>
          <LessonNotes syllabusId={course._id} onCount={setNoteCount} />
        </div>
      </div>
    </Modal>
  )
}

export default function Syllabus() {
  const { setSideMenu, setSearchConfig, setNotchText } = useOutletContext()
  const [params, setParams] = useSearchParams()
  const [profile] = useState(readProfile)
  const isStudent = profile?.role === 'student' && !!profile?.token
  const isTeacher = profile?.role === 'teacher' && !!profile?.token

  const [term, setTerm] = useState(null)
  const [items, setItems] = useState([])
  const [state, setState] = useState({ loading: true, error: false })
  const [mine, setMine] = useState(null)
  const [mineState, setMineState] = useState({ loading: isStudent, error: false })
  const [query, setQuery] = useState('')
  const [open, setOpenState] = useState(null)
  const [view, setViewState] = useState(() => {
    if (!isStudent) return 'all'
    try { return localStorage.getItem(VIEW_KEY) === 'all' ? 'all' : 'mine' } catch { return 'mine' }
  })
  const setView = (v) => { setViewState(v); try { localStorage.setItem(VIEW_KEY, v) } catch { /* private mode */ } }

  // The open course lives in the URL (?course=id) so it can be shared.
  const courseId = params.get('course')
  const setOpen = useCallback((s) => {
    setOpenState(s)
    setParams((p) => { const next = new URLSearchParams(p); if (s) next.set('course', s._id); else next.delete('course'); return next }, { replace: true })
  }, [setParams])

  useEffect(() => {
    let cancelled = false
    getJSON('/api/syllabus/term').then((t) => { if (!cancelled) setTerm(t) }).catch(() => {})
    getJSON('/api/syllabus')
      .then((data) => { if (!cancelled) { setItems(Array.isArray(data) ? data : []); setState({ loading: false, error: false }) } })
      .catch(() => { if (!cancelled) setState({ loading: false, error: true }) })
    if (isStudent) {
      getJSON('/api/syllabus/mine')
        .then((d) => { if (!cancelled) { setMine(d); setMineState({ loading: false, error: false }) } })
        .catch(() => { if (!cancelled) setMineState({ loading: false, error: true }) })
    }
    return () => { cancelled = true }
  }, [isStudent])

  // Open a shared link once the list is in (or fetch that one course).
  useEffect(() => {
    if (!courseId || open?._id === courseId || state.loading) return
    const hit = items.find((s) => s._id === courseId)
    if (hit) { setOpenState(hit); return }
    let cancelled = false
    getJSON(`/api/syllabus/${courseId}`).then((s) => { if (!cancelled) setOpenState(s) }).catch(() => { if (!cancelled) setOpen(null) })
    return () => { cancelled = true }
  }, [courseId, items, state.loading, open, setOpen])

  useEffect(() => {
    setNotchText('Syllabus')
    setSideMenu(SIDE_MENU)
    setSearchConfig({ visible: true, placeholder: 'Search subjects, topics or teachers…', Icon: Icons.search, handler: (q) => setQuery(q || '') })
  }, [setNotchText, setSideMenu, setSearchConfig])

  // Searching always searches every course.
  useEffect(() => { if (query.trim() && view === 'mine') setViewState('all') }, [query, view])

  const defaults = useMemo(() => ({
    form: mine?.form || '',
    program: mine?.program || (STREAMS.includes(profile?.program) ? profile.program : ''),
  }), [mine, profile])

  return (
    <div className="page-container syl-page">
      <h1 className="ak-sr-only">Syllabus</h1>

      <div className="syl-bar">
        {isStudent && (
          <Tabs
            tabs={[{ id: 'mine', label: 'My syllabus', icon: FiCheckCircle }, { id: 'all', label: 'All courses', icon: FiBookOpen }]}
            value={view}
            onChange={setView}
          />
        )}
        {view === 'mine' && mine?.form && <span className="syl-class">{[mine.form, mine.program].filter(Boolean).join(' · ')}</span>}
        <span className="syl-bar__spacer" />
        <TermChip term={term} />
      </div>

      {isTeacher && (
        <div className="sv-note is-info syl-teacher-note">
          <strong>Teaching a course?</strong>
          Write and update your syllabi, and tick off topics as you cover them, in the <Link to="/teacher">Teacher Portal → Syllabus</Link>.
        </div>
      )}

      {view === 'mine' && isStudent ? (
        <MySyllabus mine={mine} term={term} {...mineState} onOpen={setOpen} onBrowse={() => setView('all')} />
      ) : (
        // Remount when the student's defaults arrive so the filters pick them up.
        <AllCourses key={`${defaults.form}|${defaults.program}`} items={items} term={term} {...state} query={query} onOpen={setOpen} defaults={defaults} />
      )}

      {open && <CourseModal key={open._id} course={open} term={term} onClose={() => setOpen(null)} />}
    </div>
  )
}
