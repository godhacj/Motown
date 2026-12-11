import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  FiAlertTriangle, FiCheck, FiChevronDown, FiClock, FiCopy, FiCornerUpLeft, FiCornerUpRight,
  FiEye, FiEyeOff, FiLock, FiMove, FiPlus, FiPrinter, FiSave, FiSend, FiSliders, FiTrash2, FiX, FiZap,
} from 'react-icons/fi'
import API from '../../config/api'
import { Modal, Notice } from '../../components/admin/AdminKit'
import { useNotice } from '../../components/admin/adminUtils'
import '../../styles/Teacher/Timetable.css'
import { currentTermGuess, OPEN_KEY } from './ttShared'

// ─── HOD Timetable Builder ───────────────────────────────────────────────────
// One class's week for one term. The HOD fills lesson periods with a subject
// and teacher (or an activity such as Assembly), can change the day's period
// times, copy from another class or term, auto-fill from weekly quotas, and
// saves a draft or publishes it to teachers' schedules. A teacher booked in
// another class at the same time shows as a clash; the server refuses to
// publish a timetable with clashes (backend/utils/timetable.js).

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
const DAY_NAMES = { Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday' }
const TERMS = ['Term 1', 'Term 2', 'Term 3']
const YEAR_GROUPS = ['SHS 1', 'SHS 2', 'SHS 3']
const ACTIVITIES = ['Assembly', 'Worship', 'Games', 'Library', 'Private Study', 'Clubs', 'Counselling']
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

const keyOf = (day, start) => `${day}|${start}`
const splitKey = (k) => { const [day, start] = k.split('|'); return { day, start } }
const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m }
const fromMin = (n) => `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`
const overlaps = (a1, a2, b1, b2) => toMin(a1) < toMin(b2) && toMin(b1) < toMin(a2)
const idOf = (v) => (v && typeof v === 'object' ? String(v._id || '') : v ? String(v) : '')
const fullName = (t) => (t ? `${t.firstName || ''} ${t.lastName || ''}`.trim() : '')
const shortName = (t) => (t ? `${(t.firstName || '').charAt(0)}. ${t.lastName || ''}`.trim() : '')
const shortClass = (name = '') => name.replace(/^SHS \d+\s+/, '')

// A stable hue per subject, so a subject has one colour across every class.
function hueOf(id) {
  let h = 0
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return (h % 12) * 30
}

async function api(path, init) {
  const r = await fetch(`${API}${path}`, init)
  const d = await r.json().catch(() => ({}))
  if (!r.ok) { const e = new Error(d.error || `Request failed (${r.status})`); e.status = r.status; e.body = d; throw e }
  return d
}

function useIsNarrow(query = '(max-width: 720px)') {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(query).matches)
  useEffect(() => {
    const mq = window.matchMedia?.(query)
    if (!mq) return
    const on = () => setNarrow(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return narrow
}

// Undo / redo over { slots, cells }.
function useHistory(initial) {
  const [h, setH] = useState({ past: [], present: initial, future: [] })
  const set = useCallback((next) => setH((s) => {
    const value = typeof next === 'function' ? next(s.present) : next
    if (value === s.present) return s
    return { past: [...s.past.slice(-79), s.present], present: value, future: [] }
  }), [])
  const reset = useCallback((value) => setH({ past: [], present: value, future: [] }), [])
  const undo = useCallback(() => setH((s) => (s.past.length ? { past: s.past.slice(0, -1), present: s.past[s.past.length - 1], future: [s.present, ...s.future] } : s)), [])
  const redo = useCallback(() => setH((s) => (s.future.length ? { past: [...s.past, s.present], present: s.future[0], future: s.future.slice(1) } : s)), [])
  return { value: h.present, set, reset, undo, redo, canUndo: h.past.length > 0, canRedo: h.future.length > 0 }
}

const EMPTY = { slots: DEFAULT_SLOTS, cells: {} }

function docFromServer(tt) {
  const cells = {}
  for (const p of tt.periods || []) {
    cells[keyOf(p.day, p.startTime)] = {
      subject: idOf(p.subject),
      teacher: idOf(p.teacher),
      label: p.label || '',
    }
  }
  return { slots: tt.slots?.length ? tt.slots : DEFAULT_SLOTS, cells }
}

const serialise = (doc) => JSON.stringify({
  slots: doc.slots,
  cells: Object.keys(doc.cells).sort().map((k) => [k, doc.cells[k].subject || '', doc.cells[k].teacher || '', doc.cells[k].label || '']),
})

const readHandoff = () => { try { return JSON.parse(sessionStorage.getItem(OPEN_KEY) || 'null') } catch { return null } }

export default function PartTimetableBuilder({ profile }) {
  const teacherId = profile?.teacherId
  const isHod = ['hod', 'hod_assistant'].includes(profile?.role)
  const narrow = useIsNarrow()
  const [notice, notify, clearNotice] = useNotice()

  // Reference data
  const [classes, setClasses] = useState([])
  const [subjects, setSubjects] = useState([])
  const [teachers, setTeachers] = useState([])        // everyone (department first)
  const [statusByClass, setStatusByClass] = useState({})
  const [busy, setBusy] = useState({})                 // teacherId → [{ day, start, end, className }]
  const [refNames, setRefNames] = useState({ subjects: {}, teachers: {} })  // names seen in loaded timetables

  // What is open
  const [handoff] = useState(readHandoff)
  useEffect(() => { try { sessionStorage.removeItem(OPEN_KEY) } catch { /* private mode */ } }, [])
  const [yg, setYg] = useState(() => {
    if (YEAR_GROUPS.includes(handoff?.yearGroup)) return handoff.yearGroup
    return profile?.yearGroup && YEAR_GROUPS.includes(profile.yearGroup) ? profile.yearGroup : 'SHS 1'
  })
  const [classId, setClassId] = useState(handoff?.classId || null)
  const [term, setTerm] = useState(() => (TERMS.includes(handoff?.term) ? handoff.term : currentTermGuess()))
  const [day, setDay] = useState(() => (DAYS.includes(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date().getDay()]) ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date().getDay()] : 'Mon'))

  // The timetable being edited
  const doc = useHistory(EMPTY)
  const [baseline, setBaseline] = useState(serialise(EMPTY))
  const [meta, setMeta] = useState(null)               // { exists, published, updatedAt, updatedByName, publishedAt }
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(null)           // 'draft' | 'publish' | 'unpublish' | null

  // Interaction
  const [selected, setSelected] = useState(null)
  const [editing, setEditing] = useState(null)         // cell key
  const [moveFrom, setMoveFrom] = useState(null)
  const [dragFrom, setDragFrom] = useState(null)
  const [dropOn, setDropOn] = useState(null)
  const [clipboard, setClipboard] = useState(null)
  const [dialog, setDialog] = useState(null)           // 'periods' | 'autofill' | 'copy' | { clashes, publish }
  const [menuOpen, setMenuOpen] = useState(false)
  const gridRef = useRef(null)

  const { slots, cells } = doc.value
  const lessonSlots = useMemo(() => slots.filter((s) => s.kind !== 'break'), [slots])
  const dirty = !!classId && serialise(doc.value) !== baseline

  // ── Load reference data ──────────────────────────────────────────────────
  useEffect(() => {
    if (!teacherId || !isHod) return
    let off = false
    Promise.all([
      api(`/api/portal/hod/${teacherId}/classes`),
      api(`/api/portal/hod/${teacherId}/subjects`),
      api(`/api/portal/hod/${teacherId}/teachers?scope=all`),
    ]).then(([cls, subs, tch]) => {
      if (off) return
      setClasses(Array.isArray(cls) ? cls : [])
      setSubjects(Array.isArray(subs) ? subs : [])
      const dept = profile?.department
      const list = Array.isArray(tch) ? tch : []
      setTeachers([...list.filter((t) => t.department === dept), ...list.filter((t) => t.department !== dept)])
    }).catch((e) => notify('error', e.message))
    return () => { off = true }
  }, [teacherId, isHod, profile?.department, notify])

  const loadStatus = useCallback(() => {
    if (!teacherId || !isHod) return
    api(`/api/portal/hod/${teacherId}/timetables?term=${encodeURIComponent(term)}`)
      .then((rows) => setStatusByClass(Object.fromEntries((rows || []).map((r) => [String(r.classId), r]))))
      .catch(() => {})
  }, [teacherId, isHod, term])
  useEffect(loadStatus, [loadStatus])

  // ── Load the open class ──────────────────────────────────────────────────
  const rememberNames = useCallback((tt) => {
    setRefNames((prev) => {
      const s = { ...prev.subjects }, t = { ...prev.teachers }
      for (const p of tt.periods || []) {
        if (p.subject?._id) s[p.subject._id] = p.subject
        if (p.teacher?._id) t[p.teacher._id] = p.teacher
      }
      return { subjects: s, teachers: t }
    })
  }, [])

  useEffect(() => {
    if (!classId || !teacherId || !isHod) return
    let off = false
    setLoading(true)
    setSelected(null); setEditing(null); setMoveFrom(null)
    Promise.all([
      api(`/api/portal/hod/${teacherId}/timetable/${classId}?term=${encodeURIComponent(term)}`),
      api(`/api/portal/hod/${teacherId}/busy?term=${encodeURIComponent(term)}&exclude=${classId}`),
    ]).then(([tt, b]) => {
      if (off) return
      rememberNames(tt)
      const d = docFromServer(tt)
      doc.reset(d)
      setBaseline(serialise(d))
      setMeta({ exists: tt.exists, published: tt.published, updatedAt: tt.updatedAt, updatedByName: tt.updatedByName, publishedAt: tt.publishedAt })
      setBusy(b || {})
    }).catch((e) => { if (!off) notify('error', e.message) })
      .finally(() => { if (!off) setLoading(false) })
    return () => { off = true }
  }, [classId, term, teacherId, isHod, notify, rememberNames]) // eslint-disable-line react-hooks/exhaustive-deps

  // Leaving the page with unsaved work asks first.
  useEffect(() => {
    if (!dirty) return
    const h = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  const guard = (fn) => (...args) => {
    if (!dirty || window.confirm('You have unsaved changes to this timetable. Discard them?')) fn(...args)
  }

  // ── Lookups ──────────────────────────────────────────────────────────────
  const subjectById = useMemo(() => {
    const m = { ...refNames.subjects }
    for (const s of subjects) m[s._id] = s
    return m
  }, [subjects, refNames.subjects])
  const teacherById = useMemo(() => {
    const m = { ...refNames.teachers }
    for (const t of teachers) m[t._id] = t
    return m
  }, [teachers, refNames.teachers])
  const slotByStart = useMemo(() => Object.fromEntries(slots.map((s) => [s.start, s])), [slots])

  const busyAt = useCallback((tid, d, start) => {
    const slot = slotByStart[start]
    if (!tid || !slot) return null
    return (busy[tid] || []).find((b) => b.day === d && overlaps(slot.start, slot.end, b.start, b.end)) || null
  }, [busy, slotByStart])

  const clashes = useMemo(() => {
    const out = []
    for (const [k, c] of Object.entries(cells)) {
      const { day: d, start } = splitKey(k)
      const hit = busyAt(c.teacher, d, start)
      if (hit) out.push({ key: k, day: d, start, teacher: c.teacher, className: hit.className })
    }
    return out.sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || toMin(a.start) - toMin(b.start))
  }, [cells, busyAt])
  const clashKeys = useMemo(() => new Set(clashes.map((c) => c.key)), [clashes])

  // ── Editing operations (each is one undo step) ───────────────────────────
  const setCell = useCallback((k, value) => doc.set((d) => {
    const next = { ...d.cells }
    if (value && (value.subject || value.teacher || value.label)) next[k] = value
    else delete next[k]
    return { ...d, cells: next }
  }), [doc])

  const setCells = useCallback((updates) => doc.set((d) => {
    const next = { ...d.cells }
    for (const [k, v] of Object.entries(updates)) {
      if (v && (v.subject || v.teacher || v.label)) next[k] = v
      else delete next[k]
    }
    return { ...d, cells: next }
  }), [doc])

  const swap = useCallback((a, b) => {
    if (!a || !b || a === b) return
    doc.set((d) => {
      const next = { ...d.cells }
      const ca = next[a], cb = next[b]
      if (cb) next[a] = cb; else delete next[a]
      if (ca) next[b] = ca; else delete next[b]
      return { ...d, cells: next }
    })
    setSelected(b)
  }, [doc])

  const clearDay = (d) => doc.set((cur) => {
    const next = Object.fromEntries(Object.entries(cur.cells).filter(([k]) => splitKey(k).day !== d))
    return { ...cur, cells: next }
  })

  // ── Saving ───────────────────────────────────────────────────────────────
  const save = async ({ publish = false, unpublish = false, allowClashes = false } = {}) => {
    if (!classId) return
    setSaving(publish ? 'publish' : unpublish ? 'unpublish' : 'draft')
    try {
      const periods = Object.entries(cells).map(([k, c]) => {
        const { day: d, start } = splitKey(k)
        return { day: d, startTime: start, subject: c.subject || undefined, teacher: c.teacher || undefined, label: c.label || undefined }
      })
      const tt = await api(`/api/portal/hod/${teacherId}/timetable/${classId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ term, slots, periods, publish, unpublish, allowClashes }),
      })
      rememberNames(tt)
      const d = docFromServer(tt)
      // Keep undo history; only the saved point moves.
      doc.set(d)
      setBaseline(serialise(d))
      setMeta({ exists: true, published: tt.published, updatedAt: tt.updatedAt, updatedByName: tt.updatedByName, publishedAt: tt.publishedAt })
      setDialog(null)
      loadStatus()
      notify('success', publish ? `Published — ${term} lessons now show on teachers' schedules`
        : unpublish ? 'Unpublished — teachers no longer see this timetable'
          : tt.published ? 'Saved — the published timetable is updated' : 'Draft saved')
    } catch (e) {
      if (e.status === 409 && e.body?.clashes) setDialog({ clashes: e.body.clashes, publish })
      else notify('error', e.message)
    } finally { setSaving(null) }
  }

  // ── Keyboard: arrows move, Enter edits, Delete clears, Ctrl+C/V/Z/Y/S ────
  const lessonKeys = useMemo(() => lessonSlots.map((s) => s.start), [lessonSlots])
  const onGridKey = (e) => {
    if (dialog || editing) return
    const mod = e.ctrlKey || e.metaKey
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? doc.redo() : doc.undo(); return }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); doc.redo(); return }
    if (e.key === 'Escape') { setMoveFrom(null); return }
    if (!selected) return
    const { day: d, start } = splitKey(selected)
    if (mod && e.key.toLowerCase() === 'c') { if (cells[selected]) { setClipboard(cells[selected]); notify('info', 'Copied — select a period and press Ctrl+V') } return }
    if (mod && e.key.toLowerCase() === 'v') { if (clipboard) setCell(selected, { ...clipboard }); return }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (moveFrom) { swap(moveFrom, selected); setMoveFrom(null) } else setEditing(selected); return }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); setCell(selected, null); return }
    const di = DAYS.indexOf(d), si = lessonKeys.indexOf(start)
    const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    const mv = moves[e.key]
    if (!mv) return
    e.preventDefault()
    const nd = DAYS[Math.min(DAYS.length - 1, Math.max(0, di + mv[0]))]
    const ns = lessonKeys[Math.min(lessonKeys.length - 1, Math.max(0, si + mv[1]))]
    setSelected(keyOf(nd, ns))
    if (narrow) setDay(nd)
  }

  useEffect(() => {
    if (!selected || !gridRef.current) return
    gridRef.current.querySelector(`[data-cell="${CSS.escape(selected)}"]`)?.focus({ preventScroll: false })
  }, [selected])

  // Ctrl+S anywhere in the builder saves.
  useEffect(() => {
    if (!classId) return
    const h = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (dirty && !saving) save() }
    }
    document.addEventListener('keydown', h)
    return () => document.removeEventListener('keydown', h)
  })

  const pressCell = (k) => {
    if (moveFrom) { swap(moveFrom, k); setMoveFrom(null); return }
    setSelected(k)
    setEditing(k)
  }

  // ── Derived summaries ────────────────────────────────────────────────────
  const totalCells = lessonSlots.length * DAYS.length
  const filled = Object.keys(cells).filter((k) => slotByStart[splitKey(k).start]?.kind !== 'break').length
  const subjectCounts = useMemo(() => {
    const m = new Map()
    for (const c of Object.values(cells)) {
      const id = c.subject || (c.label ? `label:${c.label}` : null)
      if (!id) continue
      m.set(id, (m.get(id) || 0) + 1)
    }
    return [...m].sort((a, b) => b[1] - a[1])
  }, [cells])
  const teacherCounts = useMemo(() => {
    const m = new Map()
    for (const c of Object.values(cells)) if (c.teacher) m.set(c.teacher, (m.get(c.teacher) || 0) + 1)
    return [...m].sort((a, b) => b[1] - a[1])
  }, [cells])

  const subjectLabel = (id) => (id?.startsWith('label:') ? id.slice(6) : subjectById[id]?.name || 'Subject')

  // ── Gate ─────────────────────────────────────────────────────────────────
  if (!isHod) return (
    <div className="tea-part-content">
      <div className="tea-hod-gate">
        <span className="tea-hod-gate__icon"><FiLock /></span>
        <h3 className="tea-hod-gate__title">HOD Access Only</h3>
        <p className="tea-hod-gate__sub">The Timetable Builder is available to HODs and HOD Assistants only.</p>
      </div>
    </div>
  )

  const ygClasses = classes.filter((c) => c.yearGroup === yg).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  const selClass = classes.find((c) => c._id === classId)
  const status = !meta ? null : dirty ? 'unsaved' : !meta.exists ? 'new' : meta.published ? 'published' : 'draft'
  const STATUS_TEXT = { unsaved: 'Unsaved changes', new: 'Not started', published: 'Published', draft: 'Draft' }

  // ── One cell ─────────────────────────────────────────────────────────────
  const renderCell = (d, slot) => {
    const k = keyOf(d, slot.start)
    const c = cells[k]
    const subj = c?.subject ? subjectById[c.subject] : null
    const teacher = c?.teacher ? teacherById[c.teacher] : null
    const title = c?.label || subj?.name || (teacher ? teacher.subject?.name || 'Lesson' : '')
    const clash = clashKeys.has(k)
    const cls = [
      'tt-cell',
      c ? 'tt-cell--filled' : 'tt-cell--empty',
      c && !c.subject && c.label ? 'tt-cell--activity' : '',
      selected === k ? 'is-selected' : '',
      clash ? 'is-clash' : '',
      moveFrom === k ? 'is-moving' : '',
      moveFrom && moveFrom !== k ? 'is-target' : '',
      dropOn === k ? 'is-drop' : '',
    ].filter(Boolean).join(' ')
    const busyHere = clash ? clashes.find((x) => x.key === k) : null
    return (
      <button
        key={k}
        type="button"
        data-cell={k}
        className={cls}
        style={c?.subject ? { '--tt-hue': hueOf(c.subject) } : undefined}
        tabIndex={selected === k || (!selected && d === DAYS[0] && slot.start === lessonKeys[0]) ? 0 : -1}
        onClick={() => pressCell(k)}
        onFocus={() => setSelected(k)}
        draggable={!!c && !narrow}
        onDragStart={(e) => { setDragFrom(k); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', k) }}
        onDragEnd={() => { setDragFrom(null); setDropOn(null) }}
        onDragOver={(e) => { if (dragFrom) { e.preventDefault(); if (dropOn !== k) setDropOn(k) } }}
        onDragLeave={() => { if (dropOn === k) setDropOn(null) }}
        onDrop={(e) => { e.preventDefault(); swap(dragFrom, k); setDragFrom(null); setDropOn(null) }}
        aria-label={`${DAY_NAMES[d]} ${slot.start} to ${slot.end}: ${c ? `${title}${teacher ? `, ${fullName(teacher)}` : ''}${clash ? ', clashes with another class' : ''}` : 'empty'}`}
      >
        {c ? (
          <>
            <span className="tt-cell__title">{title}</span>
            {teacher && <span className="tt-cell__teacher">{shortName(teacher)}</span>}
            {clash && (
              <span className="tt-cell__clash" title={`${fullName(teacher)} also teaches ${busyHere?.className} at this time`}>
                <FiAlertTriangle aria-hidden="true" /> {shortClass(busyHere?.className)}
              </span>
            )}
          </>
        ) : (
          <span className="tt-cell__add" aria-hidden="true"><FiPlus /></span>
        )}
      </button>
    )
  }

  return (
    <div className="tea-part-content tt">
      <Notice notice={notice} onClose={clearNotice} />

      <div className="tt-layout">
        {/* ── Classes ── */}
        <aside className="tt-classes" aria-label="Classes">
          <div className="tt-terms" role="group" aria-label="Term">
            {TERMS.map((t) => (
              <button key={t} type="button" className={`tt-seg${term === t ? ' is-on' : ''}`} onClick={guard(() => setTerm(t))}>{t}</button>
            ))}
          </div>
          <div className="tt-ygs" role="group" aria-label="Year group">
            {YEAR_GROUPS.map((g) => (
              <button key={g} type="button" className={`tt-seg${yg === g ? ' is-on' : ''}`} onClick={() => setYg(g)}>{g}</button>
            ))}
          </div>
          {narrow ? (
            <select className="tea-select tt-class-select" value={classId || ''} onChange={(e) => guard(() => setClassId(e.target.value || null))()} aria-label="Class">
              <option value="">Choose a class…</option>
              {ygClasses.map((c) => {
                const s = statusByClass[c._id]
                return <option key={c._id} value={c._id}>{shortClass(c.name)}{s ? ` · ${s.published ? 'published' : 'draft'} ${Math.round((s.filled / (s.total || 1)) * 100)}%` : ''}</option>
              })}
            </select>
          ) : (
            <ul className="tt-class-list">
              {ygClasses.length === 0 && <li className="tt-muted">{classes.length ? 'No classes in this year group' : 'Loading classes…'}</li>}
              {ygClasses.map((c) => {
                const s = statusByClass[c._id]
                const pct = s ? Math.round((s.filled / (s.total || 1)) * 100) : 0
                const state = !s ? 'none' : s.published ? 'published' : 'draft'
                return (
                  <li key={c._id}>
                    <button type="button" className={`tt-class${classId === c._id ? ' is-on' : ''}`} onClick={guard(() => setClassId(c._id))}>
                      <span className={`tt-dot tt-dot--${state}`} title={state === 'none' ? 'Not started' : state === 'published' ? 'Published' : 'Draft'} />
                      <span className="tt-class__name">{shortClass(c.name)}</span>
                      <span className="tt-class__pct">{s ? `${pct}%` : '—'}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          {!narrow && (
            <p className="tt-legend">
              <span><span className="tt-dot tt-dot--published" /> Published</span>
              <span><span className="tt-dot tt-dot--draft" /> Draft</span>
              <span><span className="tt-dot tt-dot--none" /> Not started</span>
            </p>
          )}
        </aside>

        {/* ── Builder ── */}
        <section className="tt-main">
          {!classId ? (
            <div className="tt-empty">
              <FiClock aria-hidden="true" />
              <h3>Choose a class</h3>
              <p>Pick a year group and class to build its {term} timetable. Teachers see it on their schedule once you publish it.</p>
            </div>
          ) : (
            <>
              <header className="tt-head">
                <div className="tt-head__title">
                  <h2>{selClass?.name}</h2>
                  <p>
                    {term}
                    {selClass?.classTeacher && <> · Class teacher {fullName(selClass.classTeacher)}</>}
                    {status && <span className={`tt-status tt-status--${status}`}>{STATUS_TEXT[status]}</span>}
                  </p>
                </div>
                <div className="tt-head__actions">
                  <button type="button" className="tt-icon-btn" onClick={doc.undo} disabled={!doc.canUndo} aria-label="Undo" title="Undo (Ctrl+Z)"><FiCornerUpLeft /></button>
                  <button type="button" className="tt-icon-btn" onClick={doc.redo} disabled={!doc.canRedo} aria-label="Redo" title="Redo (Ctrl+Y)"><FiCornerUpRight /></button>
                  <div className="tt-menu-wrap">
                    <button type="button" className="tea-btn tea-btn--ghost tea-btn--sm" onClick={() => setMenuOpen((v) => !v)} aria-expanded={menuOpen} aria-haspopup="menu">
                      Tools <FiChevronDown />
                    </button>
                    {menuOpen && (
                      <>
                        <div className="tt-menu-scrim" onClick={() => setMenuOpen(false)} />
                        <div className="tt-menu" role="menu" onClick={() => setMenuOpen(false)}>
                          <button type="button" role="menuitem" onClick={() => setDialog('autofill')}><FiZap /> Auto-fill from weekly periods…</button>
                          <button type="button" role="menuitem" onClick={() => setDialog('copy')}><FiCopy /> Copy from another class or term…</button>
                          <button type="button" role="menuitem" onClick={() => setDialog('periods')}><FiSliders /> Edit period times…</button>
                          <button type="button" role="menuitem" onClick={() => window.print()}><FiPrinter /> Print</button>
                          {meta?.exists && meta.published && (
                            <button type="button" role="menuitem" onClick={() => save({ unpublish: true, allowClashes: true })}><FiEyeOff /> Unpublish</button>
                          )}
                          <button type="button" role="menuitem" className="is-danger" disabled={!filled}
                            onClick={() => { if (window.confirm('Clear every period in this timetable? You can undo this.')) doc.set((d) => ({ ...d, cells: {} })) }}>
                            <FiTrash2 /> Clear all periods
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                  <button type="button" className="tea-btn tea-btn--ghost tea-btn--sm" onClick={() => save()} disabled={!!saving || !dirty} title="Save (Ctrl+S)">
                    <FiSave /> {saving === 'draft' ? 'Saving…' : meta?.published ? 'Save' : 'Save draft'}
                  </button>
                  <button type="button" className="tea-btn tea-btn--sm" onClick={() => save({ publish: true })}
                    disabled={!!saving || (!dirty && meta?.published) || clashes.length > 0}
                    title={clashes.length ? 'Fix the clashes before publishing' : 'Teachers see published timetables on their schedule'}>
                    <FiSend /> {saving === 'publish' ? 'Publishing…' : meta?.published && dirty ? 'Publish changes' : 'Publish'}
                  </button>
                </div>
              </header>

              <div className="tt-progress" aria-label={`${filled} of ${totalCells} periods filled`}>
                <div className="tt-progress__bar"><span style={{ width: `${totalCells ? (filled / totalCells) * 100 : 0}%` }} /></div>
                <span>{filled} / {totalCells} periods filled</span>
                {clashes.length > 0 && (
                  <button type="button" className="tt-clash-pill" onClick={() => setSelected(clashes[0].key)}>
                    <FiAlertTriangle /> {clashes.length} {clashes.length === 1 ? 'clash' : 'clashes'}
                  </button>
                )}
              </div>

              {moveFrom && (
                <div className="tt-banner" role="status">
                  <FiMove /> Tap where {cells[moveFrom]?.label || subjectById[cells[moveFrom]?.subject]?.name || 'this period'} should go — it swaps with what's there.
                  <button type="button" onClick={() => setMoveFrom(null)}>Cancel</button>
                </div>
              )}

              {loading ? (
                <div className="tt-skeleton" aria-label="Loading timetable" />
              ) : (
                <div className="tt-print">
                  <h2 className="tt-print__title">{selClass?.name} — {term}</h2>
                  {narrow ? (
                    <>
                      <div className="tt-days" role="tablist" aria-label="Day">
                        {DAYS.map((d) => {
                          const n = lessonSlots.filter((s) => cells[keyOf(d, s.start)]).length
                          return (
                            <button key={d} type="button" role="tab" aria-selected={day === d} className={`tt-day-tab${day === d ? ' is-on' : ''}`} onClick={() => setDay(d)}>
                              <span>{d}</span><small>{n}/{lessonSlots.length}</small>
                            </button>
                          )
                        })}
                      </div>
                      <div className="tt-daylist" ref={gridRef} onKeyDown={onGridKey}>
                        {slots.map((s) => (s.kind === 'break' ? (
                          <div key={s.start} className="tt-break-row"><span>{s.label || 'Break'}</span><span>{s.start}–{s.end}</span></div>
                        ) : (
                          <div key={s.start} className="tt-dayrow">
                            <span className="tt-time"><b>{s.start}</b><small>{s.end}</small></span>
                            {renderCell(day, s)}
                          </div>
                        )))}
                        <button type="button" className="tt-link-btn" onClick={() => clearDay(day)} disabled={!lessonSlots.some((s) => cells[keyOf(day, s.start)])}>
                          Clear {DAY_NAMES[day]}
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="tt-grid-wrap">
                      <div className="tt-grid" ref={gridRef} onKeyDown={onGridKey} role="grid" aria-label={`${selClass?.name} ${term} timetable`}>
                        <div className="tt-corner" />
                        {DAYS.map((d) => (
                          <div key={d} className="tt-dayhead">
                            <span>{DAY_NAMES[d]}</span>
                            <button type="button" className="tt-dayhead__clear" onClick={() => clearDay(d)} aria-label={`Clear ${DAY_NAMES[d]}`} title={`Clear ${DAY_NAMES[d]}`}><FiX /></button>
                          </div>
                        ))}
                        {slots.map((s) => (s.kind === 'break' ? (
                          <React.Fragment key={s.start}>
                            <div className="tt-time tt-time--break"><b>{s.start}</b></div>
                            <div className="tt-break">{s.label || 'Break'} · {s.start}–{s.end}</div>
                          </React.Fragment>
                        ) : (
                          <React.Fragment key={s.start}>
                            <div className="tt-time"><b>{s.start}</b><small>{s.end}</small></div>
                            {DAYS.map((d) => renderCell(d, s))}
                          </React.Fragment>
                        )))}
                      </div>
                    </div>
                  )}
                  <p className="tt-hint">
                    {narrow
                      ? 'Tap a period to fill it. Use Move in a period to swap it with another.'
                      : 'Click a period to fill it · drag to swap · arrows to move · Enter to edit · Delete to clear · Ctrl+C / Ctrl+V to copy'}
                  </p>
                </div>
              )}
            </>
          )}
        </section>

        {/* ── Summary ── */}
        {classId && !loading && (
          <aside className="tt-side" aria-label="Summary">
            {clashes.length > 0 && (
              <div className="tt-panel tt-panel--warn">
                <h4><FiAlertTriangle /> Clashes</h4>
                <ul className="tt-clashes">
                  {clashes.map((c) => (
                    <li key={c.key}>
                      <button type="button" onClick={() => { if (narrow) setDay(c.day); setSelected(c.key) }}>
                        <b>{c.day} {c.start}</b> {fullName(teacherById[c.teacher])} is teaching {shortClass(c.className)}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="tt-panel">
              <h4>Periods a week</h4>
              {subjectCounts.length === 0 ? <p className="tt-muted">Nothing yet. Fill periods or use Tools → Auto-fill.</p> : (
                <ul className="tt-bars">
                  {subjectCounts.map(([id, n]) => (
                    <li key={id} style={id.startsWith('label:') ? undefined : { '--tt-hue': hueOf(id) }} className={id.startsWith('label:') ? 'is-activity' : ''}>
                      <span className="tt-bars__name">{subjectLabel(id)}</span>
                      <span className="tt-bars__track"><span style={{ width: `${(n / subjectCounts[0][1]) * 100}%` }} /></span>
                      <span className="tt-bars__n">{n}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {teacherCounts.length > 0 && (
              <div className="tt-panel">
                <h4>Teachers</h4>
                <ul className="tt-teachers">
                  {teacherCounts.map(([id, n]) => {
                    const t = teacherById[id]
                    const elsewhere = (busy[id] || []).length
                    return (
                      <li key={id}>
                        <span>{fullName(t) || 'Teacher'}</span>
                        <span className="tt-muted" title="Periods in this class · whole week across all classes">{n} here · {n + elsewhere} total</span>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}

            {meta?.exists && (
              <p className="tt-saved-by">
                {meta.published ? <FiEye /> : <FiEyeOff />}
                {meta.published ? 'Published' : 'Draft'}
                {meta.updatedAt && <> · saved {new Date(meta.updatedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</>}
                {meta.updatedByName && <> by {meta.updatedByName}</>}
              </p>
            )}
          </aside>
        )}
      </div>

      {editing && (
        <PeriodEditor
          cellKey={editing}
          slot={slotByStart[splitKey(editing).start]}
          value={cells[editing]}
          subjects={subjects}
          teachers={teachers}
          department={profile?.department}
          busyAt={busyAt}
          busy={busy}
          cells={cells}
          onClose={() => setEditing(null)}
          onApply={(v, repeat) => {
            const { start } = splitKey(editing)
            if (repeat) setCells(Object.fromEntries(DAYS.map((d) => [keyOf(d, start), v])))
            else setCell(editing, v)
            setEditing(null)
          }}
          onClear={() => { setCell(editing, null); setEditing(null) }}
          onMove={() => { setMoveFrom(editing); setEditing(null) }}
        />
      )}

      {dialog === 'periods' && (
        <PeriodsDialog
          slots={slots}
          onClose={() => setDialog(null)}
          onApply={(nextSlots) => {
            // Lessons keep their place by order: the 3rd lesson stays the 3rd
            // lesson even if its times change. Lessons past the new end go.
            const oldLessons = slots.filter((s) => s.kind !== 'break').map((s) => s.start)
            const newLessons = nextSlots.filter((s) => s.kind !== 'break').map((s) => s.start)
            const next = {}
            let dropped = 0
            for (const [k, v] of Object.entries(cells)) {
              const { day: d, start } = splitKey(k)
              const i = oldLessons.indexOf(start)
              if (i >= 0 && i < newLessons.length) next[keyOf(d, newLessons[i])] = v
              else dropped++
            }
            doc.set({ slots: nextSlots, cells: next })
            setDialog(null)
            notify(dropped ? 'info' : 'success', dropped ? `Period times updated. ${dropped} ${dropped === 1 ? 'period' : 'periods'} past the last lesson were removed (Undo brings them back).` : 'Period times updated')
          }}
        />
      )}

      {dialog === 'autofill' && (
        <AutoFillDialog
          subjects={subjects}
          teachers={teachers}
          department={profile?.department}
          slots={slots}
          cells={cells}
          busyAt={busyAt}
          onClose={() => setDialog(null)}
          onApply={(next, report) => {
            doc.set((d) => ({ ...d, cells: next }))
            setDialog(null)
            notify(report.unplaced ? 'info' : 'success', report.unplaced
              ? `Placed ${report.placed} periods. ${report.unplaced} couldn't fit (no free period, or the teacher was busy elsewhere).`
              : `Placed ${report.placed} periods. Check them over, then save.`)
          }}
        />
      )}

      {dialog === 'copy' && (
        <CopyDialog
          classes={classes}
          classId={classId}
          term={term}
          teacherId={teacherId}
          onClose={() => setDialog(null)}
          onCopy={(tt, from) => {
            rememberNames(tt)
            doc.set(docFromServer(tt))
            setDialog(null)
            notify('success', `Copied ${from}. Teachers are kept, so check for clashes before publishing.`)
          }}
        />
      )}

      {dialog && typeof dialog === 'object' && (
        <Modal
          title={dialog.publish ? "Can't publish yet" : 'Some teachers are already booked'}
          subtitle={dialog.publish ? 'A published timetable must have no clashes.'
            : meta?.published ? 'These periods clash with other classes. Saving now turns this timetable back into a draft, so teachers stop seeing it until the clashes are fixed.'
              : 'These periods clash with other classes.'}
          width={480}
          onClose={() => setDialog(null)}
          footer={(
            <>
              <button type="button" className="tea-btn tea-btn--ghost tea-btn--sm" onClick={() => { const k = keyOf(dialog.clashes[0].day, dialog.clashes[0].startTime); setDialog(null); if (narrow) setDay(dialog.clashes[0].day); setSelected(k) }}>
                Show me
              </button>
              {!dialog.publish && (
                <button type="button" className="tea-btn tea-btn--sm" onClick={() => save({ allowClashes: true })} disabled={!!saving}>
                  <FiSave /> {meta?.published ? 'Save as draft' : 'Save draft anyway'}
                </button>
              )}
            </>
          )}
        >
          <ul className="tt-clashes tt-clashes--dialog">
            {dialog.clashes.map((c, i) => (
              <li key={i}><b>{c.day} {c.startTime}</b> {fullName(teacherById[c.teacher]) || 'A teacher'} is teaching {c.className}</li>
            ))}
          </ul>
        </Modal>
      )}
    </div>
  )
}

// ─── Period editor ───────────────────────────────────────────────────────────

function PeriodEditor({ cellKey, slot, value, subjects, teachers, department, busyAt, busy, cells, onClose, onApply, onClear, onMove }) {
  const { day, start } = splitKey(cellKey)
  const [mode, setMode] = useState(value?.label && !value?.subject ? 'activity' : 'lesson')
  const [subject, setSubject] = useState(value?.subject || '')
  const [teacher, setTeacher] = useState(value?.teacher || '')
  const [label, setLabel] = useState(value?.label || '')
  const [allStaff, setAllStaff] = useState(() => !!value?.teacher && teachers.find((t) => t._id === value.teacher)?.department !== department)
  const [repeat, setRepeat] = useState(false)

  const deptSubjects = subjects.filter((s) => !s.core)
  const coreSubjects = subjects.filter((s) => s.core)
  const pool = allStaff ? teachers : teachers.filter((t) => t.department === department || t._id === teacher)
  const matching = subject ? pool.filter((t) => idOf(t.subject) === subject) : []
  const others = subject ? pool.filter((t) => idOf(t.subject) !== subject) : pool
  const load = (tid) => (busy[tid] || []).length + Object.values(cells).filter((c) => c.teacher === tid).length

  const option = (t) => {
    const b = repeat ? DAYS.map((d) => busyAt(t._id, d, start)).find(Boolean) : busyAt(t._id, day, start)
    return (
      <option key={t._id} value={t._id}>
        {b ? '⚠ ' : ''}{fullName(t)}{t.subject?.name ? ` · ${t.subject.name}` : ''} · {load(t._id)}/wk{b ? ` — busy in ${shortClass(b.className)}` : ''}
      </option>
    )
  }

  const chosenBusy = teacher ? (repeat ? DAYS.map((d) => busyAt(teacher, d, start)).find(Boolean) : busyAt(teacher, day, start)) : null
  const pickTeacher = (id) => {
    setTeacher(id)
    const t = teachers.find((x) => x._id === id)
    if (!subject && t?.subject) setSubject(idOf(t.subject))
  }
  const canApply = mode === 'lesson' ? !!(subject || teacher) : !!label.trim()
  const apply = () => onApply(mode === 'lesson'
    ? { subject, teacher, label: '' }
    : { subject: '', teacher, label: label.trim() }, repeat)

  return (
    <Modal
      title={`${DAY_NAMES[day]} · ${slot?.start}–${slot?.end}`}
      width={460}
      onClose={onClose}
      footer={(
        <>
          {value && <button type="button" className="tea-btn tea-btn--ghost tea-btn--sm tea-btn--danger" onClick={onClear}><FiTrash2 /> Clear</button>}
          {value && <button type="button" className="tea-btn tea-btn--ghost tea-btn--sm" onClick={onMove}><FiMove /> Move</button>}
          <span className="tt-spacer" />
          <button type="button" className="tea-btn tea-btn--ghost tea-btn--sm" onClick={onClose}>Cancel</button>
          <button type="button" className="tea-btn tea-btn--sm" onClick={apply} disabled={!canApply}><FiCheck /> Apply</button>
        </>
      )}
    >
      <form className="tt-editor" onSubmit={(e) => { e.preventDefault(); if (canApply) apply() }}>
        <div className="tt-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={mode === 'lesson'} className={`tt-seg${mode === 'lesson' ? ' is-on' : ''}`} onClick={() => setMode('lesson')}>Lesson</button>
          <button type="button" role="tab" aria-selected={mode === 'activity'} className={`tt-seg${mode === 'activity' ? ' is-on' : ''}`} onClick={() => setMode('activity')}>Activity</button>
        </div>

        {mode === 'lesson' ? (
          <label className="tea-field">
            <span>Subject</span>
            <select className="tea-select" value={subject} onChange={(e) => setSubject(e.target.value)} autoFocus>
              <option value="">— choose a subject —</option>
              {deptSubjects.length > 0 && <optgroup label={department || 'Department'}>{deptSubjects.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}</optgroup>}
              {coreSubjects.length > 0 && <optgroup label="Core subjects">{coreSubjects.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}</optgroup>}
            </select>
          </label>
        ) : (
          <div className="tea-field">
            <span>Activity</span>
            <div className="tt-chips">
              {ACTIVITIES.map((a) => (
                <button key={a} type="button" className={`tt-chip${label === a ? ' is-on' : ''}`} onClick={() => setLabel(a)}>{a}</button>
              ))}
            </div>
            <input className="tea-input" value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} placeholder="Or type one" autoFocus />
          </div>
        )}

        <label className="tea-field">
          <span>{mode === 'lesson' ? 'Teacher' : 'Supervised by (optional)'}</span>
          <select className="tea-select" value={teacher} onChange={(e) => pickTeacher(e.target.value)}>
            <option value="">— no teacher —</option>
            {matching.length > 0 && <optgroup label={`Teach ${subjects.find((s) => s._id === subject)?.name || 'this subject'}`}>{matching.map(option)}</optgroup>}
            {others.length > 0 && <optgroup label={subject ? 'Other teachers' : allStaff ? 'All staff' : `${department || 'Department'} teachers`}>{others.map(option)}</optgroup>}
          </select>
        </label>
        <label className="tt-check">
          <input type="checkbox" checked={allStaff} onChange={(e) => setAllStaff(e.target.checked)} />
          Show teachers from other departments
        </label>

        {chosenBusy && (
          <p className="tt-warn"><FiAlertTriangle /> {fullName(teachers.find((t) => t._id === teacher))} is teaching {chosenBusy.className} at this time{repeat ? ' on one of these days' : ''}. You can save a draft, but not publish, with a clash.</p>
        )}

        <label className="tt-check">
          <input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />
          Same at {slot?.start} every day, Monday to Friday
        </label>
      </form>
    </Modal>
  )
}

// ─── Period times ────────────────────────────────────────────────────────────

function PeriodsDialog({ slots, onClose, onApply }) {
  const [rows, setRows] = useState(() => slots.map((s) => ({ ...s, kind: s.kind || 'lesson' })))
  const update = (i, patch) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  const remove = (i) => setRows((r) => r.filter((_, j) => j !== i))
  const add = (kind) => setRows((r) => {
    const last = r[r.length - 1]
    const start = last ? last.end : '07:30'
    const len = kind === 'break' ? 20 : 40
    return [...r, { start, end: fromMin(Math.min(toMin(start) + len, 23 * 60 + 59)), kind, ...(kind === 'break' ? { label: 'Break' } : {}) }]
  })

  // The same rules the server applies.
  const error = useMemo(() => {
    if (!rows.length) return 'Add at least one period'
    if (rows.length > 16) return 'At most 16 periods and breaks'
    for (const r of rows) {
      if (!/^\d{2}:\d{2}$/.test(r.start) || !/^\d{2}:\d{2}$/.test(r.end)) return 'Each row needs a start and end time'
      if (toMin(r.start) >= toMin(r.end)) return `${r.start}–${r.end} ends before it starts`
    }
    const sorted = [...rows].sort((a, b) => toMin(a.start) - toMin(b.start))
    for (let i = 1; i < sorted.length; i++) {
      if (toMin(sorted[i].start) < toMin(sorted[i - 1].end)) return `${sorted[i - 1].start}–${sorted[i - 1].end} overlaps ${sorted[i].start}–${sorted[i].end}`
    }
    if (!rows.some((r) => r.kind !== 'break')) return 'Add at least one lesson'
    return null
  }, [rows])

  const lessons = rows.filter((r) => r.kind !== 'break').length
  const apply = () => onApply([...rows]
    .sort((a, b) => toMin(a.start) - toMin(b.start))
    .map(({ start, end, kind, label }) => ({ start, end, kind, ...(kind === 'break' && label ? { label } : {}) })))

  return (
    <Modal
      title="Period times"
      subtitle={`${lessons} lessons a day. Changing a time keeps the lessons in it.`}
      width={560}
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="tea-btn tea-btn--ghost tea-btn--sm" onClick={() => setRows(DEFAULT_SLOTS.map((s) => ({ ...s })))}>School default</button>
          <span className="tt-spacer" />
          <button type="button" className="tea-btn tea-btn--ghost tea-btn--sm" onClick={onClose}>Cancel</button>
          <button type="button" className="tea-btn tea-btn--sm" onClick={apply} disabled={!!error}><FiCheck /> Apply</button>
        </>
      )}
    >
      <div className="tt-slots">
        {rows.map((r, i) => (
          <div key={i} className={`tt-slot-row${r.kind === 'break' ? ' is-break' : ''}`}>
            <select className="tea-select" value={r.kind} onChange={(e) => update(i, { kind: e.target.value, ...(e.target.value === 'break' && !r.label ? { label: 'Break' } : {}) })} aria-label="Kind">
              <option value="lesson">Lesson</option>
              <option value="break">Break</option>
            </select>
            <input className="tea-input" type="time" value={r.start} onChange={(e) => update(i, { start: e.target.value })} aria-label="Starts" />
            <span className="tt-muted">–</span>
            <input className="tea-input" type="time" value={r.end} onChange={(e) => update(i, { end: e.target.value })} aria-label="Ends" />
            {r.kind === 'break'
              ? <input className="tea-input tt-slot-row__label" value={r.label || ''} maxLength={30} onChange={(e) => update(i, { label: e.target.value })} placeholder="Name" aria-label="Break name" />
              : <span className="tt-slot-row__label tt-muted">{toMin(r.end) - toMin(r.start) > 0 ? `${toMin(r.end) - toMin(r.start)} min` : ''}</span>}
            <button type="button" className="tt-icon-btn" onClick={() => remove(i)} aria-label="Remove"><FiX /></button>
          </div>
        ))}
      </div>
      <div className="tt-row-actions">
        <button type="button" className="tea-btn tea-btn--ghost tea-btn--sm" onClick={() => add('lesson')}><FiPlus /> Lesson</button>
        <button type="button" className="tea-btn tea-btn--ghost tea-btn--sm" onClick={() => add('break')}><FiPlus /> Break</button>
      </div>
      {error && <p className="tt-warn"><FiAlertTriangle /> {error}</p>}
    </Modal>
  )
}

// ─── Auto-fill ───────────────────────────────────────────────────────────────
// The HOD sets how many periods a week each subject gets and who teaches it;
// the builder places them in free periods, spreading each subject across the
// week and skipping times when the teacher is booked in another class.

function autoFill({ quotas, slots, cells, busyAt, replace }) {
  const lessons = slots.filter((s) => s.kind !== 'break')
  const next = replace
    ? Object.fromEntries(Object.entries(cells).filter(([, c]) => !c.subject && c.label))   // keep activities
    : { ...cells }
  const perDay = {}   // subject → day → count
  const count = (sid, d) => perDay[sid]?.[d] || 0
  const bump = (sid, d) => { (perDay[sid] ||= {})[d] = count(sid, d) + 1 }
  for (const [k, c] of Object.entries(next)) if (c.subject) bump(c.subject, splitKey(k).day)

  // Most constrained first: teachers with the most bookings elsewhere.
  const tokens = []
  for (const q of quotas) {
    const have = Object.values(next).filter((c) => c.subject === q.subject).length
    for (let i = have; i < q.count; i++) tokens.push(q)
  }
  tokens.sort((a, b) => (b.teacherLoad || 0) - (a.teacherLoad || 0))

  let placed = 0, unplaced = 0
  for (const q of tokens) {
    let best = null, bestScore = Infinity
    lessons.forEach((s, si) => {
      DAYS.forEach((d) => {
        const k = keyOf(d, s.start)
        if (next[k]) return
        if (q.teacher && busyAt(q.teacher, d, s.start)) return
        const left = si > 0 ? next[keyOf(d, lessons[si - 1].start)] : null
        const right = si < lessons.length - 1 ? next[keyOf(d, lessons[si + 1].start)] : null
        const neighbour = (left?.subject === q.subject ? 1 : 0) + (right?.subject === q.subject ? 1 : 0)
        // Spread across days first, avoid back-to-back repeats, prefer mornings slightly.
        const score = count(q.subject, d) * 10 + neighbour * 4 + si * 0.15 + Math.random() * 0.6
        if (score < bestScore) { bestScore = score; best = { k, d } }
      })
    })
    if (!best) { unplaced++; continue }
    next[best.k] = { subject: q.subject, teacher: q.teacher || '', label: '' }
    bump(q.subject, best.d)
    placed++
  }
  return { next, placed, unplaced }
}

function AutoFillDialog({ subjects, teachers, department, slots, cells, busyAt, onClose, onApply }) {
  const lessons = slots.filter((s) => s.kind !== 'break').length
  const [replace, setReplace] = useState(false)
  const [rows, setRows] = useState(() => subjects.map((s) => {
    const inUse = Object.values(cells).filter((c) => c.subject === s._id)
    const usedTeacher = inUse.find((c) => c.teacher)?.teacher
    const mine = teachers.filter((t) => idOf(t.subject) === s._id)
    const fallback = mine.find((t) => t.department === department) || mine[0]
    return { subject: s._id, name: s.name, core: s.core, count: inUse.length, teacher: usedTeacher || fallback?._id || '' }
  }))
  const update = (i, patch) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  const total = rows.reduce((n, r) => n + (Number(r.count) || 0), 0)
  const activities = Object.values(cells).filter((c) => !c.subject && c.label).length
  const capacity = lessons * DAYS.length - activities

  const run = () => {
    const quotas = rows.filter((r) => Number(r.count) > 0).map((r) => ({
      subject: r.subject, teacher: r.teacher, count: Number(r.count),
      teacherLoad: r.teacher ? DAYS.reduce((n, d) => n + slots.filter((s) => s.kind !== 'break' && busyAt(r.teacher, d, s.start)).length, 0) : 0,
    }))
    const { next, placed, unplaced } = autoFill({ quotas, slots, cells, busyAt, replace })
    onApply(next, { placed, unplaced })
  }

  return (
    <Modal
      title="Auto-fill"
      subtitle="Set periods a week for each subject. Free periods are filled, spread across the week, around each teacher's other classes."
      width={620}
      onClose={onClose}
      footer={(
        <>
          <label className="tt-check">
            <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
            Start again (keeps activities)
          </label>
          <span className="tt-spacer" />
          <button type="button" className="tea-btn tea-btn--ghost tea-btn--sm" onClick={onClose}>Cancel</button>
          <button type="button" className="tea-btn tea-btn--sm" onClick={run} disabled={!total}><FiZap /> Fill</button>
        </>
      )}
    >
      <p className={`tt-capacity${total > capacity ? ' is-over' : ''}`}>
        {total} of {capacity} periods a week{total > capacity ? ` — ${total - capacity} too many` : ''}
      </p>
      <div className="tt-quota">
        {rows.map((r, i) => {
          const mine = teachers.filter((t) => idOf(t.subject) === r.subject)
          return (
            <div key={r.subject} className="tt-quota__row" style={{ '--tt-hue': hueOf(r.subject) }}>
              <span className="tt-quota__name">{r.name}{r.core && <small> core</small>}</span>
              <input className="tea-input tt-quota__n" type="number" min="0" max="15" value={r.count}
                onChange={(e) => update(i, { count: Math.max(0, Math.min(15, Number(e.target.value) || 0)) })} aria-label={`${r.name} periods a week`} />
              <select className="tea-select" value={r.teacher} onChange={(e) => update(i, { teacher: e.target.value })} aria-label={`${r.name} teacher`}>
                <option value="">— no teacher —</option>
                {mine.length > 0 && <optgroup label={`Teach ${r.name}`}>{mine.map((t) => <option key={t._id} value={t._id}>{fullName(t)}{t.department !== department ? ` (${t.department || 'other'})` : ''}</option>)}</optgroup>}
                <optgroup label="Department">{teachers.filter((t) => t.department === department && idOf(t.subject) !== r.subject).map((t) => <option key={t._id} value={t._id}>{fullName(t)}</option>)}</optgroup>
              </select>
            </div>
          )
        })}
      </div>
    </Modal>
  )
}

// ─── Copy from another class or term ─────────────────────────────────────────

function CopyDialog({ classes, classId, term, teacherId, onClose, onCopy }) {
  const [from, setFrom] = useState(classId)
  const [fromTerm, setFromTerm] = useState(TERMS.find((t) => t !== term) || term)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const same = from === classId && fromTerm === term

  const go = async () => {
    setBusy(true); setError('')
    try {
      const tt = await api(`/api/portal/hod/${teacherId}/timetable/${from}?term=${encodeURIComponent(fromTerm)}`)
      if (!tt.exists || !(tt.periods || []).length) { setError('That timetable is empty.'); return }
      onCopy(tt, `${classes.find((c) => c._id === from)?.name || 'class'}, ${fromTerm}`)
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  return (
    <Modal
      title="Copy a timetable"
      subtitle="Replaces this timetable's periods and times. You can undo it."
      width={440}
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="tea-btn tea-btn--ghost tea-btn--sm" onClick={onClose}>Cancel</button>
          <button type="button" className="tea-btn tea-btn--sm" onClick={go} disabled={busy || same}><FiCopy /> {busy ? 'Copying…' : 'Copy'}</button>
        </>
      )}
    >
      <div className="tt-editor">
        <label className="tea-field">
          <span>Class</span>
          <select className="tea-select" value={from} onChange={(e) => setFrom(e.target.value)}>
            {YEAR_GROUPS.map((g) => (
              <optgroup key={g} label={g}>
                {classes.filter((c) => c.yearGroup === g).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).map((c) => <option key={c._id} value={c._id}>{c.name}{c._id === classId ? ' (this class)' : ''}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <div className="tea-field">
          <span>Term</span>
          <div className="tt-tabs">
            {TERMS.map((t) => <button key={t} type="button" className={`tt-seg${fromTerm === t ? ' is-on' : ''}`} onClick={() => setFromTerm(t)}>{t}</button>)}
          </div>
        </div>
        {same && <p className="tt-muted">Choose another class or term.</p>}
        {error && <p className="tt-warn"><FiAlertTriangle /> {error}</p>}
      </div>
    </Modal>
  )
}
