import React, { useEffect, useState, useRef, useCallback } from 'react'
import { useOutletContext } from 'react-router-dom'
import {
  FiClipboard, FiCalendar, FiBookOpen, FiUser,
  FiChevronDown, FiChevronLeft, FiChevronRight, FiCheck,
  FiSave, FiPlus, FiEdit2, FiHash, FiAward, FiFileText,
  FiAlertCircle, FiList, FiGrid, FiLock, FiLayout, FiX,
  FiClock, FiUsers, FiInbox, FiImage, FiTrash2,
} from 'react-icons/fi'
import { Icons } from '../../assets/icons'
import API from '../../config/api'
import { useSettings } from '../../contexts/SettingsContext.jsx'
import { useSocket } from '../../contexts/SocketContext.jsx'
import PartSyllabus from './PartSyllabus'
import PartAssessment from './PartAssessment'
import PartMedia from './PartMedia'
import PartDepartment from './PartDepartment'
import '../../styles/Teacher/Teacher.css'
import '../../styles/components/SyllabusShared.css'
import { Notice } from '../../components/admin/AdminKit'
import { useNotice } from '../../components/admin/adminUtils'
import SafeHtml from '../../components/syllabus/SafeHtml'

// ─── Parts & sub-tabs ────────────────────────────────────────────────────────

const ALL_PARTS = [
  { value: 'assessment',    label: 'Assessment',        icon: <FiClipboard size={15} /> },
  { value: 'schedule',      label: 'Schedule',          icon: <FiCalendar  size={15} /> },
  { value: 'lesson-notes',  label: 'Lesson Notes',      icon: <FiBookOpen  size={15} /> },
  { value: 'syllabus',      label: 'Track Completion',  icon: <FiList      size={15} /> },
  { value: 'media',         label: 'Page & Gallery',    icon: <FiImage     size={15} /> },
  { value: 'profile',       label: 'Profile',           icon: <FiUser      size={15} /> },
  { value: 'timetable',     label: 'Timetable Builder', icon: <FiLayout    size={15} />, hodOnly: true },
  { value: 'department',    label: 'Department',        icon: <FiUsers     size={15} />, hodOnly: true },
]

const ASSESSMENT_TABS = ['Class Roster', 'Register', 'Class Assessment']
const PROFILE_TABS    = ['Profile', 'Status', 'Record']

const SUB_TABS = {
  assessment:    ASSESSMENT_TABS,
  schedule:      null,
  'lesson-notes': null,
  syllabus:      null,
  media:         null,
  profile:       PROFILE_TABS,
  timetable:     null,
  department:    null,
}

const TAB_ICON = {
  'Class Roster':     <FiList     size={14} />,
  'Register':         <FiGrid     size={14} />,
  'Class Assessment': <FiAward    size={14} />,
  'Profile':          <FiUser     size={14} />,
  'Status':           <FiHash     size={14} />,
  'Record':           <FiFileText size={14} />,
}

function todayStr() { return new Date().toISOString().slice(0, 10) }

const PART_KEY = 'teacherPortalPart'
const TAB_KEY  = 'teacherPortalTab'
function savedTab(part, tabs) {
  if (!tabs) return null
  try { const t = localStorage.getItem(`${TAB_KEY}:${part}`); return tabs.includes(t) ? t : tabs[0] } catch { return tabs[0] }
}

// ─── Rich-text editor ────────────────────────────────────────────────────────
function RichEditor({ value, onChange, minHeight = 220 }) {
  const ref = useRef(null)
  const [tableModal, setTableModal] = useState(false)
  const [tableRows, setTableRows] = useState(3)
  const [tableCols, setTableCols] = useState(3)

  useEffect(() => {
    if (ref.current && ref.current.innerHTML !== (value || '')) {
      ref.current.innerHTML = value || ''
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const exec = (cmd, arg) => { ref.current?.focus(); document.execCommand(cmd, false, arg) }

  const insertTable = (rows, cols) => {
    const cell = 'border:1px solid #94a3b8;padding:7px 12px;min-width:80px;text-align:left'
    const head = `<tr>${Array.from({ length: cols }, (_, i) => `<th style="${cell};background:#f1f5f9;font-weight:700">Col ${i + 1}</th>`).join('')}</tr>`
    const body = Array.from({ length: Math.max(1, rows - 1) }, () =>
      `<tr>${Array.from({ length: cols }, () => `<td style="${cell}">&nbsp;</td>`).join('')}</tr>`
    ).join('')
    exec('insertHTML', `<table style="border-collapse:collapse;width:100%;margin:8px 0">${head}${body}</table><p><br></p>`)
  }

  const toolbarBtn = (label, onDown, title) => (
    <button key={label} type="button" title={title || label}
      style={{ padding: '0 9px', height: 30, borderRadius: 6, border: '1px solid var(--border-color)', background: 'var(--background-page)', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 700, fontFamily: 'inherit', color: 'var(--color-text-primary)', whiteSpace: 'nowrap', transition: 'background 0.1s' }}
      onMouseEnter={e => e.currentTarget.style.background = 'var(--background-hover)'}
      onMouseLeave={e => e.currentTarget.style.background = 'var(--background-page)'}
      onMouseDown={e => { e.preventDefault(); onDown() }}>
      {label}
    </button>
  )

  return (
    <>
      {tableModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 3000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}
          onClick={e => { if (e.target === e.currentTarget) setTableModal(false) }}>
          <div style={{ background: 'var(--background-elevated)', border: '1px solid var(--border-color)', borderRadius: 16, padding: 24, width: '100%', maxWidth: 320, display: 'flex', flexDirection: 'column', gap: 16, boxShadow: '0 24px 64px rgba(0,0,0,0.28)' }}>
            <p style={{ margin: 0, fontWeight: 700, fontSize: '0.95rem', color: 'var(--color-text-primary)' }}>Insert Table</p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div className="tea-field"><span>Rows</span>
                <input className="tea-input" type="number" min="1" max="30" value={tableRows}
                  onChange={e => setTableRows(Math.max(1, Number(e.target.value)))} />
              </div>
              <div className="tea-field"><span>Columns</span>
                <input className="tea-input" type="number" min="1" max="12" value={tableCols}
                  onChange={e => setTableCols(Math.max(1, Number(e.target.value)))} />
              </div>
            </div>
            <p style={{ margin: 0, fontSize: '0.74rem', color: 'var(--color-text-muted)' }}>
              First row will be the header row.
            </p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="tea-btn tea-btn--ghost tea-btn--sm" type="button" onClick={() => setTableModal(false)}>Cancel</button>
              <button className="tea-btn tea-btn--sm" type="button" onClick={() => { insertTable(tableRows, tableCols); setTableModal(false) }}>
                Insert Table
              </button>
            </div>
          </div>
        </div>
      )}

      <div style={{ border: '1px solid var(--border-color)', borderRadius: 10, overflow: 'hidden', background: 'var(--background-elevated)' }}>
        {/* Toolbar */}
        <div style={{ display: 'flex', gap: 4, padding: '8px 10px', borderBottom: '1px solid var(--border-color)', background: 'var(--background-subtle)', flexWrap: 'wrap', alignItems: 'center' }}>
          {/* Text formatting */}
          {toolbarBtn('B', () => exec('bold'), 'Bold')}
          {toolbarBtn('I', () => exec('italic'), 'Italic')}
          {toolbarBtn('U', () => exec('underline'), 'Underline')}
          {toolbarBtn('S', () => exec('strikeThrough'), 'Strikethrough')}

          <div style={{ width: 1, height: 20, background: 'var(--border-color)', margin: '0 2px', flexShrink: 0 }} />

          {/* Headings */}
          {toolbarBtn('H1', () => exec('formatBlock', 'h2'), 'Heading 1')}
          {toolbarBtn('H2', () => exec('formatBlock', 'h3'), 'Heading 2')}
          {toolbarBtn('¶', () => exec('formatBlock', 'p'), 'Normal paragraph')}

          <div style={{ width: 1, height: 20, background: 'var(--border-color)', margin: '0 2px', flexShrink: 0 }} />

          {/* Lists */}
          {toolbarBtn('• List', () => exec('insertUnorderedList'), 'Bullet list')}
          {toolbarBtn('1. List', () => exec('insertOrderedList'), 'Numbered list')}

          <div style={{ width: 1, height: 20, background: 'var(--border-color)', margin: '0 2px', flexShrink: 0 }} />

          {/* Alignment */}
          {toolbarBtn('⬛L', () => exec('justifyLeft'), 'Align left')}
          {toolbarBtn('⬛C', () => exec('justifyCenter'), 'Align centre')}
          {toolbarBtn('⬛R', () => exec('justifyRight'), 'Align right')}

          <div style={{ width: 1, height: 20, background: 'var(--border-color)', margin: '0 2px', flexShrink: 0 }} />

          {/* Table */}
          {toolbarBtn('⊞ Table', () => setTableModal(true), 'Insert table')}

          {/* Undo / Redo */}
          <div style={{ width: 1, height: 20, background: 'var(--border-color)', margin: '0 2px', flexShrink: 0 }} />
          {toolbarBtn('↩', () => exec('undo'), 'Undo')}
          {toolbarBtn('↪', () => exec('redo'), 'Redo')}
        </div>

        {/* Editable area */}
        <div
          ref={ref}
          contentEditable
          suppressContentEditableWarning
          style={{ minHeight, padding: '14px 16px', outline: 'none', fontSize: '0.9rem', lineHeight: 1.7, color: 'var(--color-text-primary)', fontFamily: 'inherit', overflowY: 'auto' }}
          onInput={() => onChange(ref.current?.innerHTML || '')}
        />
      </div>
    </>
  )
}

// Shown in Roster / Register when the teacher isn't a class teacher.
function NoClass({ what }) {
  return (
    <div className="tea-part-content">
      <div className="tea-card">
        <div className="tea-empty-state">
          <FiUsers size={28} />
          <p>You're not assigned a class yet.</p>
          <span>The {what} is kept by class teachers. Your HOD or Management can assign you a class. You can still use Class Assessment for any class you teach.</span>
        </div>
      </div>
    </div>
  )
}

async function portalFetch(url, init) {
  const r = await fetch(`${API}${url}`, init)
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`)
  return d
}

// ─── Part 1a — Class Roster ──────────────────────────────────────────────────
function PartRoster({ profile, classInfo }) {
  const classId   = profile?.classTeacherOf?._id
  const teacherId = profile?.teacherId
  const [title,   setTitle]   = useState('Class Roster')
  const [content, setContent] = useState('')
  const [saved,   setSaved]   = useState({ title: 'Class Roster', content: '', updatedAt: null })
  const [editing, setEditing] = useState(false)
  const [saving,  setSaving]  = useState(false)
  const [loading, setLoading] = useState(true)
  const [notice, notify, clearNotice] = useNotice()

  useEffect(() => {
    if (!classId || !teacherId) return
    portalFetch(`/api/portal/class/${classId}/roster?teacherId=${teacherId}`)
      .then(d => {
        const next = { title: d.title || 'Class Roster', content: d.content || '', updatedAt: d.updatedAt || null }
        setSaved(next); setTitle(next.title); setContent(next.content)
      })
      .catch(e => notify('error', e.message))
      .finally(() => setLoading(false))
  }, [classId, teacherId, notify])

  if (!classId) return <NoClass what="class roster" />

  const dirty = editing && (title !== saved.title || content !== saved.content)
  const cancel = () => {
    if (dirty && !window.confirm('Discard your changes to the roster?')) return
    setTitle(saved.title); setContent(saved.content); setEditing(false)
  }

  const save = async () => {
    setSaving(true)
    try {
      const d = await portalFetch(`/api/portal/class/${classId}/roster`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, content, updatedBy: teacherId }),
      })
      setSaved({ title, content, updatedAt: d.updatedAt || new Date().toISOString() })
      setEditing(false)
      notify('success', 'Roster saved')
    } catch (e) { notify('error', e.message) } finally { setSaving(false) }
  }

  return (
    <div className="tea-part-content">
      <Notice notice={notice} onClose={clearNotice} />
      {editing ? (
        <div className="tea-card">
          <div className="tea-card__head">
            <span className="tea-card__title">Edit roster{dirty && <em className="tea-unsaved"> · unsaved</em>}</span>
            <div className="tea-card__action">
              <button className="tea-btn tea-btn--ghost tea-btn--sm" onClick={cancel} disabled={saving}>Cancel</button>
              <button className="tea-btn tea-btn--sm" onClick={save} disabled={saving || !dirty}><FiSave size={12} /> {saving ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
          <div className="tea-card__body" style={{ padding: '14px 20px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <input className="tea-roster-title-input" value={title} onChange={e => setTitle(e.target.value)} placeholder="Document title" />
            <RichEditor value={content} onChange={setContent} minHeight={300} />
          </div>
        </div>
      ) : (
        <div className="tea-card">
          <div className="tea-card__head">
            <span className="tea-card__title">{saved.title || 'Roster & Duty Assignments'}</span>
            <div className="tea-card__action">
              {saved.updatedAt && <span className="tea-muted-sm">Updated {new Date(saved.updatedAt).toLocaleDateString()}</span>}
              <button className="tea-btn tea-btn--sm" onClick={() => setEditing(true)} disabled={loading}>
                {saved.content ? <><FiEdit2 size={12} /> Edit</> : <><FiPlus size={12} /> Add roster</>}
              </button>
            </div>
          </div>
          <div className="tea-card__body" style={saved.content ? { padding: '14px 20px' } : {}}>
            {loading ? (
              <div className="tea-schedule-skeleton" style={{ padding: '14px 20px' }} aria-hidden="true">
                {Array.from({ length: 3 }, (_, i) => <div key={i} className="tea-schedule-skeleton__row" />)}
              </div>
            ) : saved.content ? (
              <SafeHtml className="sv-rich" html={saved.content} />
            ) : (
              <div className="tea-empty-state">
                <FiList size={28} />
                <p>No roster yet.</p>
                <span>Add duty assignments, seating or cleaning rotas for {profile?.classTeacherOf?.name || 'your class'}.</span>
              </div>
            )}
          </div>
        </div>
      )}

      {classInfo?.prefects?.length > 0 && (
        <div className="tea-card">
          <div className="tea-card__head"><span className="tea-card__title">Prefects</span></div>
          <div className="tea-card__body">
            {classInfo.prefects.map((pf, i) => (
              <div key={i} className="tea-row">
                <span className="tea-row__icon" />
                <span className="tea-row__label">{pf.role}</span>
                <span className="tea-row__value">{pf.student?.firstName} {pf.student?.lastName}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Part 1b — Register ──────────────────────────────────────────────────────
const shiftDay = (d, by) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + by); return x.toISOString().slice(0, 10) }
const dayLabel = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

function PartRegister({ profile, classInfo }) {
  const classId   = profile?.classTeacherOf?._id
  const teacherId = profile?.teacherId
  const students  = React.useMemo(() => [...(classInfo?.students || [])]
    .sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`)), [classInfo])
  const [date,    setDate]    = useState(todayStr())
  const [records, setRecords] = useState({})
  const [savedMap, setSavedMap] = useState(null)   // what's stored for this date (null = not taken)
  const [loading, setLoading] = useState(true)
  const [saving,  setSaving]  = useState(false)
  const [query,   setQuery]   = useState('')
  const [history, setHistory] = useState([])        // [{ date, absent }]
  const [notice, notify, clearNotice] = useNotice()

  const allPresent = React.useCallback(() => Object.fromEntries(students.map(s => [s._id, 'present'])), [students])

  // The register for the chosen date (everyone present if not taken yet).
  useEffect(() => {
    if (!classId || !teacherId) return
    setLoading(true)
    portalFetch(`/api/portal/class/${classId}/register?teacherId=${teacherId}&date=${date}`)
      .then(d => {
        const doc = d.records?.[0]
        if (doc?.records?.length) {
          const map = allPresent()
          doc.records.forEach(rec => { map[String(rec.student?._id || rec.student)] = rec.status })
          setRecords(map); setSavedMap(map)
        } else { setRecords(allPresent()); setSavedMap(null) }
      })
      .catch(e => notify('error', e.message))
      .finally(() => setLoading(false))
  }, [date, classId, teacherId, allPresent, notify])

  // Recent registers, for the strip of days and each student's absences.
  const loadHistory = React.useCallback(() => {
    if (!classId || !teacherId) return
    portalFetch(`/api/portal/class/${classId}/register?teacherId=${teacherId}`)
      .then(d => setHistory((d.records || []).map(r => ({
        date: new Date(r.date).toISOString().slice(0, 10),
        absentIds: (r.records || []).filter(x => x.status === 'absent').map(x => String(x.student?._id || x.student)),
      }))))
      .catch(() => {})
  }, [classId, teacherId])
  useEffect(() => { loadHistory() }, [loadHistory])

  if (!classId) return <NoClass what="register" />

  const dirty = savedMap ? students.some(s => (records[s._id] || 'present') !== (savedMap[s._id] || 'present')) : true
  const absences = Object.fromEntries(students.map(s => [s._id, history.filter(h => h.absentIds.includes(String(s._id))).length]))
  const toggle = (id) => setRecords(p => ({ ...p, [id]: p[id] === 'absent' ? 'present' : 'absent' }))
  const markAll = (status) => setRecords(Object.fromEntries(students.map(s => [s._id, status])))
  const go = (next) => {
    if (savedMap && dirty && !window.confirm('You have unsaved changes for this day. Discard them?')) return
    setDate(next)
  }

  const save = async () => {
    setSaving(true)
    try {
      await portalFetch(`/api/portal/class/${classId}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, markedBy: teacherId, teacherId, records: students.map(s => ({ student: s._id, status: records[s._id] || 'present' })) }),
      })
      setSavedMap({ ...records })
      notify('success', `Register saved for ${dayLabel(date)}`)
      loadHistory()
    } catch (e) { notify('error', e.message) } finally { setSaving(false) }
  }

  const presentCt = students.filter(s => records[s._id] !== 'absent').length
  const absentCt  = students.length - presentCt
  const weekday   = new Date(`${date}T00:00:00Z`).getUTCDay()
  const visible   = students.filter(s => !query.trim() || `${s.firstName} ${s.lastName} ${s.studentId}`.toLowerCase().includes(query.trim().toLowerCase()))
  const recent    = history.slice(0, 10)

  return (
    <div className="tea-part-content">
      <Notice notice={notice} onClose={clearNotice} />
      <div className="tea-card">
        <div className="tea-card__head tea-reg-head">
          <div className="tea-reg-date">
            <button className="tea-btn tea-btn--ghost tea-btn--sm" onClick={() => go(shiftDay(date, -1))} aria-label="Previous day"><FiChevronLeft size={14} /></button>
            <input type="date" className="tea-date-input" value={date} max={todayStr()} onChange={e => e.target.value && go(e.target.value)} aria-label="Register date" />
            <button className="tea-btn tea-btn--ghost tea-btn--sm" onClick={() => go(shiftDay(date, 1))} disabled={date >= todayStr()} aria-label="Next day"><FiChevronRight size={14} /></button>
            {date !== todayStr() && <button className="tea-btn tea-btn--ghost tea-btn--sm" onClick={() => go(todayStr())}>Today</button>}
          </div>
          <div className="tea-card__action">
            <span className={`tea-reg-status${savedMap ? (dirty ? ' is-dirty' : ' is-saved') : ''}`}>
              {loading ? 'Loading…' : !savedMap ? 'Not taken yet' : dirty ? 'Unsaved changes' : <><FiCheck size={12} /> Saved</>}
            </span>
            <button className="tea-btn tea-btn--sm" onClick={save} disabled={saving || loading || !students.length || (savedMap && !dirty)}>
              <FiSave size={12} />{saving ? 'Saving…' : 'Save register'}
            </button>
          </div>
        </div>
        <div className="tea-card__body" style={{ padding: '14px 20px' }}>
          {(weekday === 0 || weekday === 6) && <p className="tea-reg-warn"><FiAlertCircle size={13} /> {dayLabel(date)} is a weekend.</p>}

          {recent.length > 0 && (
            <div className="tea-reg-days" aria-label="Recent registers">
              {recent.map(h => (
                <button key={h.date} type="button" className={`tea-reg-day${h.date === date ? ' is-on' : ''}`} onClick={() => go(h.date)}>
                  <span>{dayLabel(h.date)}</span>
                  <small>{h.absentIds.length ? `${h.absentIds.length} absent` : 'All present'}</small>
                </button>
              ))}
            </div>
          )}

          <div className="tea-register-summary">
            <span className="tea-register-stat tea-register-stat--present">Present: {presentCt}</span>
            <span className="tea-register-stat tea-register-stat--absent">Absent: {absentCt}</span>
            <span className="tea-register-stat">Total: {students.length}</span>
            <span style={{ flex: 1 }} />
            <button className="tea-btn tea-btn--ghost tea-btn--sm" onClick={() => markAll('present')}>All present</button>
            <button className="tea-btn tea-btn--ghost tea-btn--sm" onClick={() => markAll('absent')}>All absent</button>
          </div>

          {students.length > 8 && (
            <input className="tea-input tea-reg-search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Find a student…" aria-label="Find a student" />
          )}

          {students.length === 0 ? <p className="tea-empty">No students in this class.</p> : (
            <div className="tea-register-grid">
              {visible.map(s => {
                const absent = records[s._id] === 'absent'
                return (
                  <button type="button" key={s._id} className={`tea-register-row${absent ? ' tea-register-row--absent' : ''}`} onClick={() => toggle(s._id)} aria-pressed={absent}>
                    <span className="tea-register-num">{students.indexOf(s) + 1}</span>
                    <span className="tea-register-name">{s.lastName}, {s.firstName}</span>
                    <span className="tea-register-id">{s.studentId}{absences[s._id] ? ` · ${absences[s._id]} absence${absences[s._id] > 1 ? 's' : ''}` : ''}</span>
                    <span className={`tea-register-toggle tea-register-toggle--${absent ? 'absent' : 'present'}`}>
                      {absent ? 'Absent' : 'Present'}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
          <p className="tea-reg-tip">Tap a student to switch between present and absent, then save.</p>
        </div>
      </div>
    </div>
  )
}

// ─── Part 2 — Schedule ───────────────────────────────────────────────────────
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']

const TODAY_ABBR = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date().getDay()]
// Sep–Dec Term 1, Jan–Apr Term 2, May–Aug Term 3
const currentTermGuess = () => { const m = new Date().getMonth(); return m >= 8 ? 'Term 1' : m <= 3 ? 'Term 2' : 'Term 3' }

function PartSchedule({ profile }) {
  const teacherId = profile?.teacherId
  const [schedule, setSchedule] = useState(null)
  const [term,     setTerm]     = useState(currentTermGuess)
  const [now,      setNow]      = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60000); return () => clearInterval(t) }, [])

  useEffect(() => {
    if (!teacherId) return
    setSchedule(null)
    fetch(`${API}/api/portal/teacher/${teacherId}/schedule?term=${encodeURIComponent(term)}`)
      .then(r => r.json()).then(d => setSchedule(d.schedule || {})).catch(() => setSchedule({}))
  }, [teacherId, term])

  const slots = React.useMemo(() => {
    if (!schedule) return []
    const set = new Set()
    Object.values(schedule).forEach(ps => ps.forEach(p => set.add(`${p.startTime}–${p.endTime}`)))
    return [...set].sort()
  }, [schedule])

  // Summary stats for the strip above the grid — total periods this term,
  // and how many distinct classes/subjects that spans, so a teacher sees
  // their week's shape at a glance before scanning the grid itself.
  const stats = React.useMemo(() => {
    if (!schedule) return null
    const periods = Object.values(schedule).flat()
    const classes = new Set(periods.map(p => p.class?.name).filter(Boolean))
    const subjects = new Set(periods.map(p => p.subject?.name).filter(Boolean))
    return { periods: periods.length, classes: classes.size, subjects: subjects.size }
  }, [schedule])

  // Today's lessons, with the one in progress and the next one.
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  const todays = [...(schedule?.[TODAY_ABBR] || [])].sort((a, b) => a.startTime.localeCompare(b.startTime))
  const current = todays.find(p => p.startTime <= hhmm && hhmm < p.endTime)
  const next = todays.find(p => p.startTime > hhmm)

  return (
    <div className="tea-part-content">
      {schedule && DAYS.includes(TODAY_ABBR) && (
        <div className="tea-today">
          <div className="tea-today__head">
            <strong>Today</strong>
            <span>{todays.length ? `${todays.length} lesson${todays.length > 1 ? 's' : ''}` : 'No lessons'}</span>
          </div>
          {current && <div className="tea-today__now"><small>Now · until {current.endTime}</small><b>{current.subject?.name || 'Lesson'}</b><span>{current.class?.name}</span></div>}
          {next && <div className="tea-today__next"><small>Next · {next.startTime}</small><b>{next.subject?.name || 'Lesson'}</b><span>{next.class?.name}</span></div>}
          {!current && !next && todays.length > 0 && <div className="tea-today__next"><small>Done for today</small><b>All {todays.length} lessons finished</b></div>}
        </div>
      )}
      <div className="tea-card">
        <div className="tea-card__head">
          <span className="tea-card__title">Weekly Schedule</span>
          <div className="tea-term-switch">
            {['Term 1', 'Term 2', 'Term 3'].map(t => (
              <button key={t} className={`tea-term-btn${term === t ? ' tea-term-btn--active' : ''}`} onClick={() => setTerm(t)}>
                {t}
              </button>
            ))}
          </div>
        </div>

        {stats && stats.periods > 0 && (
          <div className="tea-schedule-stats">
            <div className="tea-schedule-stat">
              <FiClock size={14} />
              <span><strong>{stats.periods}</strong> periods / week</span>
            </div>
            <div className="tea-schedule-stat">
              <FiUsers size={14} />
              <span><strong>{stats.classes}</strong> class{stats.classes !== 1 ? 'es' : ''}</span>
            </div>
            <div className="tea-schedule-stat">
              <FiBookOpen size={14} />
              <span><strong>{stats.subjects}</strong> subject{stats.subjects !== 1 ? 's' : ''}</span>
            </div>
          </div>
        )}

        <div className="tea-card__body" style={{ padding: '14px 20px' }}>
          {!schedule ? (
            <div className="tea-schedule-skeleton" aria-hidden="true">
              {Array.from({ length: 3 }, (_, i) => <div key={i} className="tea-schedule-skeleton__row" />)}
            </div>
          ) : slots.length === 0 ? (
            <div className="tea-empty-state">
              <FiCalendar size={28} />
              <p>No periods assigned for {term}.</p>
              <span>Once the timetable is published, lessons for this term will appear here.</span>
            </div>
          ) : (
            <div className="tea-schedule-wrap">
              <div className="tea-schedule-grid">
                <div className="tea-schedule-corner" />
                {DAYS.map(d => (
                  <div key={d} className={`tea-schedule-day-head${d === TODAY_ABBR ? ' tea-schedule-day-head--today' : ''}`}>
                    {d}
                  </div>
                ))}
                {slots.map(slot => {
                  const [start, end] = slot.split('–')
                  return (
                    <React.Fragment key={slot}>
                      <div className="tea-schedule-time">{start}</div>
                      {DAYS.map(day => {
                        const p = schedule[day]?.find(x => x.startTime === start && x.endTime === end)
                        return (
                          <div
                            key={day}
                            className={`tea-schedule-cell${p ? ' tea-schedule-cell--filled' : ''}${day === TODAY_ABBR ? ' tea-schedule-cell--today' : ''}${p && p === current ? ' tea-schedule-cell--now' : ''}`}
                          >
                            {p && (
                              <div className="tea-schedule-lesson">
                                <span className="tea-schedule-subj">{p.subject?.name || '—'}</span>
                                <span className="tea-schedule-class">{p.class?.name || ''}</span>
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </React.Fragment>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Part 3 — Lesson Notes ───────────────────────────────────────────────────
const NOTE_BLANK = { title: '', content: '', term: 'Term 1', visibleOn: ['syllabus', 'library'] }

function PartLessonNotes({ profile }) {
  const teacherId = profile?.teacherId
  const subjectId = profile?.subject?._id
  const classId   = profile?.classTeacherOf?._id

  const [notes,   setNotes]   = useState(null)
  const [editing, setEditing] = useState(null)       // 'new' | note
  const [draft,   setDraft]   = useState(NOTE_BLANK)
  const [start,   setStart]   = useState(NOTE_BLANK)
  const [saving,  setSaving]  = useState(false)
  const [query,   setQuery]   = useState('')
  const [termF,   setTermF]   = useState('')
  const [notice, notify, clearNotice] = useNotice()

  const load = useCallback(() => {
    if (!teacherId) return
    portalFetch(`/api/portal/teacher/${teacherId}/lesson-notes`)
      .then(setNotes).catch(e => { setNotes([]); notify('error', e.message) })
  }, [teacherId, notify])

  useEffect(() => { load() }, [load])

  const open = (n) => {
    const d = n === 'new' ? NOTE_BLANK : { title: n.title, content: n.content || '', term: n.term || 'Term 1', visibleOn: n.visibleOn || [] }
    setEditing(n); setDraft(d); setStart(d)
  }
  const dirty = editing && JSON.stringify(draft) !== JSON.stringify(start)
  const close = () => { if (!dirty || window.confirm('Discard your changes to this note?')) setEditing(null) }
  const set = (k) => (v) => setDraft(d => ({ ...d, [k]: v }))
  const toggleVis = v => setDraft(d => ({ ...d, visibleOn: d.visibleOn.includes(v) ? d.visibleOn.filter(x => x !== v) : [...d.visibleOn, v] }))

  const save = async () => {
    if (!teacherId || !draft.title.trim()) return
    setSaving(true)
    try {
      if (editing === 'new') {
        await portalFetch('/api/portal/lesson-notes', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ teacherId, subjectId, classId, ...draft }),
        })
      } else {
        await portalFetch(`/api/portal/lesson-notes/${editing._id}`, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ teacherId, ...draft }),
        })
      }
      notify('success', `“${draft.title}” saved`)
      setEditing(null); load()
    } catch (e) { notify('error', e.message) } finally { setSaving(false) }
  }

  const remove = async () => {
    if (!window.confirm(`Delete “${editing.title}”? This can't be undone.`)) return
    setSaving(true)
    try {
      await portalFetch(`/api/portal/lesson-notes/${editing._id}?teacherId=${teacherId}`, { method: 'DELETE' })
      notify('success', 'Note deleted')
      setEditing(null); load()
    } catch (e) { notify('error', e.message) } finally { setSaving(false) }
  }

  if (editing) return (
    <div className="tea-part-content">
      <Notice notice={notice} onClose={clearNotice} />
      <div className="tea-card">
        <div className="tea-card__head">
          <span className="tea-card__title">{editing === 'new' ? 'New lesson note' : 'Edit note'}{dirty && <em className="tea-unsaved"> · unsaved</em>}</span>
          <div className="tea-card__action">
            {editing !== 'new' && <button className="tea-btn tea-btn--ghost tea-btn--sm tea-btn--danger" onClick={remove} disabled={saving}><FiTrash2 size={12} /> Delete</button>}
            <button className="tea-btn tea-btn--ghost tea-btn--sm" onClick={close} disabled={saving}>Cancel</button>
          </div>
        </div>
        <div className="tea-card__body tea-card__body--pad tea-note-editor">
          <div className="tea-field">
            <span>Title</span>
            <input className="tea-input" placeholder="e.g. Introduction to Quadratic Equations" value={draft.title} onChange={e => set('title')(e.target.value)} autoFocus={editing === 'new'} />
          </div>
          <div className="tea-note-editor__row">
            <div className="tea-field">
              <span>Term</span>
              <select className="tea-select" value={draft.term} onChange={e => set('term')(e.target.value)}>
                <option>Term 1</option><option>Term 2</option><option>Term 3</option>
              </select>
            </div>
          </div>
          <RichEditor key={editing === 'new' ? 'new' : editing._id} value={draft.content} onChange={set('content')} minHeight={300} />

          <div className="tea-note-publish">
            <div className="tea-note-publish__row">
              <span className="tea-note-publish__label">Publish to:</span>
              {['syllabus', 'library'].map(v => (
                <label key={v} className="tea-checkbox tea-note-publish__checkbox">
                  <input type="checkbox" checked={draft.visibleOn.includes(v)} onChange={() => toggleVis(v)} />
                  {v.charAt(0).toUpperCase() + v.slice(1)}
                </label>
              ))}
              {!draft.visibleOn.length && <span className="tea-muted-sm">Private: only you will see it</span>}
            </div>
            <button className="tea-btn tea-btn--wide tea-note-publish__save" onClick={save} disabled={saving || !draft.title.trim() || !dirty}>
              <FiSave size={16} />
              {saving ? 'Saving…' : draft.visibleOn.length ? 'Save & publish' : 'Save'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )

  const needle = query.trim().toLowerCase()
  const shown = (notes || []).filter(n => (!termF || n.term === termF) && (!needle || `${n.title} ${n.subject?.name || ''}`.toLowerCase().includes(needle)))

  return (
    <div className="tea-part-content">
      <Notice notice={notice} onClose={clearNotice} />
      <div className="tea-note-list-head">
        <input className="tea-input tea-note-search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search your notes…" aria-label="Search notes" />
        <select className="tea-select tea-note-term" value={termF} onChange={e => setTermF(e.target.value)} aria-label="Term">
          <option value="">All terms</option><option>Term 1</option><option>Term 2</option><option>Term 3</option>
        </select>
        <button className="tea-btn tea-btn--sm" onClick={() => open('new')}><FiPlus size={13} /> New note</button>
      </div>

      {notes === null ? (
        <div className="tea-card">
          <div className="tea-schedule-skeleton" style={{ padding: '14px 20px' }} aria-hidden="true">
            {Array.from({ length: 3 }, (_, i) => <div key={i} className="tea-schedule-skeleton__row" />)}
          </div>
        </div>
      ) : notes.length === 0 ? (
        <div className="tea-card">
          <div className="tea-empty-state">
            <FiInbox size={28} />
            <p>No lesson notes yet.</p>
            <span>Write your first note and choose whether it appears on the syllabus, the library, or both.</span>
          </div>
        </div>
      ) : !shown.length ? (
        <p className="tea-empty">No notes match your search.</p>
      ) : (
        <div className="tea-note-list">
          {shown.map(n => (
            <button key={n._id} type="button" className="tea-note-row" onClick={() => open(n)}>
              <div className="tea-note-row__body">
                <div className="tea-note-row__title">{n.title}</div>
                <div className="tea-note-row__meta">
                  {[n.subject?.name, n.term, `Updated ${new Date(n.updatedAt || n.createdAt).toLocaleDateString()}`].filter(Boolean).join(' · ')}
                </div>
                <div className="tea-note-row__pills">
                  {(n.visibleOn || []).map(v => (
                    <span key={v} className={`tea-note-pill tea-note-pill--${v}`}>{v}</span>
                  ))}
                  {!(n.visibleOn || []).length && <span className="tea-note-pill">Private</span>}
                  {n.syllabusHidden && (n.visibleOn || []).includes('syllabus') && (
                    <span className="tea-note-pill tea-note-pill--hidden" title={n.syllabusHidden.note || undefined}>
                      Hidden from syllabus by Academics{n.syllabusHidden.note ? `: ${n.syllabusHidden.note}` : ''}
                    </span>
                  )}
                </div>
              </div>
              <FiEdit2 size={13} className="tea-note-row__edit" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Part 4 — Profile ────────────────────────────────────────────────────────
function DocPlaceholder({ label }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '11px 20px', borderBottom: '1px solid var(--border-color)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ width: 32, height: 32, borderRadius: 8, background: 'var(--background-subtle)', border: '1px dashed var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <FiFileText size={14} style={{ color: 'var(--color-text-muted)' }} />
        </span>
        <span style={{ fontSize: '0.82rem', color: 'var(--color-text-primary)' }}>{label}</span>
      </div>
      <span style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--color-text-muted)', background: 'var(--background-subtle)', border: '1px solid var(--border-color)', borderRadius: 20, padding: '2px 10px' }}>Not uploaded</span>
    </div>
  )
}

function InfoRow({ label, value, accent }) {
  return (
    <div className="tea-row">
      <span className="tea-row__icon" />
      <span className="tea-row__label">{label}</span>
      <span className="tea-row__value" style={accent ? { color: 'var(--color-accent)', fontWeight: 600 } : undefined}>{value || '—'}</span>
    </div>
  )
}

function PartProfile({ tab, profile }) {
  if (!profile) return <p className="tea-empty" style={{ padding: 60 }}>Loading profile…</p>

  const initials  = (profile.name || '').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()
  const roleLabel = { teacher: 'Class Teacher', hod: 'Head of Department', hod_assistant: 'HOD Assistant' }[profile.role] || 'Teacher'
  const roleCls   = `tea-role-badge tea-role-badge--${profile.role || 'teacher'}`

  const Hero = () => (
    <div className="tea-profile-hero">
      <div style={{ width: 72, height: 72, borderRadius: '50%', background: 'var(--color-accent)', color: 'var(--color-accent-fg)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '1.5rem', flexShrink: 0 }}>
        {profile.photo
          ? <img src={profile.photo} alt="" style={{ width: 72, height: 72, borderRadius: '50%', objectFit: 'cover' }} />
          : initials}
      </div>
      <div className="tea-profile-hero__info">
        <p className="tea-profile-hero__name">{profile.name}</p>
        <p className="tea-profile-hero__id">{profile.staffId} · {profile.department}</p>
        <div className="tea-chips">
          <span className={roleCls}>{roleLabel}</span>
          {profile.subject?.name && <span className="tea-chip tea-chip--accent">{profile.subject.name}</span>}
          {profile.yearGroup     && <span className="tea-chip">{profile.yearGroup}</span>}
        </div>
      </div>
    </div>
  )

  // ── Status tab ──────────────────────────────────────────────────────────────
  if (tab === 'Status') return (
    <div className="tea-part-content">
      <Hero />
      <div className="tea-card">
        <div className="tea-card__head"><span className="tea-card__title">Employment Details</span></div>
        <div className="tea-card__body">
          <InfoRow label="Role"          value={roleLabel} accent />
          <InfoRow label="Staff ID"      value={profile.staffId} />
          <InfoRow label="Department"    value={profile.department} />
          <InfoRow label="Year Group"    value={profile.yearGroup} />
          <InfoRow label="Class"         value={profile.classTeacherOf?.name} />
          <InfoRow label="Subject"       value={profile.subject?.name} />
          <InfoRow label="Position"      value={profile.position} />
          <InfoRow label="Qualification" value={profile.qualification} />
          <InfoRow label="Years of Svc." value={profile.yearsOfService ? `${profile.yearsOfService} yr${profile.yearsOfService !== 1 ? 's' : ''}` : null} />
          <InfoRow label="Status"        value={profile.status || 'Active'} accent />
        </div>
      </div>

      <div className="tea-card">
        <div className="tea-card__head"><span className="tea-card__title">Identification</span></div>
        <div className="tea-card__body">
          <DocPlaceholder label="Ghana Card" />
          <DocPlaceholder label="SSNIT Number" />
          <DocPlaceholder label="TIN" />
        </div>
      </div>
    </div>
  )

  // ── Record tab ──────────────────────────────────────────────────────────────
  if (tab === 'Record') return (
    <div className="tea-part-content">
      <Hero />
      <div className="tea-card">
        <div className="tea-card__head"><span className="tea-card__title">Academic Certificates</span></div>
        <div className="tea-card__body">
          <DocPlaceholder label="Birth Certificate" />
          <DocPlaceholder label="JHS Certificate (BECE)" />
          <DocPlaceholder label="SHS Certificate (WASSCE)" />
          <DocPlaceholder label="NTC Certificate" />
          <DocPlaceholder label="Degree / Diploma" />
        </div>
      </div>

      <div className="tea-card">
        <div className="tea-card__head"><span className="tea-card__title">Service Record</span></div>
        <div className="tea-card__body">
          <InfoRow label="Staff ID"  value={profile.staffId} />
          <InfoRow label="Username"  value={profile.username} />
          <InfoRow label="Email"     value={profile.email} />
          <p className="tea-record-note" style={{ margin: '12px 20px 14px', fontSize: '0.78rem', color: 'var(--color-text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <FiAlertCircle size={13} />
            Full service history will be available once records are uploaded by the admin.
          </p>
        </div>
      </div>
    </div>
  )

  // ── Profile tab (default) ────────────────────────────────────────────────────
  return (
    <div className="tea-part-content">
      <Hero />

      <div className="tea-card">
        <div className="tea-card__head"><span className="tea-card__title">Personal Information</span></div>
        <div className="tea-card__body">
          <InfoRow label="Full Name"    value={profile.name} />
          <InfoRow label="Gender"       value={profile.gender} />
          <InfoRow label="Nationality"  value={profile.nationality || 'Ghanaian'} />
        </div>
      </div>

      <div className="tea-card">
        <div className="tea-card__head"><span className="tea-card__title">Contact Details</span></div>
        <div className="tea-card__body">
          <InfoRow label="Email"    value={profile.email} />
          <InfoRow label="Phone"    value={profile.phone} />
          <InfoRow label="Address"  value={profile.address} />
        </div>
      </div>

      <div className="tea-card">
        <div className="tea-card__head"><span className="tea-card__title">School Assignment</span></div>
        <div className="tea-card__body">
          <InfoRow label="Department"  value={profile.department} />
          <InfoRow label="Year Group"  value={profile.yearGroup} />
          <InfoRow label="Class"       value={profile.classTeacherOf?.name} />
          <InfoRow label="Subject"     value={profile.subject?.name} />
        </div>
      </div>

      <div className="tea-card">
        <div className="tea-card__head"><span className="tea-card__title">Documents</span></div>
        <div className="tea-card__body">
          <DocPlaceholder label="Passport Photo" />
          <DocPlaceholder label="Ghana Card" />
          <DocPlaceholder label="NTC Certificate" />
          <DocPlaceholder label="Degree / Diploma" />
        </div>
      </div>
    </div>
  )
}

// ─── Part 5 — HOD Timetable Builder ─────────────────────────────────────────

// Standard school periods used when no timetable exists yet
const DEFAULT_SLOTS = [
  { start: '07:30', end: '08:10' },
  { start: '08:10', end: '08:50' },
  { start: '08:50', end: '09:30' },
  { start: '09:30', end: '10:10' },
  { start: '10:30', end: '11:10' },
  { start: '11:10', end: '11:50' },
  { start: '11:50', end: '12:30' },
  { start: '13:30', end: '14:10' },
  { start: '14:10', end: '14:50' },
]

function PartTimetableBuilder({ profile }) {
  const teacherId = profile?.teacherId
  const isHod     = ['hod', 'hod_assistant'].includes(profile?.role)

  const [classes,    setClasses]    = useState([])
  const [teachers,   setTeachers]   = useState([])
  const [selClassId, setSelClassId] = useState(null)
  const [selYg,      setSelYg]      = useState('SHS 1')
  const [term,       setTerm]       = useState(currentTermGuess)
  const [baseline,   setBaseline]   = useState('{}')   // periods as last loaded/saved
  const [notice, notify, clearNotice] = useNotice()
  // periods: { 'Mon:07:30': { subjectId, teacherId } }
  const [periods,    setPeriods]    = useState({})
  const [modal,      setModal]      = useState(null)  // { day, start, end } | null
  const [modalForm,  setModalForm]  = useState({ subjectId: '', teacherId: '' })
  const [saving,     setSaving]     = useState(false)
  const [saved,      setSaved]      = useState(false)
  const [loading,    setLoading]    = useState(false)

  // Fetch classes & teachers for this HOD's department
  useEffect(() => {
    if (!teacherId || !isHod) return
    Promise.all([
      portalFetch(`/api/portal/hod/${teacherId}/classes`),
      portalFetch(`/api/portal/hod/${teacherId}/teachers`),
    ]).then(([cls, tch]) => {
      setClasses(Array.isArray(cls) ? cls : [])
      setTeachers(Array.isArray(tch) ? tch : [])
    }).catch(e => notify('error', e.message))
  }, [teacherId, isHod, notify])

  // Filtered class list by year group
  const filteredClasses = classes.filter(c => c.yearGroup === selYg)

  // Load existing timetable when class or term changes
  useEffect(() => {
    if (!selClassId || !teacherId || !isHod) return
    setLoading(true)
    setPeriods({}); setBaseline('{}')
    portalFetch(`/api/portal/hod/${teacherId}/timetable/${selClassId}?term=${encodeURIComponent(term)}`)
      .then(tt => {
        const map = {}
        ;(tt.periods || []).forEach(p => {
          const key = `${p.day}:${p.startTime}`
          map[key] = {
            subjectId: p.subject?._id || p.subject || '',
            teacherId: p.teacher?._id || p.teacher || '',
            subjectName:  p.subject?.name  || '',
            teacherName:  p.teacher ? `${p.teacher.firstName || ''} ${p.teacher.lastName || ''}`.trim() : '',
          }
        })
        setPeriods(map); setBaseline(JSON.stringify(map))
      })
      .catch(e => notify('error', e.message))
      .finally(() => setLoading(false))
  }, [selClassId, term, teacherId, isHod, notify])

  const dirty = JSON.stringify(periods) !== baseline
  // Ask before leaving a class/term with unsaved periods.
  const guard = (fn) => () => { if (!dirty || window.confirm('You have unsaved timetable changes. Discard them?')) fn() }

  const openModal = (day, slot) => {
    const key  = `${day}:${slot.start}`
    const existing = periods[key] || {}
    setModalForm({ subjectId: existing.subjectId || '', teacherId: existing.teacherId || '' })
    setModal({ day, start: slot.start, end: slot.end, key })
  }

  const applyModal = () => {
    if (!modal) return
    const teacher = teachers.find(t => String(t._id) === modalForm.teacherId)
    const subject = teacher?.subject
    setPeriods(prev => ({
      ...prev,
      [modal.key]: {
        subjectId:   subject?._id  || modalForm.subjectId,
        teacherId:   modalForm.teacherId,
        subjectName: subject?.name || '',
        teacherName: teacher ? `${teacher.firstName} ${teacher.lastName}`.trim() : '',
      },
    }))
    setModal(null)
  }

  const clearPeriod = (key) => {
    setPeriods(prev => { const n = { ...prev }; delete n[key]; return n })
    setModal(null)
  }

  const save = async () => {
    if (!selClassId || !teacherId) return
    setSaving(true)
    try {
      const periodsArr = Object.entries(periods).map(([key, v]) => {
        const [day, startTime] = key.split(':')
        const slot = DEFAULT_SLOTS.find(s => s.start === startTime)
        return {
          day,
          startTime,
          endTime:  slot?.end || '',
          subject:  v.subjectId  || undefined,
          teacher:  v.teacherId  || undefined,
        }
      })
      await portalFetch(`/api/portal/hod/${teacherId}/timetable/${selClassId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ term, createdBy: teacherId, periods: periodsArr }),
      })
      setBaseline(JSON.stringify(periods))
      setSaved(true); setTimeout(() => setSaved(false), 2500)
      notify('success', `Timetable saved for ${term}`)
    } catch (e) { notify('error', e.message) } finally { setSaving(false) }
  }

  if (!isHod) return (
    <div className="tea-part-content">
      <div className="tea-hod-gate">
        <span className="tea-hod-gate__icon"><FiLock /></span>
        <h3 className="tea-hod-gate__title">HOD Access Only</h3>
        <p className="tea-hod-gate__sub">
          The Timetable Builder is available to HODs and HOD Assistants only.
        </p>
      </div>
    </div>
  )

  const selClass = classes.find(c => c._id === selClassId)

  return (
    <div className="tea-part-content">
      <Notice notice={notice} onClose={clearNotice} />
      {/* Period editor modal */}
      {modal && (
        <div className="tea-tt-modal-backdrop" onClick={e => { if (e.target === e.currentTarget) setModal(null) }}>
          <div className="tea-tt-modal">
            <h3 className="tea-tt-modal__title">{modal.day} · {modal.start}–{modal.end}</h3>

            <div className="tea-field">
              <span>Teacher (subject auto-fills)</span>
              <select className="tea-select" value={modalForm.teacherId}
                onChange={e => setModalForm(p => ({ ...p, teacherId: e.target.value }))}>
                <option value="">— select teacher —</option>
                {teachers.map(t => (
                  <option key={t._id} value={t._id}>
                    {t.firstName} {t.lastName}{t.subject ? ` (${t.subject.name})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="tea-tt-modal__actions">
              <button className="tea-btn tea-btn--ghost tea-btn--sm" onClick={() => clearPeriod(modal.key)}>
                <FiX size={12} /> Clear
              </button>
              <button className="tea-btn tea-btn--ghost tea-btn--sm" onClick={() => setModal(null)}>Cancel</button>
              <button className="tea-btn tea-btn--sm" onClick={applyModal} disabled={!modalForm.teacherId}>
                <FiCheck size={12} /> Apply
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="tea-tt-layout">
        {/* ── Left sidebar: class picker ── */}
        <div className="tea-tt-sidebar">
          <div className="tea-tt-sidebar__head">Classes</div>

          {/* Year group toggles */}
          {['SHS 1', 'SHS 2', 'SHS 3'].map(yg => (
            <React.Fragment key={yg}>
              <button
                className={`tea-tt-yg-btn${selYg === yg ? ' tea-tt-yg-btn--active' : ''}`}
                onClick={guard(() => { setSelYg(yg); setSelClassId(null); setPeriods({}); setBaseline('{}') })}
              >
                {yg}
                <FiChevronRight size={12} style={{ transform: selYg === yg ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s' }} />
              </button>
              {selYg === yg && filteredClasses.map(c => (
                <button
                  key={c._id}
                  className={`tea-tt-cls-btn${selClassId === c._id ? ' tea-tt-cls-btn--active' : ''}`}
                  onClick={guard(() => setSelClassId(c._id))}
                  title={c.name}
                >
                  {c.name.replace(/^SHS \d+ [^0-9]+\s*/, '')}
                </button>
              ))}
            </React.Fragment>
          ))}
        </div>

        {/* ── Right: timetable grid ── */}
        <div className="tea-tt-panel">
          {!selClassId ? (
            <div className="tea-card">
              <div className="tea-card__body">
                <p className="tea-empty">Select a class from the left to build its timetable.</p>
              </div>
            </div>
          ) : (
            <>
              <div className="tea-tt-panel__head">
                <div>
                  <span style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--color-text-primary)' }}>
                    {selClass?.name || ''}
                  </span>
                  <span style={{ marginLeft: 8, fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>
                    {selClass?.classTeacher ? `CT: ${selClass.classTeacher.firstName} ${selClass.classTeacher.lastName}` : ''}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <div className="tea-term-switch">
                    {['Term 1', 'Term 2', 'Term 3'].map(t => (
                      <button key={t} className={`tea-term-btn${term === t ? ' tea-term-btn--active' : ''}`} onClick={guard(() => setTerm(t))}>{t}</button>
                    ))}
                  </div>
                  <button className="tea-btn tea-btn--sm" onClick={save} disabled={saving}>
                    <FiSave size={12} />{saving ? 'Saving…' : saved ? 'Saved!' : dirty ? 'Save changes' : 'Save'}
                  </button>
                </div>
              </div>

              {loading ? (
                <div className="tea-card"><div className="tea-card__body"><p className="tea-empty">Loading timetable…</p></div></div>
              ) : (
                <div className="tea-card">
                  <div className="tea-card__body" style={{ padding: '10px 8px' }}>
                    <div className="tea-tt-grid-wrap">
                      <div className="tea-tt-grid">
                        {/* Header row */}
                        <div className="tea-tt-grid-corner" />
                        {DAYS.map(d => <div key={d} className="tea-tt-grid-day">{d}</div>)}

                        {/* Period rows */}
                        {DEFAULT_SLOTS.map(slot => (
                          <React.Fragment key={slot.start}>
                            <div className="tea-tt-time-label">{slot.start}</div>
                            {DAYS.map(day => {
                              const key    = `${day}:${slot.start}`
                              const period = periods[key]
                              return (
                                <div
                                  key={day}
                                  className={`tea-tt-cell${period ? ' tea-tt-cell--filled' : ''}`}
                                  onClick={() => openModal(day, slot)}
                                  title={period ? `${period.subjectName} — ${period.teacherName}` : 'Click to assign'}
                                >
                                  {period ? (
                                    <>
                                      <span className="tea-tt-cell__subj">{period.subjectName || '—'}</span>
                                      <span className="tea-tt-cell__teacher">{period.teacherName}</span>
                                    </>
                                  ) : (
                                    <span className="tea-tt-cell__empty">+</span>
                                  )}
                                </div>
                              )
                            })}
                          </React.Fragment>
                        ))}
                      </div>
                    </div>
                    <p style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginTop: 10, textAlign: 'right' }}>
                      Click any cell to assign a teacher. Teacher's subject auto-fills.
                    </p>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── PartNavButton — mirrors Student.jsx PartNavButton exactly ────────────────
function PartNavButton({ parts, currentIdx, onNext, onPrev }) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef(null)
  // Never index past the list: a saved section can be one this list doesn't
  // have (yet), and an undefined part here crashed the whole page.
  const current = parts[currentIdx] || parts[0]

  useEffect(() => {
    if (!open) return
    const h = e => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])

  useEffect(() => {
    if (!open) return
    const h = e => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('keydown', h)
    return () => document.removeEventListener('keydown', h)
  }, [open])

  return (
    <div className="tea-nav-wrapper" ref={wrapRef}>
      <div className={`tea-nav-menu${open ? ' tea-nav-menu--open' : ''}`} role="menu">
        <div className="tea-nav-menu__header">Go to section</div>
        {parts.map((p, i) => (
          <button key={p.value} className={`tea-nav-option${i === currentIdx ? ' tea-nav-option--active' : ''}`}
            onClick={() => { onNext(i); setOpen(false) }} role="menuitem">
            <span className="tea-nav-option__icon">{p.icon}</span>
            <span className="tea-nav-option__label">{p.label}</span>
            {i === currentIdx && <FiCheck size={13} className="tea-nav-option__check" />}
          </button>
        ))}
      </div>

      <div className="tea-nav-controls">
        <button className="tea-nav-prev" onClick={onPrev} disabled={currentIdx === 0} aria-label="Previous section">
          <FiChevronLeft size={16} />
        </button>
        <button className={`tea-nav-trigger${open ? ' tea-nav-trigger--open' : ''}`}
          onClick={() => setOpen(v => !v)} aria-haspopup="menu" aria-expanded={open}>
          <span className="tea-nav-trigger__icon">{current.icon}</span>
          <span>{current.label}</span>
          <span className={`tea-nav-trigger__chevron${open ? ' tea-nav-trigger__chevron--up' : ''}`}>
            <FiChevronDown size={14} />
          </span>
        </button>
        <button className="tea-nav-next" onClick={() => onNext(currentIdx + 1)} disabled={currentIdx === parts.length - 1} aria-label="Next section">
          <FiChevronRight size={16} />
        </button>
      </div>
    </div>
  )
}

// ─── Main export ─────────────────────────────────────────────────────────────
export default function Teacher() {
  const { setSideMenu, setSearchConfig, setNotchText, applyNotchTabs, setNotchActiveTab } = useOutletContext()
  const { unreadCount } = useSocket() || {}

  // Opens on the section chosen in Settings → Start pages; by default, the
  // section (and sub-tab) the teacher last used.
  const { settings } = useSettings()
  const [partIdx,   setPartIdx]   = useState(() => {
    const start = settings.teacherStartSection
    if (start && start !== 'last') return Math.max(0, ALL_PARTS.findIndex(p => p.value === start))
    try { return Math.max(0, ALL_PARTS.findIndex(p => p.value === localStorage.getItem(PART_KEY))) } catch { return 0 }
  })
  const [activeTab, setActiveTab] = useState(null)
  const [profile,   setProfile]   = useState(null)
  const [classInfo, setClassInfo] = useState(null)

  const isHod  = ['hod', 'hod_assistant'].includes(profile?.role)
  const PARTS  = isHod ? ALL_PARTS : ALL_PARTS.filter(p => !p.hodOnly)

  // partIdx indexes ALL_PARTS. Until the profile loads (and always for
  // non-HOD teachers) PARTS has no HOD sections, so a saved Timetable/
  // Department index shows the first section; an HOD gets theirs back once
  // the profile arrives.
  const currentPart = PARTS[partIdx] || PARTS[0]
  const shownIdx    = PARTS.indexOf(currentPart)
  const tabs        = SUB_TABS[currentPart.value] || null

  // Read teacher profile from localStorage (stored on login)
  useEffect(() => {
    const load = () => {
      try {
        const p = JSON.parse(localStorage.getItem('signedInProfile') || '{}')
        setProfile(p.role && p.role !== 'student' && p.role !== 'admin' ? p : null)
      } catch { /* ignore */ }
    }
    load()
    window.addEventListener('profileChanged', load)
    return () => window.removeEventListener('profileChanged', load)
  }, [])

  // Load class roster once profile ready
  useEffect(() => {
    const classId   = profile?.classTeacherOf?._id
    const teacherId = profile?.teacherId
    if (!classId || !teacherId) return
    fetch(`${API}/api/classes/${classId}`)
      .then(r => r.json()).then(setClassInfo).catch(() => {})
  }, [profile?.classTeacherOf?._id, profile?.teacherId])

  // Restore the sub-tab when the part changes
  useEffect(() => {
    setActiveTab(savedTab(currentPart.value, tabs))
    try { localStorage.setItem(PART_KEY, currentPart.value) } catch { /* private mode */ }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPart.value])

  // Sync notch tabs + sidebar
  useEffect(() => {
    setNotchText(currentPart.label)
    setSideMenu([
      { title: 'Home',     to: '/',          icon: Icons.home },
      { title: 'Gallery',  to: '/gallery',   icon: Icons.gallery },
      { title: 'Library',  to: '/library',   icon: Icons.library },
      { title: 'About',    to: '/about',     icon: Icons.about },
      { title: 'Map',      to: '/map',       icon: Icons.map },
      { title: 'PTA Shop', to: '/pta-shop',  icon: Icons.shopping },
      { title: 'Page',     to: '/page',      icon: Icons.page },
      {
        type: 'group', title: 'Advanced', icon: Icons.bell,
        children: [
          { title: 'Announcements', to: '/announcement',  icon: Icons.bell },
          { title: 'Chat',          to: '/chat',           icon: Icons.chat, badge: unreadCount },
          { title: 'Library',       to: '/library',        icon: Icons.library },
          { title: 'Syllabus',      to: '/syllabus',       icon: Icons.syllabus },
        ],
      },
      { title: 'Settings', to: '/settings',  icon: Icons.settings },
    ])
    setSearchConfig({ visible: false })

    const t = setTimeout(() => {
      if (tabs) {
        applyNotchTabs(tabs.map(label => ({ label, value: label, icon: TAB_ICON[label] ?? null })))
        setNotchActiveTab(savedTab(currentPart.value, tabs))
      } else {
        applyNotchTabs([])
      }
    }, 0)
    return () => clearTimeout(t)
  }, [partIdx, setSideMenu, setSearchConfig, setNotchText, applyNotchTabs, setNotchActiveTab, tabs, currentPart.label, currentPart.value, unreadCount])

  // Listen for notch tab changes
  useEffect(() => {
    const h = e => {
      if (!e.detail?.value) return
      setActiveTab(e.detail.value)
      try { localStorage.setItem(`${TAB_KEY}:${currentPart.value}`, e.detail.value) } catch { /* private mode */ }
    }
    window.addEventListener('notchTabChange', h)
    return () => window.removeEventListener('notchTabChange', h)
  }, [currentPart.value])

  const goToPart = useCallback((idx, parts) => {
    setPartIdx(Math.max(0, Math.min(parts.length - 1, idx)))
  }, [])

  const renderAssessment = () => {
    if (activeTab === 'Register')          return <PartRegister   profile={profile} classInfo={classInfo} />
    if (activeTab === 'Class Assessment')  return <PartAssessment />
    return <PartRoster profile={profile} classInfo={classInfo} />
  }

  return (
    <div className="tea-main">
      <div className="tea-page">
        {currentPart.value === 'assessment'   && renderAssessment()}
        {currentPart.value === 'schedule'     && <PartSchedule           profile={profile} />}
        {currentPart.value === 'lesson-notes' && <PartLessonNotes        profile={profile} />}
        {currentPart.value === 'syllabus'     && <div className="tea-part-content"><PartSyllabus /></div>}
        {currentPart.value === 'media'        && <div className="tea-part-content"><PartMedia profile={profile} /></div>}
        {currentPart.value === 'profile'      && <PartProfile            tab={activeTab} profile={profile} />}
        {currentPart.value === 'timetable'    && <PartTimetableBuilder   profile={profile} />}
        {currentPart.value === 'department'   && <div className="tea-part-content"><PartDepartment profile={profile} /></div>}
      </div>

      <PartNavButton
        parts={PARTS}
        currentIdx={shownIdx}
        onNext={idx => goToPart(idx, PARTS)}
        onPrev={() => goToPart(shownIdx - 1, PARTS)}
      />
    </div>
  )
}
