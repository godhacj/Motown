import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  FiAlertCircle, FiClock, FiEdit3, FiFileText, FiSend, FiCheckCircle, FiEye,
  FiChevronDown, FiSearch, FiX, FiMapPin, FiCalendar, FiUser, FiRefreshCw, FiMessageSquare,
} from 'react-icons/fi'
import API from '../../config/api'
import { useSocket } from '../../contexts/SocketContext.jsx'
import { fmtDate, resolveMediaUrl } from './format'

/*
 * Chat → Write Report.
 *
 * Left: the form. Each type asks for what its reviewer needs (a teacher,
 * dates, a place) and says which office it goes to.
 * Right: the user's own reports with the office's reply, updated live; teachers
 * also get a "For me" list of feedback addressed to them.
 */

const REPORT_TYPES = [
  { id: 'Incident Report', icon: FiAlertCircle, office: 'the House office', hint: 'Something that happened: a fight, theft, bullying, an injury, damage.' },
  { id: 'Absence Report', icon: FiClock, office: 'the Academics office', hint: 'Days you were or will be away from class, and why.' },
  { id: 'Feedback to Teacher', icon: FiEdit3, office: 'the teacher and the Academics office', hint: 'Praise or concerns about a teacher’s lessons.' },
  { id: 'General Report', icon: FiFileText, office: 'Management', hint: 'Anything else the school should know about.' },
]
const TYPE = Object.fromEntries(REPORT_TYPES.map((t) => [t.id, t]))
const LIMITS = { subject: 150, body: 5000, location: 120 }

const STATUS = {
  pending: { label: 'Sent', icon: FiClock },
  in_review: { label: 'In review', icon: FiEye },
  reviewed: { label: 'Answered', icon: FiCheckCircle },
}

function signedIn() {
  try {
    const p = JSON.parse(localStorage.getItem('signedInProfile') || '{}')
    return { id: p.userId || p.id || null, role: p.role || null }
  } catch { return { id: null, role: null } }
}

const todayStr = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)
const longDate = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const dayRange = (from, to) => {
  if (!from) return ''
  const a = longDate(from), b = longDate(to || from)
  return a === b ? a : `${a} – ${b}`
}

async function readJson(res) {
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Something went wrong (${res.status})`)
  return data
}

const EMPTY = { type: null, subject: '', body: '', anonymous: false, teacher: null, incidentDate: '', location: '', absenceFrom: '', absenceTo: '' }

/* ── Teacher picker (Feedback to Teacher) ─────────────────────────────────── */
function TeacherPicker({ value, onChange }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [results, setResults] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const wrapRef = useRef(null)

  useEffect(() => {
    if (!open) return
    let alive = true
    setLoading(true)
    const t = setTimeout(() => {
      fetch(`${API}/api/reports/teachers?q=${encodeURIComponent(q.trim())}`)
        .then(readJson)
        .then((list) => { if (alive) { setResults(Array.isArray(list) ? list : []); setError('') } })
        .catch((e) => { if (alive) setError(e.message) })
        .finally(() => { if (alive) setLoading(false) })
    }, 200)
    return () => { alive = false; clearTimeout(t) }
  }, [q, open])

  useEffect(() => {
    if (!open) return
    const onDown = (e) => { if (!wrapRef.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])

  if (value) {
    return (
      <div className="ch-report-picked">
        <TeacherAvatar t={value} />
        <div className="ch-report-picked-text">
          <strong>{value.name}</strong>
          {(value.subjects?.length > 0 || value.department) && <span>{value.subjects?.join(', ') || value.department}</span>}
        </div>
        <button type="button" className="ch-report-picked-clear" onClick={() => onChange(null)} aria-label="Choose a different teacher"><FiX size={15} /></button>
      </div>
    )
  }

  return (
    <div className="ch-report-picker" ref={wrapRef}>
      <div className="ch-report-input ch-report-search">
        <FiSearch size={15} aria-hidden="true" />
        <input
          value={q}
          onChange={(e) => { setQ(e.target.value); setOpen(true) }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false) }}
          placeholder="Search by name or subject…"
          aria-label="Teacher"
          role="combobox"
          aria-expanded={open}
          aria-controls="ch-report-teacher-list"
        />
      </div>
      {open && (
        <ul className="ch-report-options" id="ch-report-teacher-list" role="listbox">
          {loading && results.length === 0 && <li className="ch-report-option-note">Searching…</li>}
          {error && <li className="ch-report-option-note is-error">{error}</li>}
          {!loading && !error && results.length === 0 && <li className="ch-report-option-note">No teacher matches “{q}”.</li>}
          {results.map((t) => (
            <li key={t._id} role="option" aria-selected="false">
              <button type="button" className="ch-report-option" onClick={() => { onChange(t); setOpen(false); setQ('') }}>
                <TeacherAvatar t={t} />
                <span><strong>{t.name}</strong>{(t.subjects?.length > 0 || t.department) && <small>{t.subjects?.join(', ') || t.department}</small>}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function TeacherAvatar({ t }) {
  const [broken, setBroken] = useState(false)
  const initials = (t.name || '?').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()
  if (t.photo && !broken) return <img className="ch-report-avatar" src={resolveMediaUrl(API, t.photo)} alt="" onError={() => setBroken(true)} />
  return <span className="ch-report-avatar" aria-hidden="true">{initials}</span>
}

/* ── One report card in the history list ─────────────────────────────────── */
function ReportCard({ r, received, open, onToggle }) {
  const st = STATUS[r.status] || STATUS.pending
  const Icon = st.icon
  const unread = received && !r.readByTeacherAt
  return (
    <div className={`ch-report-item${open ? ' is-open' : ''}${unread ? ' is-unread' : ''}`}>
      <button type="button" className="ch-report-item-head" onClick={onToggle} aria-expanded={open}>
        <div className="ch-report-item-top">
          <span className="ch-report-item-type">{r.type}</span>
          {received
            ? (unread ? <span className="ch-report-item-status ch-report-item-status--new">New</span> : null)
            : <span className={`ch-report-item-status ch-report-item-status--${r.status || 'pending'}`}><Icon size={11} /> {st.label}</span>}
        </div>
        <p className="ch-report-item-subject">{r.subject}</p>
        <span className="ch-report-item-date">
          {fmtDate(r.createdAt)}
          {received ? ` · ${r.anonymous ? 'Anonymous' : (r.submitterName || 'Unknown')}` : (r.teacherName ? ` · to ${r.teacherName}` : '')}
          {!received && r.anonymous ? ' · Anonymous' : ''}
        </span>
        <FiChevronDown className="ch-report-item-chev" size={16} aria-hidden="true" />
      </button>
      {open && (
        <div className="ch-report-item-body">
          {(r.incidentDate || r.location || r.absenceFrom) && (
            <div className="ch-report-facts">
              {r.incidentDate && <span><FiCalendar size={12} /> {longDate(r.incidentDate)}</span>}
              {r.location && <span><FiMapPin size={12} /> {r.location}</span>}
              {r.absenceFrom && <span><FiCalendar size={12} /> {dayRange(r.absenceFrom, r.absenceTo)}</span>}
            </div>
          )}
          <p className="ch-report-item-text">{r.body}</p>
          {!received && (
            r.status === 'reviewed' && r.reviewNote ? (
              <div className="ch-report-reply">
                <div className="ch-report-reply-head"><FiMessageSquare size={13} /> Reply from {r.reviewerName || 'the school'}{r.reviewedAt ? ` · ${longDate(r.reviewedAt)}` : ''}</div>
                <p>{r.reviewNote}</p>
              </div>
            ) : (
              <p className="ch-report-waiting">
                {r.status === 'in_review'
                  ? `${cap(TYPE[r.type]?.office || 'the school')} is looking into this.`
                  : `Waiting for ${TYPE[r.type]?.office || 'the school'} to pick this up.`}
              </p>
            )
          )}
        </div>
      )}
    </div>
  )
}

export default function ReportPanel() {
  const me = useMemo(signedIn, [])
  const isTeacher = me.role === 'teacher'
  const { socket } = useSocket() || {}

  const [form, setForm] = useState(EMPTY)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(null)       // the report just filed

  const [mine, setMine] = useState([])
  const [received, setReceived] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [list, setList] = useState('mine')     // 'mine' | 'received'
  const [openId, setOpenId] = useState(null)

  const load = useCallback(() => {
    if (!me.id) { setLoading(false); return }
    setLoading(true)
    setLoadError('')
    Promise.all([
      fetch(`${API}/api/reports/${me.id}`).then(readJson),
      isTeacher ? fetch(`${API}/api/reports/received/${me.id}`).then(readJson) : Promise.resolve([]),
    ])
      .then(([a, b]) => { setMine(Array.isArray(a) ? a : []); setReceived(Array.isArray(b) ? b : []) })
      .catch((e) => setLoadError(e.message))
      .finally(() => setLoading(false))
  }, [me.id, isTeacher])
  useEffect(load, [load])

  // Live: the office changed one of my reports; a student wrote to me
  useEffect(() => {
    if (!socket) return
    const onUpdated = (r) => setMine((cur) => cur.map((x) => (String(x._id) === String(r._id) ? { ...x, ...r } : x)))
    const onReceived = (r) => setReceived((cur) => (cur.some((x) => String(x._id) === String(r._id)) ? cur : [r, ...cur]))
    socket.on('report-updated', onUpdated)
    socket.on('report-received', onReceived)
    return () => { socket.off('report-updated', onUpdated); socket.off('report-received', onReceived) }
  }, [socket])

  const set = (k) => (e) => { setError(''); setForm((f) => ({ ...f, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e })) }
  const pickType = (id) => {
    setError('')
    setForm((f) => ({
      ...f,
      type: id,
      anonymous: id === 'Absence Report' ? false : f.anonymous,
      incidentDate: id === 'Incident Report' && !f.incidentDate ? todayStr() : f.incidentDate,
      absenceFrom: id === 'Absence Report' && !f.absenceFrom ? todayStr() : f.absenceFrom,
    }))
  }

  const t = form.type
  const missing = !t ? 'Choose a report type'
    : t === 'Feedback to Teacher' && !form.teacher ? 'Choose the teacher'
      : t === 'Absence Report' && !form.absenceFrom ? 'Give the first day of the absence'
        : !form.subject.trim() ? 'Add a subject'
          : !form.body.trim() ? 'Describe what happened'
            : null
  const tooLong = form.subject.length > LIMITS.subject || form.body.length > LIMITS.body || form.location.length > LIMITS.location
  const badRange = t === 'Absence Report' && form.absenceTo && form.absenceFrom && form.absenceTo < form.absenceFrom
  const canSend = !missing && !tooLong && !badRange && !sending && !!me.id

  const submit = async (e) => {
    e.preventDefault()
    if (!canSend) { setError(badRange ? 'The last day cannot be before the first day' : (missing || 'Shorten the highlighted field')); return }
    setSending(true)
    setError('')
    const payload = { submitterId: me.id, type: t, subject: form.subject.trim(), body: form.body.trim(), anonymous: form.anonymous }
    if (t === 'Feedback to Teacher') payload.teacherId = form.teacher._id
    if (t === 'Incident Report') Object.assign(payload, { incidentDate: form.incidentDate || undefined, location: form.location.trim() || undefined })
    if (t === 'Absence Report') Object.assign(payload, { absenceFrom: form.absenceFrom, absenceTo: form.absenceTo || undefined })
    try {
      const res = await fetch(`${API}/api/reports`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      const created = await readJson(res)
      setMine((cur) => [created, ...cur])
      setSent(created)
      setForm(EMPTY)
    } catch (err) {
      setError(err.message === 'Failed to fetch' ? 'Could not reach the school server. Check your connection and try again.' : err.message)
    } finally {
      setSending(false)
    }
  }

  const unreadReceived = received.filter((r) => !r.readByTeacherAt).length
  const shown = list === 'received' ? received : mine

  const toggle = (r) => {
    const next = openId === r._id ? null : r._id
    setOpenId(next)
    if (next && list === 'received' && !r.readByTeacherAt) {
      setReceived((cur) => cur.map((x) => (x._id === r._id ? { ...x, readByTeacherAt: new Date().toISOString() } : x)))
      fetch(`${API}/api/reports/received/${me.id}/${r._id}/read`, { method: 'PATCH' }).catch(() => {})
    }
  }

  const counter = (len, max) => (
    <span className={`ch-report-count${len > max ? ' is-over' : len > max * 0.9 ? ' is-near' : ''}`} aria-live="polite">{len}/{max}</span>
  )

  return (
    <div className="ch-report-wrap">
      <div className="ch-report-cols">

        {/* ── Left: form or confirmation ── */}
        <div className="ch-report-form-col">
          {sent ? (
            <div className="ch-report-success" role="status">
              <FiCheckCircle size={48} style={{ color: 'var(--color-success)' }} />
              <h3>Report sent</h3>
              <p>
                Your {sent.type.toLowerCase()} went to {TYPE[sent.type]?.office || 'the school'}
                {sent.anonymous ? ' without your name' : ''}. Their reply will show up under Past reports.
              </p>
              <button type="button" className="ch-report-new-btn" onClick={() => { setSent(null); setOpenId(null) }}>Write another</button>
            </div>
          ) : (
            <>
              <h3 className="ch-report-heading">New report</h3>
              <p className="ch-report-sub">Choose what kind of report this is, then fill in the details.</p>

              <div className="ch-report-type-grid" role="radiogroup" aria-label="Report type">
                {REPORT_TYPES.map((rt) => {
                  const Icon = rt.icon
                  return (
                    <button
                      key={rt.id}
                      type="button"
                      role="radio"
                      aria-checked={t === rt.id}
                      className={`ch-report-type${t === rt.id ? ' ch-report-type--active' : ''}`}
                      onClick={() => pickType(rt.id)}
                    >
                      <span className="ch-report-type-icon"><Icon size={16} /></span>
                      <span className="ch-report-type-label">{rt.id}</span>
                    </button>
                  )
                })}
              </div>

              {t && <p className="ch-report-route">{TYPE[t].hint} <strong>Goes to {TYPE[t].office}.</strong></p>}

              <form className="ch-report-form" onSubmit={submit} noValidate>
                {t === 'Feedback to Teacher' && (
                  <div className="ch-report-field">
                    <span className="ch-report-label">Teacher</span>
                    <TeacherPicker value={form.teacher} onChange={set('teacher')} />
                  </div>
                )}

                {t === 'Incident Report' && (
                  <div className="ch-report-row">
                    <label className="ch-report-field">
                      <span className="ch-report-label">When did it happen?</span>
                      <input className="ch-report-input" type="date" max={todayStr()} value={form.incidentDate} onChange={set('incidentDate')} />
                    </label>
                    <label className="ch-report-field">
                      <span className="ch-report-label">Where? <em>optional</em></span>
                      <input className={`ch-report-input${form.location.length > LIMITS.location ? ' is-invalid' : ''}`} value={form.location} onChange={set('location')} placeholder="e.g. Dining hall" />
                    </label>
                  </div>
                )}

                {t === 'Absence Report' && (
                  <div className="ch-report-row">
                    <label className="ch-report-field">
                      <span className="ch-report-label">First day</span>
                      <input className="ch-report-input" type="date" value={form.absenceFrom} onChange={set('absenceFrom')} />
                    </label>
                    <label className="ch-report-field">
                      <span className="ch-report-label">Last day <em>if more than one</em></span>
                      <input className={`ch-report-input${badRange ? ' is-invalid' : ''}`} type="date" min={form.absenceFrom || undefined} value={form.absenceTo} onChange={set('absenceTo')} />
                    </label>
                  </div>
                )}

                <label className="ch-report-field">
                  <span className="ch-report-label">Subject {counter(form.subject.length, LIMITS.subject)}</span>
                  <input
                    className={`ch-report-input${form.subject.length > LIMITS.subject ? ' is-invalid' : ''}`}
                    placeholder="A short summary"
                    value={form.subject}
                    onChange={set('subject')}
                  />
                </label>

                <label className="ch-report-field">
                  <span className="ch-report-label">Details {counter(form.body.length, LIMITS.body)}</span>
                  <textarea
                    className={`ch-report-textarea${form.body.length > LIMITS.body ? ' is-invalid' : ''}`}
                    placeholder={t === 'Absence Report' ? 'Why were you away? Mention any note from a doctor or parent.' : 'Say what happened, who was involved and anything that would help.'}
                    value={form.body}
                    onChange={set('body')}
                    rows={7}
                  />
                </label>

                {t !== 'Absence Report' && (
                  <label className="ch-report-anon">
                    <input type="checkbox" checked={form.anonymous} onChange={set('anonymous')} />
                    <span>
                      Send anonymously
                      <small>{form.anonymous ? 'Your name won’t be shown to the office or the teacher. You can still read their reply here.' : 'Your name will be shown with the report.'}</small>
                    </span>
                  </label>
                )}

                {error && <p className="ch-report-error" role="alert"><FiAlertCircle size={14} /> {error}</p>}

                <button
                  type="submit"
                  className={`ch-report-submit${canSend ? ' ch-report-submit--active' : ''}`}
                  aria-disabled={!canSend}
                  disabled={sending}
                >
                  <FiSend size={15} /> {sending ? 'Sending…' : 'Send report'}
                </button>
              </form>
            </>
          )}
        </div>

        {/* ── Right: history ── */}
        <div className="ch-report-history-col">
          <div className="ch-report-history-head">
            <h3 className="ch-report-heading">{isTeacher ? 'Reports' : 'Past reports'}</h3>
            <button type="button" className="ch-report-refresh" onClick={load} aria-label="Refresh reports" disabled={loading}><FiRefreshCw size={14} /></button>
          </div>
          {isTeacher && (
            <div className="ch-report-switch" role="tablist" aria-label="Which reports">
              <button type="button" role="tab" aria-selected={list === 'mine'} className={list === 'mine' ? 'is-active' : ''} onClick={() => { setList('mine'); setOpenId(null) }}>Sent by me</button>
              <button type="button" role="tab" aria-selected={list === 'received'} className={list === 'received' ? 'is-active' : ''} onClick={() => { setList('received'); setOpenId(null) }}>
                <FiUser size={13} /> For me{unreadReceived > 0 && <span className="ch-report-badge">{unreadReceived}</span>}
              </button>
            </div>
          )}
          {loading && shown.length === 0 ? <p className="ch-report-empty">Loading…</p>
            : loadError ? <p className="ch-report-empty is-error">{loadError} <button type="button" className="ch-report-link" onClick={load}>Try again</button></p>
              : shown.length === 0 ? (
                <p className="ch-report-empty">{list === 'received' ? 'No feedback has been addressed to you yet.' : 'You haven’t sent any reports yet.'}</p>
              ) : shown.map((r) => (
                <ReportCard key={r._id} r={r} received={list === 'received'} open={openId === r._id} onToggle={() => toggle(r)} />
              ))}
        </div>
      </div>
    </div>
  )
}
