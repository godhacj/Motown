import React, { useEffect, useMemo, useState } from 'react'
import { useOutletContext, Link } from 'react-router-dom'
import { FiBookOpen, FiUser, FiCalendar, FiAlertTriangle, FiCheckCircle } from 'react-icons/fi'
import '../../styles/advanced/Syllabus.css'
import '../../styles/PageContent.css'
import { Icons } from '../../assets/icons'
import API from '../../config/api'
import { Modal, Empty, Stats, Toolbar, Button, Tabs, Loading, Pill } from '../../components/admin/AdminKit'
import SyllabusView, { ProgressBar } from '../../components/syllabus/SyllabusView'
import { FORMS, TERMS, STREAMS, progressOf, focusTopic, weekFor, isCurrent, termLabel, metaLine } from '../../components/syllabus/syllabusMeta'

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

/** One course card. Shows where the class is when it's this term's syllabus. */
function CourseCard({ s, term, onOpen, showMeta = true }) {
  const week = weekFor(s, term)
  const focus = isCurrent(s, term) ? focusTopic(s.topics, week) : null
  const { behind } = progressOf(s.topics, week)
  return (
    <article className={`sv-card${behind ? ' is-behind' : ''}`}>
      <div className="sv-card__head">
        <h3>{s.subject}</h3>
        {behind && <Pill tone="warning">Behind plan</Pill>}
      </div>
      <div className="sv-card__meta">
        <span><FiUser aria-hidden="true" /> {s.teacherName || 'Teacher TBA'}</span>
        {showMeta && <span><FiCalendar aria-hidden="true" /> {metaLine(s)}</span>}
      </div>
      {focus ? (
        <div className="sv-card__focus">
          <small>{FOCUS_LABEL[focus.kind]}{focus.kind !== 'done' && ` · Week ${focus.topic.weekNumber}`}</small>
          <span>{focus.kind === 'done' ? 'Revision and assessment' : focus.topic.topicTitle}</span>
        </div>
      ) : s.overview && <p className="sv-card__overview">{s.overview}</p>}
      <ProgressBar topics={s.topics} week={week} />
      <div className="sv-card__actions">
        <Button block variant={focus ? 'primary' : 'ghost'} onClick={() => onOpen(s)}>View syllabus</Button>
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
        { label: term?.source === 'calendar' && term.inTerm && showing.current ? 'Week of term' : 'Term', value: term?.source === 'calendar' && term.inTerm && showing.current ? term.week : showing.term },
        { label: 'Behind plan', value: behind, tone: behind ? 'warning' : undefined },
      ]} />

      {focusList.length > 0 && (
        <section className="syl-section">
          <h2>{term?.week ? `Week ${term.week} at a glance` : 'Where each class is'}</h2>
          <ul className="syl-focus">
            {focusList.map(({ s, focus }) => (
              <li key={s._id}>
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
        <div className="sv-grid">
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
        <div className="sv-grid">
          {sorted.map((s) => <CourseCard key={s._id} s={s} term={term} onOpen={onOpen} />)}
        </div>
      )}
    </>
  )
}

export default function Syllabus() {
  const { setSideMenu, setSearchConfig, setNotchText } = useOutletContext()
  const [profile] = useState(readProfile)
  const isStudent = profile?.role === 'student' && !!profile?.token
  const isTeacher = profile?.role === 'teacher' && !!profile?.token

  const [term, setTerm] = useState(null)
  const [items, setItems] = useState([])
  const [state, setState] = useState({ loading: true, error: false })
  const [mine, setMine] = useState(null)
  const [mineState, setMineState] = useState({ loading: isStudent, error: false })
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(null)
  const [view, setViewState] = useState(() => {
    if (!isStudent) return 'all'
    try { return localStorage.getItem(VIEW_KEY) === 'all' ? 'all' : 'mine' } catch { return 'mine' }
  })
  const setView = (v) => { setViewState(v); try { localStorage.setItem(VIEW_KEY, v) } catch { /* private mode */ } }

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

  const openWeek = open ? weekFor(open, term) : null

  return (
    <div className="page-container syl-page">
      <div className="page-header">
        <h1>{view === 'mine' && mine?.firstName ? `${mine.firstName}'s syllabus` : 'Course Syllabus'}</h1>
        <p>
          {view === 'mine' && mine?.form
            ? [mine.form, mine.program, termLabel(term)].filter(Boolean).join(' · ')
            : <>What each subject covers, week by week, and how far each class has got.{term ? ` ${termLabel(term)}.` : ''}</>}
        </p>
      </div>

      {isStudent && (
        <Tabs
          tabs={[{ id: 'mine', label: 'My syllabus', icon: FiCheckCircle }, { id: 'all', label: 'All courses', icon: FiBookOpen }]}
          value={view}
          onChange={setView}
        />
      )}
      {isTeacher && (
        <div className="sv-note is-info">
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

      {open && (
        <Modal
          title={open.subject}
          subtitle={`${metaLine(open)} — ${open.teacherName || 'Teacher TBA'}`}
          width={780}
          onClose={() => setOpen(null)}
        >
          {progressOf(open.topics, openWeek).behind && (
            <div className="sv-note"><strong><FiAlertTriangle aria-hidden="true" /> Behind the weekly plan</strong>Some topics planned for earlier weeks haven't been marked as covered yet.</div>
          )}
          <SyllabusView overview={open.overview} topics={open.topics} attachments={open.fileAttachments} currentWeek={openWeek} />
        </Modal>
      )}
    </div>
  )
}
