import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  FiUsers, FiGrid, FiList, FiMail, FiPhone, FiBookOpen, FiCalendar, FiAlertTriangle, FiStar, FiRefreshCw,
  FiExternalLink, FiInfo, FiClock,
} from 'react-icons/fi'
import API from '../../config/api'
import { Pill, Notice, Toolbar, SearchInput, DataTable, Empty, ConfirmDialog, Loading, Stats, Tabs, Modal, Button } from '../../components/admin/AdminKit'
import { useNotice, mediaUrl } from '../../components/admin/adminUtils'
import { currentTermGuess, OPEN_KEY } from './ttShared'
import '../../styles/Teacher/Department.css'

const ROLE_LABEL = { teacher: 'Teacher', hod: 'Head of Department', hod_assistant: 'HOD Assistant' }
const ROLE_TONE = { teacher: 'neutral', hod: 'accent', hod_assistant: 'success' }
const TERMS = ['Term 1', 'Term 2', 'Term 3']
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
const HEAVY = 30   // periods a week that count as a heavy load
const LIGHT = 10   // fewer than this (but some) counts as light
const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'lead', label: 'Leadership' },
  { id: 'heavy', label: 'Heavy load' },
  { id: 'none', label: 'No lessons' },
]
const TT_STATUS = {
  published: { label: 'Published', tone: 'success' },
  draft: { label: 'Draft', tone: 'warning' },
  none: { label: 'Not started', tone: 'neutral' },
}

async function call(path, options = {}) {
  const res = await fetch(`${API}/api/portal${path}`, {
    ...options,
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`)
  return data
}

const fullName = (t) => `${t.firstName || ''} ${t.lastName || ''}`.trim()
const initialsOf = (name) => name.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?'
const hueOf = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)
const subjectsOf = (t) => {
  const all = [t.subject?.name, ...(t.subjects || []), ...(t.load?.subjects || [])].filter(Boolean)
  return [...new Set(all)]
}
const loadLevel = (n) => (n === 0 ? 'none' : n >= HEAVY ? 'heavy' : n < LIGHT ? 'light' : 'ok')
const LOAD_TEXT = { none: 'No lessons', light: 'Light', ok: 'Balanced', heavy: 'Heavy' }

// A teacher's photo, or their initials on a colour picked from their name.
function Avatar({ teacher, name, size = 44, title }) {
  const [broken, setBroken] = useState(false)
  const label = teacher ? fullName(teacher) : name || ''
  const src = teacher?.photo && !broken ? mediaUrl(teacher.photo) : ''
  return (
    <span className="dep-avatar" style={{ '--size': `${size}px`, '--hue': hueOf(label) }} aria-hidden={title ? undefined : 'true'} title={title}>
      {src ? <img src={src} alt="" loading="lazy" onError={() => setBroken(true)} /> : initialsOf(label)}
    </span>
  )
}

// Mon–Fri columns, scaled to the busiest day (or to `max`).
function DayBars({ days = {}, max, tall }) {
  const top = max || Math.max(1, ...DAYS.map((d) => days[d] || 0))
  return (
    <div className={`dep-load__days${tall ? ' is-tall' : ''}`} aria-label="Periods per day">
      {DAYS.map((d) => {
        const n = days[d] || 0
        return (
          <div key={d} title={`${d}: ${n} period${n === 1 ? '' : 's'}`}>
            {tall && <b>{n}</b>}
            <i style={{ height: `${n ? Math.max(12, (n / top) * 100) : 0}%` }} />
            <small>{tall ? d : d[0]}</small>
          </div>
        )
      })}
    </div>
  )
}

// Weekly periods as a bar, plus a Mon–Fri mini chart.
function LoadMeter({ load, scale }) {
  const level = loadLevel(load.periods)
  return (
    <div className={`dep-load is-${level}`}>
      <div className="dep-load__head">
        <span><strong>{load.periods}</strong> periods / week</span>
        <em>{LOAD_TEXT[level]}</em>
      </div>
      <div className="dep-load__bar" role="meter" aria-valuemin={0} aria-valuemax={scale} aria-valuenow={load.periods} aria-label="Weekly periods">
        <span style={{ width: `${Math.min(100, (load.periods / scale) * 100)}%` }} />
      </div>
      <DayBars days={load.days} />
    </div>
  )
}

function Chips({ items, max = 3, icon: Icon }) {
  if (!items.length) return null
  const shown = items.slice(0, max)
  return (
    <div className="dep-chips">
      {Icon && <Icon aria-hidden="true" />}
      {shown.map((x) => <span key={x} className="dep-chip">{x}</span>)}
      {items.length > max && <span className="dep-chip is-more" title={items.slice(max).join(', ')}>+{items.length - max}</span>}
    </div>
  )
}

function RoleControl({ teacher, canEdit, onChange }) {
  if (!canEdit) return <Pill tone={ROLE_TONE[teacher.role]}>{ROLE_LABEL[teacher.role] || teacher.role}</Pill>
  return (
    <select
      className="dep-role-select"
      value={teacher.role}
      onChange={(e) => onChange(teacher, e.target.value)}
      aria-label={`Role for ${fullName(teacher)}`}
    >
      <option value="teacher">Teacher</option>
      <option value="hod_assistant">HOD Assistant</option>
    </select>
  )
}

function TeacherCard({ t, me, canEdit, onRole, scale, i }) {
  const subjects = subjectsOf(t)
  return (
    <article className={`dep-card${me ? ' is-me' : ''}`} style={{ '--i': i }}>
      <header className="dep-card__head">
        <Avatar teacher={t} />
        <div className="dep-card__who">
          <strong>{fullName(t)}{me && <span className="dep-you">You</span>}</strong>
          <span>{[t.staffId, t.yearGroup].filter(Boolean).join(' · ') || 'No staff ID'}</span>
        </div>
        {t.role !== 'teacher' && <FiStar className="dep-card__lead" aria-label="Department leadership" />}
      </header>

      <div className="dep-card__tags">
        <RoleControl teacher={t} canEdit={canEdit} onChange={onRole} />
        {t.status && t.status !== 'Active' && <Pill tone="warning">{t.status}</Pill>}
        {t.formClasses?.length > 0 && <Pill tone="accent">Form teacher · {t.formClasses.join(', ')}</Pill>}
      </div>

      <Chips items={subjects} icon={FiBookOpen} />
      <LoadMeter load={t.load} scale={scale} />
      <Chips items={t.load.classes} max={4} icon={FiCalendar} />

      {(t.email || t.phone) && (
        <footer className="dep-card__contact">
          {t.email && <a href={`mailto:${t.email}`} title={t.email}><FiMail aria-hidden="true" /> Email</a>}
          {t.phone && <a href={`tel:${t.phone.replace(/\s+/g, '')}`} title={t.phone}><FiPhone aria-hidden="true" /> Call</a>}
        </footer>
      )}
    </article>
  )
}

// ── Classes tab ─────────────────────────────────────────────────────────────
const CLASS_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'attention', label: 'Needs attention' },
  { id: 'published', label: 'Published' },
  { id: 'draft', label: 'Draft' },
  { id: 'none', label: 'Not started' },
]
const pctOf = (c) => (c.total ? Math.round((c.filled / c.total) * 100) : 0)
const unassignedOf = (c) => c.subjects.filter((r) => !r.teacher && !r.activity).reduce((n, r) => n + r.periods, 0)
// Why a class needs the HOD's attention (empty when it doesn't).
function issuesOf(c) {
  const out = []
  if (!c.classTeacher) out.push('No form teacher')
  if (c.timetable === 'none') out.push('No timetable yet')
  else if (c.timetable === 'draft') out.push('Timetable not published')
  const free = c.total - c.filled
  if (c.timetable !== 'none' && free > 0) out.push(`${free} free period${free === 1 ? '' : 's'}`)
  const un = unassignedOf(c)
  if (un) out.push(`${un} period${un === 1 ? '' : 's'} without a teacher`)
  return out
}
const teachersOfClass = (c) => {
  const seen = new Map()
  for (const r of c.subjects) if (r.teacherId && !seen.has(r.teacherId)) seen.set(r.teacherId, r.teacher)
  return [...seen.entries()].map(([id, name]) => ({ id, name }))
}

function ClassCard({ c, i, teacherById, onDetails, onOpen }) {
  const status = TT_STATUS[c.timetable]
  const pct = pctOf(c)
  const issues = issuesOf(c)
  const staff = teachersOfClass(c)
  const form = c.classTeacherId ? teacherById[c.classTeacherId] : null
  return (
    <article className={`dep-class is-${c.timetable}`} style={{ '--i': i }}>
      <button type="button" className="dep-class__main" onClick={() => onDetails(c)} aria-label={`${c.name}: details`}>
        <div className="dep-class__top">
          <strong>{c.name}</strong>
          <Pill tone={status.tone}>{status.label}</Pill>
        </div>

        <div className="dep-class__form">
          {c.classTeacher
            ? <><Avatar teacher={form} name={c.classTeacher} size={26} /><span><small>Form teacher</small>{c.classTeacher}</span></>
            : <span className="dep-warn"><FiAlertTriangle aria-hidden="true" /> No form teacher</span>}
        </div>

        <dl className="dep-class__nums">
          <div><dt>Students</dt><dd>{c.students}</dd></div>
          <div><dt>Subjects</dt><dd>{new Set(c.subjects.filter((r) => !r.activity).map((r) => r.subject)).size}</dd></div>
          <div><dt>Teachers</dt><dd>{staff.length}</dd></div>
        </dl>

        <div className="dep-class__fill">
          <div className="dep-class__fill-head">
            <small>{c.total ? `${c.filled} of ${c.total} periods filled` : 'No timetable yet'}</small>
            {c.total > 0 && <b>{pct}%</b>}
          </div>
          <div className="dep-load__bar"><span style={{ width: `${pct}%` }} /></div>
        </div>

        {c.filled > 0 && <DayBars days={c.days} />}

        {issues.length > 0 && (
          <ul className="dep-class__issues">
            {issues.slice(0, 2).map((x) => <li key={x}><FiAlertTriangle aria-hidden="true" />{x}</li>)}
            {issues.length > 2 && <li className="is-more">+{issues.length - 2} more</li>}
          </ul>
        )}
      </button>

      <footer className="dep-class__foot">
        <div className="dep-stack" aria-label={`${staff.length} teachers`}>
          {staff.slice(0, 5).map((t) => <Avatar key={t.id} teacher={teacherById[t.id]} name={t.name} size={26} title={t.name} />)}
          {staff.length > 5 && <span className="dep-stack__more">+{staff.length - 5}</span>}
          {!staff.length && <span className="dep-muted">No teachers yet</span>}
        </div>
        <button type="button" className="dep-link" onClick={() => onOpen(c)}>
          {c.timetable === 'none' ? 'Build' : 'Edit'} timetable <FiExternalLink aria-hidden="true" />
        </button>
      </footer>
    </article>
  )
}

function ClassDetails({ c, term, teacherById, onClose, onOpen }) {
  const status = TT_STATUS[c.timetable]
  const issues = issuesOf(c)
  const top = Math.max(1, ...c.subjects.map((r) => r.periods))
  const perDay = c.total ? Math.round(c.total / DAYS.length) : 0
  return (
    <Modal
      title={c.name}
      subtitle={`${c.yearGroup} · ${term}`}
      onClose={onClose}
      width={620}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Close</Button>
          <Button onClick={() => onOpen(c)}><FiExternalLink aria-hidden="true" /> Open in Timetable Builder</Button>
        </>
      )}
    >
      <div className="dep-detail">
        <div className="dep-detail__tags">
          <Pill tone={status.tone}>{status.label}</Pill>
          <span><FiUsers aria-hidden="true" /> {c.students} student{c.students === 1 ? '' : 's'}</span>
          {c.updatedAt && <span><FiClock aria-hidden="true" /> Updated {new Date(c.updatedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</span>}
        </div>

        <div className="dep-detail__form">
          {c.classTeacher
            ? <><Avatar teacher={c.classTeacherId ? teacherById[c.classTeacherId] : null} name={c.classTeacher} size={36} /><span><small>Form teacher</small><strong>{c.classTeacher}</strong></span></>
            : <span className="dep-warn"><FiAlertTriangle aria-hidden="true" /> No form teacher. The school office assigns form teachers.</span>}
        </div>

        {issues.length > 0 && (
          <ul className="dep-class__issues is-detail">
            {issues.map((x) => <li key={x}><FiAlertTriangle aria-hidden="true" />{x}</li>)}
          </ul>
        )}

        {c.filled > 0 ? (
          <>
            <section>
              <h4>Periods per day</h4>
              <DayBars days={c.days} max={perDay || undefined} tall />
            </section>
            <section>
              <h4>Subjects and teachers <span>{c.filled} periods a week</span></h4>
              <table className="dep-detail__table">
                <thead><tr><th>Subject</th><th>Teacher</th><th>Periods</th></tr></thead>
                <tbody>
                  {c.subjects.map((r) => (
                    <tr key={`${r.subject}|${r.teacherId || ''}`}>
                      <td>{r.subject}{r.activity && <em> activity</em>}</td>
                      <td>
                        {r.teacher
                          ? <span className="dep-detail__who"><Avatar teacher={teacherById[r.teacherId]} name={r.teacher} size={22} />{r.teacher}</span>
                          : <span className={r.activity ? 'dep-muted' : 'dep-warn'}>{r.activity ? '—' : 'No teacher'}</span>}
                      </td>
                      <td>
                        <span className="dep-detail__periods">
                          <span className="dep-load__bar"><span style={{ width: `${(r.periods / top) * 100}%` }} /></span>
                          <b>{r.periods}</b>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </>
        ) : (
          <p className="dep-detail__empty"><FiInfo aria-hidden="true" /> Nothing is timetabled for {term} yet. Open the Timetable Builder to plan this class's week.</p>
        )}
      </div>
    </Modal>
  )
}

function ClassesView({ classes, teachers, term }) {
  const [q, setQ] = useState('')
  const [yg, setYg] = useState('all')
  const [filter, setFilter] = useState('all')
  const [sort, setSort] = useState('name')
  const [open, setOpen] = useState(null)   // class shown in the details dialog

  const teacherById = useMemo(() => Object.fromEntries(teachers.map((t) => [t._id, t])), [teachers])

  const years = useMemo(() => {
    const out = {}
    for (const c of classes) {
      const y = (out[c.yearGroup] ||= { yearGroup: c.yearGroup, classes: 0, published: 0, students: 0, attention: 0 })
      y.classes += 1
      y.students += c.students
      if (c.timetable === 'published') y.published += 1
      if (issuesOf(c).length) y.attention += 1
    }
    return Object.values(out).sort((a, b) => a.yearGroup.localeCompare(b.yearGroup, undefined, { numeric: true }))
  }, [classes])

  const inYear = useMemo(() => classes.filter((c) => yg === 'all' || c.yearGroup === yg), [classes, yg])
  const counts = useMemo(() => ({
    all: inYear.length,
    attention: inYear.filter((c) => issuesOf(c).length).length,
    published: inYear.filter((c) => c.timetable === 'published').length,
    draft: inYear.filter((c) => c.timetable === 'draft').length,
    none: inYear.filter((c) => c.timetable === 'none').length,
  }), [inYear])

  const visible = useMemo(() => {
    const n = q.trim().toLowerCase()
    const rows = inYear.filter((c) => {
      if (filter === 'attention' && !issuesOf(c).length) return false
      if (['published', 'draft', 'none'].includes(filter) && c.timetable !== filter) return false
      if (n && ![c.name, c.classTeacher, ...c.subjects.map((r) => `${r.subject} ${r.teacher}`)].join(' ').toLowerCase().includes(n)) return false
      return true
    })
    const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })
    if (sort === 'fill') return [...rows].sort((a, b) => pctOf(a) - pctOf(b) || byName(a, b))
    if (sort === 'students') return [...rows].sort((a, b) => b.students - a.students || byName(a, b))
    return [...rows].sort(byName)
  }, [inYear, q, filter, sort])

  const openInBuilder = (c) => {
    try { sessionStorage.setItem(OPEN_KEY, JSON.stringify({ classId: c._id, yearGroup: c.yearGroup, term })) } catch { /* private mode */ }
    window.dispatchEvent(new CustomEvent('teacher:open-part', { detail: 'timetable' }))
  }

  if (!classes.length) return <Empty icon={FiCalendar} text="No classes in your department yet" />

  const groups = yg === 'all' && sort === 'name'
    ? years.map((y) => [y.yearGroup, visible.filter((c) => c.yearGroup === y.yearGroup)]).filter(([, l]) => l.length)
    : [[null, visible]]

  return (
    <>
      <div className="dep-years" role="group" aria-label="Year groups">
        {years.map((y) => {
          const on = yg === y.yearGroup
          const pct = y.classes ? Math.round((y.published / y.classes) * 100) : 0
          return (
            <button key={y.yearGroup} type="button" className={`dep-year-card${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => setYg(on ? 'all' : y.yearGroup)}>
              <span className="dep-year-card__top"><strong>{y.yearGroup}</strong><em>{y.classes} class{y.classes === 1 ? '' : 'es'}</em></span>
              <span className="dep-load__bar"><span style={{ width: `${pct}%` }} /></span>
              <span className="dep-year-card__meta">
                <span>{y.published}/{y.classes} published</span>
                <span>{y.students} students</span>
              </span>
              {y.attention > 0 && <span className="dep-year-card__flag"><FiAlertTriangle aria-hidden="true" /> {y.attention} need attention</span>}
            </button>
          )
        })}
      </div>

      <Toolbar>
        <SearchInput value={q} onChange={setQ} placeholder="Search class, form teacher, subject…" />
        <div className="dep-seg is-filters" role="group" aria-label="Filter classes">
          {CLASS_FILTERS.map((f) => (
            <button key={f.id} type="button" className={filter === f.id ? 'is-on' : ''} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label}<em>{counts[f.id]}</em>
            </button>
          ))}
        </div>
        <select className="dep-sort" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort classes">
          <option value="name">By year and name</option>
          <option value="fill">Least filled first</option>
          <option value="students">Most students</option>
        </select>
      </Toolbar>

      {!visible.length ? <Empty icon={FiCalendar} text="No classes match" /> : groups.map(([title, list]) => (
        <section key={title || 'all'} className="dep-year">
          {title && <h3>{title} <span>{list.length}</span></h3>}
          <div className="dep-grid is-classes">
            {list.map((c, i) => <ClassCard key={c._id} c={c} i={i} teacherById={teacherById} onDetails={setOpen} onOpen={openInBuilder} />)}
          </div>
        </section>
      ))}

      {open && <ClassDetails c={open} term={term} teacherById={teacherById} onClose={() => setOpen(null)} onOpen={openInBuilder} />}
    </>
  )
}

/** HOD / assistant: the department's teachers, their load and classes. Only the HOD can change roles. */
export default function PartDepartment({ profile }) {
  const hodId = profile?.teacherId
  const isHod = profile?.role === 'hod'
  const [term, setTerm] = useState(() => sessionStorage.getItem('dep.term') || currentTermGuess())
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState('teachers')
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('all')
  const [sort, setSort] = useState('name')
  const [view, setView] = useState(() => localStorage.getItem('dep.view') || 'cards')
  const [pending, setPending] = useState(null)   // { teacher, role }
  const [busy, setBusy] = useState(false)
  const [notice, notify, clearNotice] = useNotice()

  const load = useCallback(() => {
    if (!hodId) return
    setLoading(true)
    call(`/hod/${hodId}/department?term=${encodeURIComponent(term)}`)
      .then(setData)
      .catch((e) => notify('error', e.message))
      .finally(() => setLoading(false))
  }, [hodId, term, notify])
  useEffect(load, [load])

  const pickTerm = (t) => { setTerm(t); sessionStorage.setItem('dep.term', t) }
  const pickView = (v) => { setView(v); localStorage.setItem('dep.view', v) }

  const teachers = useMemo(() => data?.teachers || [], [data])
  const classes = useMemo(() => data?.classes || [], [data])
  const scale = Math.max(HEAVY, ...teachers.map((t) => t.load.periods))

  const visible = useMemo(() => {
    const n = q.trim().toLowerCase()
    const rows = teachers.filter((t) => {
      if (n && ![fullName(t), t.staffId, ...subjectsOf(t), ...t.load.classes].join(' ').toLowerCase().includes(n)) return false
      if (filter === 'lead') return t.role !== 'teacher'
      if (filter === 'heavy') return t.load.periods >= HEAVY
      if (filter === 'none') return t.load.periods === 0
      return true
    })
    const byName = (a, b) => fullName(a).localeCompare(fullName(b))
    if (sort === 'load-desc') return [...rows].sort((a, b) => b.load.periods - a.load.periods || byName(a, b))
    if (sort === 'load-asc') return [...rows].sort((a, b) => a.load.periods - b.load.periods || byName(a, b))
    return rows
  }, [teachers, q, filter, sort])

  const summary = useMemo(() => {
    const teaching = teachers.filter((t) => t.load.periods > 0)
    const total = teachers.reduce((s, t) => s + t.load.periods, 0)
    return {
      total,
      avg: teaching.length ? Math.round(total / teaching.length) : 0,
      idle: teachers.length - teaching.length,
      published: classes.filter((c) => c.timetable === 'published').length,
      leads: teachers.filter((t) => t.role !== 'teacher').length,
      heavy: teachers.filter((t) => t.load.periods >= HEAVY).length,
    }
  }, [teachers, classes])

  const filterCount = {
    all: teachers.length,
    lead: summary.leads,
    heavy: summary.heavy,
    none: summary.idle,
  }

  const canEdit = (t) => isHod && t._id !== hodId && t.role !== 'hod'
  const askRole = (teacher, role) => { if (role !== teacher.role) setPending({ teacher, role }) }

  const apply = async () => {
    setBusy(true)
    try {
      const r = await call(`/hod/${hodId}/teachers/${pending.teacher._id}/role`, { method: 'PATCH', body: JSON.stringify({ role: pending.role }) })
      setData((d) => ({ ...d, teachers: d.teachers.map((t) => (t._id === r._id ? { ...t, role: r.role } : t)) }))
      notify('success', `${r.name} is now ${ROLE_LABEL[r.role]}`)
      setPending(null)
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  const columns = [
    {
      key: 'name', label: 'Teacher', className: 'is-primary',
      render: (t) => (
        <div className="dep-row-who">
          <Avatar teacher={t} size={32} />
          <div><strong>{fullName(t)}{t._id === hodId ? ' (you)' : ''}</strong><span>{[t.staffId, subjectsOf(t)[0]].filter(Boolean).join(' · ')}</span></div>
        </div>
      ),
    },
    { key: 'yearGroup', label: 'Year', render: (t) => t.yearGroup || '—' },
    {
      key: 'load', label: 'Periods / week',
      render: (t) => (
        <div className={`dep-row-load is-${loadLevel(t.load.periods)}`}>
          <div className="dep-load__bar"><span style={{ width: `${Math.min(100, (t.load.periods / scale) * 100)}%` }} /></div>
          <b>{t.load.periods}</b>
        </div>
      ),
    },
    { key: 'classes', label: 'Classes', render: (t) => t.load.classes.length || '—' },
    { key: 'role', label: 'Role', render: (t) => <RoleControl teacher={t} canEdit={canEdit(t)} onChange={askRole} /> },
  ]

  return (
    <div className="dep">
      <Notice notice={notice} onClose={clearNotice} />

      <section className="dep-hero">
        <div className="dep-hero__text">
          <span className="dep-hero__eyebrow">Department</span>
          <h2>{data?.department || profile?.department || 'Your department'}</h2>
          <p>
            {teachers.length} teacher{teachers.length === 1 ? '' : 's'} · {classes.length} class{classes.length === 1 ? '' : 'es'}
            {' · '}teaching load for {term}
          </p>
        </div>
        <div className="dep-hero__tools">
          <div className="dep-seg" role="group" aria-label="Term">
            {TERMS.map((t) => (
              <button key={t} type="button" className={t === term ? 'is-on' : ''} aria-pressed={t === term} onClick={() => pickTerm(t)}>{t}</button>
            ))}
          </div>
          <button type="button" className="dep-icon-btn" onClick={load} aria-label="Refresh" title="Refresh" disabled={loading}>
            <FiRefreshCw className={loading ? 'is-spinning' : ''} />
          </button>
        </div>
      </section>

      {loading && !data ? <Loading /> : (
        <>
          <Stats items={[
            { label: 'Teachers', value: teachers.length },
            { label: 'Periods this week', value: summary.total },
            { label: 'Average load', value: summary.avg },
            { label: 'Timetables published', value: `${summary.published} / ${classes.length}`, tone: summary.published === classes.length && classes.length ? 'success' : undefined },
            { label: 'Without lessons', value: summary.idle, tone: summary.idle ? 'warning' : undefined },
          ]} />

          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'teachers', label: 'Teachers', icon: FiUsers, count: teachers.length },
              { id: 'classes', label: 'Classes', icon: FiCalendar, count: classes.length },
            ]}
          />

          {tab === 'teachers' && (
            !teachers.length ? <Empty icon={FiUsers} text="No teachers found in your department" /> : (
              <>
                <Toolbar>
                  <SearchInput value={q} onChange={setQ} placeholder="Search name, subject or class…" />
                  <div className="dep-seg is-filters" role="group" aria-label="Filter teachers">
                    {FILTERS.map((f) => (
                      <button key={f.id} type="button" className={filter === f.id ? 'is-on' : ''} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                        {f.label}<em>{filterCount[f.id]}</em>
                      </button>
                    ))}
                  </div>
                  <select className="dep-sort" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort teachers">
                    <option value="name">Name A–Z</option>
                    <option value="load-desc">Most periods</option>
                    <option value="load-asc">Fewest periods</option>
                  </select>
                  <div className="dep-seg is-view" role="group" aria-label="View">
                    <button type="button" className={view === 'cards' ? 'is-on' : ''} aria-pressed={view === 'cards'} onClick={() => pickView('cards')} aria-label="Cards" title="Cards"><FiGrid /></button>
                    <button type="button" className={view === 'table' ? 'is-on' : ''} aria-pressed={view === 'table'} onClick={() => pickView('table')} aria-label="Table" title="Table"><FiList /></button>
                  </div>
                </Toolbar>

                {!visible.length ? <Empty icon={FiUsers} text="No teachers match" /> : view === 'cards' ? (
                  <div className="dep-grid">
                    {visible.map((t, i) => (
                      <TeacherCard key={t._id} t={t} i={i} me={t._id === hodId} canEdit={canEdit(t)} onRole={askRole} scale={scale} />
                    ))}
                  </div>
                ) : (
                  <DataTable columns={columns} rows={visible} empty="No teachers match" />
                )}
              </>
            )
          )}

          {tab === 'classes' && <ClassesView classes={classes} teachers={teachers} term={term} />}
        </>
      )}

      {pending && (
        <ConfirmDialog
          title={pending.role === 'hod_assistant' ? 'Appoint HOD assistant?' : 'Stand down as assistant?'}
          message={`${fullName(pending.teacher)} will become ${ROLE_LABEL[pending.role]}. ${pending.role === 'hod_assistant' ? 'They will get access to the Timetable Builder the next time they sign in.' : 'They will lose access to the Timetable Builder.'}`}
          confirmLabel="Confirm"
          busy={busy}
          onConfirm={apply}
          onCancel={() => setPending(null)}
        />
      )}
    </div>
  )
}
