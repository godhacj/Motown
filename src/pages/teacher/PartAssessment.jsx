import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  FiPlus, FiEdit2, FiTrash2, FiDownload, FiSearch, FiCheck, FiUsers, FiClipboard, FiGrid, FiList, FiLock, FiUserX,
} from 'react-icons/fi'
import { Button, Pill, Modal, ConfirmDialog, Notice, Tabs, Loading, Empty, Stats, Field, FormGrid } from '../../components/admin/AdminKit'
import { useNotice } from '../../components/admin/adminUtils'
import useCurriculum, { allSubjects, programsTaking, getJSON, sendJSON } from '../../components/syllabus/useCurriculum'
import { gradeOf, pctOf, summarise, csvEscape } from './assessUtils'
import '../../styles/components/SyllabusShared.css'
import '../../styles/Teacher/TeacherAssess.css'

const PICK_KEY = 'teacherAssessPick'
const BOM = String.fromCharCode(0xfeff)   // so Excel reads the CSV as UTF-8
const TYPE_LABEL = { exercise: 'Exercise', homework: 'Homework', project: 'Project', custom: 'Custom' }
const PRESETS = [
  { label: 'Class exercise', type: 'exercise', maxScore: 20 },
  { label: 'Homework', type: 'homework', maxScore: 10 },
  { label: 'Class test', type: 'custom', customType: 'Test', maxScore: 50 },
  { label: 'Project', type: 'project', maxScore: 100 },
]
const today = () => new Date().toISOString().slice(0, 10)
const fmt = (d) => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '')
const readPick = () => { try { return JSON.parse(localStorage.getItem(PICK_KEY) || 'null') || {} } catch { return {} } }

// ── New / edit assessment ────────────────────────────────────────────────────

function AssessmentForm({ initial, term, onSave, onClose, busy }) {
  const [f, setF] = useState(() => initial || { name: '', type: 'exercise', customType: '', maxScore: 20, date: today(), term, notes: '' })
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }))
  const preset = (p) => setF((x) => ({ ...x, type: p.type, customType: p.customType || '', maxScore: p.maxScore, name: x.name || p.label }))
  return (
    <Modal
      title={initial?._id ? 'Edit assessment' : 'New assessment'}
      width={600}
      onClose={() => !busy && onClose()}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => onSave(f)} disabled={busy || !f.name.trim() || !(Number(f.maxScore) > 0)}>{busy ? 'Saving…' : initial?._id ? 'Save changes' : 'Create'}</Button>
        </>
      )}
    >
      {!initial?._id && (
        <div className="tas-presets">
          {PRESETS.map((p) => <button key={p.label} type="button" className="tas-preset" onClick={() => preset(p)}>{p.label} <small>/{p.maxScore}</small></button>)}
        </div>
      )}
      <FormGrid>
        <Field label="Name" wide><input className="ak-input" value={f.name} onChange={set('name')} placeholder="e.g. Exercise 3: Quadratic equations" maxLength={120} autoFocus /></Field>
        <Field label="Type">
          <select value={f.type} onChange={set('type')}>
            {Object.entries(TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field label="Max score"><input className="ak-input" type="number" min="1" max="1000" value={f.maxScore} onChange={set('maxScore')} /></Field>
        {f.type === 'custom' && <Field label="Label"><input className="ak-input" value={f.customType} onChange={set('customType')} placeholder="e.g. Test, Quiz" maxLength={40} /></Field>}
        <Field label="Date"><input className="ak-input" type="date" value={f.date} onChange={set('date')} /></Field>
        <Field label="Term">
          <select value={f.term || ''} onChange={set('term')}>
            <option>Term 1</option><option>Term 2</option><option>Term 3</option>
          </select>
        </Field>
        <Field label="Notes" hint="Optional, e.g. the questions set or the textbook page" wide><textarea rows={2} value={f.notes || ''} onChange={set('notes')} maxLength={1000} /></Field>
      </FormGrid>
    </Modal>
  )
}

// ── Score entry ──────────────────────────────────────────────────────────────

const initialEntries = (a, students) => Object.fromEntries(students.map((s) => {
  const found = a.scores.find((x) => x.student === String(s._id))
  return [s._id, found?.absent ? 'abs' : found?.score != null ? String(found.score) : '']
}))

function parseEntry(v, max) {
  const t = String(v).trim().toLowerCase()
  if (!t) return { kind: 'blank' }
  if (t === 'a' || t === 'ab' || t === 'abs' || t === 'absent') return { kind: 'absent' }
  const n = Number(t)
  if (!Number.isFinite(n) || n < 0 || n > max) return { kind: 'invalid' }
  return { kind: 'score', n }
}

function ScoreSheet({ assessment: a, students, onSaved, onClose, notify }) {
  const [entries, setEntries] = useState(() => initialEntries(a, students))
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const inputs = useRef({})
  const start = useMemo(() => initialEntries(a, students), [a, students])
  const dirty = students.some((s) => (entries[s._id] || '') !== (start[s._id] || ''))
  const readOnly = !a.canEdit

  const parsed = useMemo(() => Object.fromEntries(students.map((s) => [s._id, parseEntry(entries[s._id] || '', a.maxScore)])), [entries, students, a.maxScore])
  const invalid = students.filter((s) => parsed[s._id].kind === 'invalid').length
  const nums = students.map((s) => parsed[s._id]).filter((p) => p.kind === 'score').map((p) => p.n)
  const stats = summarise(nums, a.maxScore)
  const absent = students.filter((s) => parsed[s._id].kind === 'absent').length
  const blank = students.length - nums.length - absent - invalid

  const visible = students.filter((s) => !query.trim() || `${s.firstName} ${s.lastName} ${s.studentId}`.toLowerCase().includes(query.trim().toLowerCase()))

  const focusRow = (i) => { const s = visible[i]; if (s) { const el = inputs.current[s._id]; el?.focus(); el?.select() } }
  const onKey = (e, i) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); focusRow(i + 1) }
    if (e.key === 'ArrowUp') { e.preventDefault(); focusRow(i - 1) }
  }

  const setAll = (fn) => setEntries((p) => { const n = { ...p }; students.forEach((s) => { n[s._id] = fn(n[s._id] || '') }); return n })

  const close = () => { if (!dirty || window.confirm('Discard the scores you haven’t saved?')) onClose() }

  const save = async () => {
    setBusy(true)
    try {
      const scores = students.map((s) => {
        const p = parsed[s._id]
        return p.kind === 'absent' ? { student: s._id, absent: true } : p.kind === 'score' ? { student: s._id, score: p.n } : null
      }).filter(Boolean)
      const updated = await sendJSON(`/api/portal/assess/${a._id}/scores`, 'PUT', { scores })
      onSaved(updated)
      notify('success', `Scores saved for ${a.name}`)
      onClose()
    } catch (e) { notify('error', e.message) } finally { setBusy(false) }
  }

  return (
    <Modal
      title={a.name}
      subtitle={`${TYPE_LABEL[a.type] === 'Custom' ? a.customType : TYPE_LABEL[a.type]} · out of ${a.maxScore} · ${fmt(a.date)}${a.createdByName && !a.mine ? ` · set by ${a.createdByName}` : ''}`}
      width={760}
      onClose={() => !busy && close()}
      footer={readOnly ? <Button onClick={onClose}>Close</Button> : (
        <>
          {dirty && <span className="tas-unsaved">Unsaved changes</span>}
          <Button variant="ghost" onClick={close} disabled={busy}>Cancel</Button>
          <Button onClick={save} disabled={busy || !dirty || invalid > 0}>{busy ? 'Saving…' : 'Save scores'}</Button>
        </>
      )}
    >
      {readOnly && <div className="sv-note is-info"><strong><FiLock aria-hidden="true" /> View only</strong>Set by {a.createdByName || 'another teacher'}. Only they (or the HOD) can change these scores.</div>}
      <div className="tas-sheet-stats">
        <span><b>{nums.length}</b>/{students.length} scored</span>
        <span>Average <b>{stats.count ? `${stats.avg} (${stats.avgPct}%)` : '—'}</b></span>
        <span>Highest <b>{stats.count ? stats.max : '—'}</b></span>
        <span>Lowest <b>{stats.count ? stats.min : '—'}</b></span>
        {absent > 0 && <span>Absent <b>{absent}</b></span>}
        {invalid > 0 && <span className="is-bad">{invalid} invalid</span>}
      </div>
      <div className="tas-sheet-tools">
        <label className="tas-search"><FiSearch aria-hidden="true" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a student" aria-label="Find a student" /></label>
        {!readOnly && blank > 0 && <Button size="sm" variant="ghost" onClick={() => setAll((v) => (v.trim() ? v : 'abs'))}><FiUserX /> Mark {blank} blank as absent</Button>}
      </div>
      {!readOnly && <p className="tas-tip">Type a score and press Enter to move down. Type <kbd>a</kbd> for absent. Leave blank if not marked yet.</p>}
      <ol className="tas-sheet">
        {visible.map((s, i) => {
          const p = parsed[s._id]
          const pct = p.kind === 'score' ? pctOf(p.n, a.maxScore) : null
          return (
            <li key={s._id} className={`tas-sheet__row is-${p.kind}`}>
              <span className="tas-sheet__num">{students.indexOf(s) + 1}</span>
              <span className="tas-sheet__name"><strong>{s.lastName}, {s.firstName}</strong><small>{s.studentId}</small></span>
              <input
                ref={(el) => { inputs.current[s._id] = el }}
                className="tas-sheet__input"
                inputMode="decimal"
                value={entries[s._id] || ''}
                onChange={(e) => setEntries((x) => ({ ...x, [s._id]: e.target.value }))}
                onKeyDown={(e) => onKey(e, i)}
                onFocus={(e) => e.target.select()}
                readOnly={readOnly}
                placeholder="—"
                aria-label={`Score for ${s.firstName} ${s.lastName}, out of ${a.maxScore}`}
                aria-invalid={p.kind === 'invalid'}
              />
              <span className="tas-sheet__out">/ {a.maxScore}</span>
              <span className="tas-sheet__grade">
                {p.kind === 'absent' ? <Pill>Absent</Pill> : p.kind === 'invalid' ? <Pill tone="danger">0–{a.maxScore}</Pill> : pct != null ? <><b>{gradeOf(pct)}</b> {pct}%</> : ''}
              </span>
            </li>
          )
        })}
      </ol>
      {!visible.length && <p className="sv-empty">No student matches “{query}”.</p>}
    </Modal>
  )
}

// ── Gradebook ────────────────────────────────────────────────────────────────

function Gradebook({ data }) {
  const { students, assessments } = data
  const cols = [...assessments].sort((x, y) => new Date(x.date) - new Date(y.date))
  const lookup = useMemo(() => {
    const m = {}
    for (const a of cols) for (const s of a.scores) m[`${a._id}|${s.student}`] = s
    return m
  }, [cols])

  const rows = students.map((s) => {
    const pcts = cols.map((a) => { const x = lookup[`${a._id}|${s._id}`]; return x && !x.absent && x.score != null ? pctOf(x.score, a.maxScore) : null }).filter((v) => v != null)
    return { s, avg: pcts.length ? Math.round(pcts.reduce((n, v) => n + v, 0) / pcts.length) : null }
  })

  const exportCsv = () => {
    const head = ['Student ID', 'Last name', 'First name', ...cols.map((a) => `${a.name} (/${a.maxScore})`), 'Average %', 'Grade']
    const lines = rows.map(({ s, avg }) => [s.studentId, s.lastName, s.firstName, ...cols.map((a) => {
      const x = lookup[`${a._id}|${s._id}`]; return x?.absent ? 'ABS' : x?.score ?? ''
    }), avg ?? '', avg != null ? gradeOf(avg) : ''])
    const csv = [head, ...lines].map((r) => r.map(csvEscape).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([BOM + csv], { type: 'text/csv;charset=utf-8' }))
    const link = Object.assign(document.createElement('a'), { href: url, download: `${data.class.name} ${data.subject} ${data.academicYear.replace('/', '-')}.csv` })
    link.click()
    URL.revokeObjectURL(url)
  }

  if (!cols.length) return <Empty icon={FiGrid} text="The gradebook fills in as you add assessments and enter scores." />

  return (
    <div className="tas-book">
      <div className="tas-book__tools">
        <span className="ak-spacer" />
        <Button variant="ghost" size="sm" onClick={exportCsv}><FiDownload /> Export CSV</Button>
      </div>
      <div className="tas-book__wrap">
        <table className="tas-book__table">
          <thead>
            <tr>
              <th className="is-sticky">Student</th>
              {cols.map((a) => <th key={a._id} title={`${a.name} · ${fmt(a.date)}`}><span>{a.name}</span><small>/{a.maxScore} · {fmt(a.date)}</small></th>)}
              <th className="is-avg">Average</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ s, avg }) => (
              <tr key={s._id}>
                <th className="is-sticky"><strong>{s.lastName}, {s.firstName}</strong><small>{s.studentId}</small></th>
                {cols.map((a) => {
                  const x = lookup[`${a._id}|${s._id}`]
                  const pct = x && !x.absent && x.score != null ? pctOf(x.score, a.maxScore) : null
                  return <td key={a._id} className={x?.absent ? 'is-abs' : pct != null && pct < 40 ? 'is-low' : ''}>{x?.absent ? 'Abs' : x?.score ?? '—'}</td>
                })}
                <td className={`is-avg${avg != null && avg < 40 ? ' is-low' : ''}`}>{avg != null ? <><b>{avg}%</b> {gradeOf(avg)}</> : '—'}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th className="is-sticky">Class average</th>
              {cols.map((a) => { const st = summarise(a.scores.filter((x) => !x.absent && x.score != null).map((x) => x.score), a.maxScore); return <td key={a._id}>{st.count ? `${st.avgPct}%` : '—'}</td> })}
              <td className="is-avg">{(() => { const v = rows.map((r) => r.avg).filter((x) => x != null); return v.length ? `${Math.round(v.reduce((n, x) => n + x, 0) / v.length)}%` : '—' })()}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  )
}

// ── Part ─────────────────────────────────────────────────────────────────────

/**
 * Teacher Portal → Assessment → Class Assessment. Pick a subject and class
 * (any class that takes the subject), set assessments and enter scores.
 */
export default function PartAssessment() {
  const { curriculum } = useCurriculum()
  const [notice, notify, clearNotice] = useNotice()
  const [ctx, setCtx] = useState(null)
  const [pick, setPick] = useState(readPick)          // { subject, form, classId, term }
  const [classes, setClasses] = useState([])
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [view, setView] = useState('list')
  const [editing, setEditing] = useState(null)        // form state for new/edit
  const [scoring, setScoring] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const [busy, setBusy] = useState(false)

  const update = (next) => setPick((p) => { const n = { ...p, ...next }; try { localStorage.setItem(PICK_KEY, JSON.stringify(n)) } catch { /* private mode */ } return n })

  useEffect(() => {
    getJSON('/api/portal/assess/context').then((c) => {
      setCtx(c)
      setPick((p) => {
        if (p.subject && p.classId) return p
        const first = c.recent.find((r) => r.classId === c.classTeacherOf) || c.recent[0]
        return first ? { ...p, subject: first.subject, form: first.class.yearGroup, classId: first.classId } : { ...p, subject: p.subject || c.defaultSubject || '', form: p.form || 'SHS 1' }
      })
    }).catch((e) => { notify('error', e.message); setCtx({ recent: [] }) })
  }, [notify])

  // Classes in the chosen form that take the subject.
  useEffect(() => {
    if (!curriculum || !pick.subject) { setClasses([]); return }
    const ok = new Set(programsTaking(curriculum, pick.subject))
    let live = true
    getJSON(`/api/syllabus/classes?form=${encodeURIComponent(pick.form || 'SHS 1')}`)
      .then((list) => live && setClasses(list.filter((c) => ok.has(c.department))))
      .catch(() => {})
    return () => { live = false }
  }, [curriculum, pick.subject, pick.form])

  const load = useCallback(() => {
    if (!pick.subject || !pick.classId) { setData(null); return }
    setLoading(true)
    const q = new URLSearchParams({ classId: pick.classId, subject: pick.subject })
    if (pick.term) q.set('term', pick.term)
    getJSON(`/api/portal/assess?${q}`)
      .then(setData)
      .catch((e) => { notify('error', e.message); setData(null) })
      .finally(() => setLoading(false))
  }, [pick.subject, pick.classId, pick.term, notify])
  useEffect(() => { load() }, [load])

  const replace = (a) => setData((d) => d && { ...d, assessments: d.assessments.map((x) => (x._id === a._id ? a : x)) })

  const saveDetails = async (f) => {
    setBusy(true)
    try {
      const body = { ...f, classId: pick.classId, subject: pick.subject }
      if (f._id) {
        replace(await sendJSON(`/api/portal/assess/${f._id}`, 'PUT', body))
        notify('success', `${f.name} updated`)
        setEditing(null)
      } else {
        const created = await sendJSON('/api/portal/assess', 'POST', body)
        setData((d) => d && { ...d, assessments: [created, ...d.assessments] })
        setEditing(null)
        setScoring(created)   // straight into score entry
      }
    } catch (e) { notify('error', e.message) } finally { setBusy(false) }
  }

  const remove = async () => {
    setBusy(true)
    try {
      await sendJSON(`/api/portal/assess/${confirm._id}`, 'DELETE', {})
      setData((d) => d && { ...d, assessments: d.assessments.filter((x) => x._id !== confirm._id) })
      notify('success', `${confirm.name} deleted`)
      setConfirm(null)
    } catch (e) { notify('error', e.message) } finally { setBusy(false) }
  }

  const overview = useMemo(() => {
    if (!data) return null
    const pcts = data.assessments.flatMap((a) => a.scores.filter((s) => !s.absent && s.score != null).map((s) => pctOf(s.score, a.maxScore)))
    const missing = data.assessments.reduce((n, a) => n + Math.max(0, data.students.length - a.scores.length), 0)
    return { avg: pcts.length ? Math.round(pcts.reduce((n, v) => n + v, 0) / pcts.length) : null, missing }
  }, [data])

  if (!curriculum || !ctx) return <div className="tea-part-content"><Loading variant="cards" count={3} /></div>

  return (
    <div className="tea-part-content tas">
      <Notice notice={notice} onClose={clearNotice} />

      {ctx.recent.length > 0 && (
        <div className="tas-recent" role="group" aria-label="Your classes">
          {ctx.recent.map((r) => {
            const on = r.classId === pick.classId && r.subject === pick.subject
            return (
              <button key={`${r.classId}|${r.subject}`} type="button" className={`tas-recent__chip${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => update({ subject: r.subject, form: r.class.yearGroup, classId: r.classId })}>
                <strong>{r.class.name}</strong><small>{r.subject}</small>
              </button>
            )
          })}
        </div>
      )}

      <div className="tas-picker">
        <label><span>Subject</span>
          <select value={pick.subject || ''} onChange={(e) => update({ subject: e.target.value, classId: '' })}>
            <option value="">Choose a subject</option>
            <optgroup label="Core">{curriculum.core.map((s) => <option key={s}>{s}</option>)}</optgroup>
            <optgroup label="Electives">{allSubjects(curriculum).filter((s) => !curriculum.core.includes(s)).sort().map((s) => <option key={s}>{s}</option>)}</optgroup>
          </select>
        </label>
        <label><span>Form</span>
          <select value={pick.form || 'SHS 1'} onChange={(e) => update({ form: e.target.value, classId: '' })}>
            {curriculum.forms.map((f) => <option key={f}>{f}</option>)}
          </select>
        </label>
        <label><span>Class</span>
          <select value={pick.classId || ''} onChange={(e) => update({ classId: e.target.value })} disabled={!pick.subject}>
            <option value="">{pick.subject ? 'Choose a class' : 'Choose a subject first'}</option>
            {classes.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
          </select>
        </label>
        <label><span>Term</span>
          <select value={pick.term || ''} onChange={(e) => update({ term: e.target.value })}>
            <option value="">Whole year</option><option>Term 1</option><option>Term 2</option><option>Term 3</option>
          </select>
        </label>
      </div>

      {!pick.classId ? (
        <Empty icon={FiClipboard} text="Choose the subject and class you want to assess." />
      ) : loading && !data ? <Loading variant="cards" count={3} /> : !data ? null : (
        <>
          <Stats items={[
            { label: 'Assessments', value: data.assessments.length },
            { label: 'Students', value: data.students.length },
            { label: 'Class average', value: overview.avg != null ? `${overview.avg}%` : '—', tone: 'success' },
            { label: 'Scores not entered', value: overview.missing, tone: overview.missing ? 'warning' : undefined },
          ]} />

          <div className="tas-bar">
            <Tabs tabs={[{ id: 'list', label: 'Assessments', icon: FiList }, { id: 'gradebook', label: 'Gradebook', icon: FiGrid }]} value={view} onChange={setView} />
            <span className="ak-spacer" />
            <Button onClick={() => setEditing({ name: '', type: 'exercise', customType: '', maxScore: 20, date: today(), term: pick.term || ctx.term, notes: '' })} disabled={!data.students.length}><FiPlus /> New assessment</Button>
          </div>

          {!data.students.length ? (
            <Empty icon={FiUsers} text={`${data.class.name} has no students on record yet.`} />
          ) : view === 'gradebook' ? <Gradebook data={data} /> : !data.assessments.length ? (
            <Empty icon={FiClipboard} text={`No ${data.subject} assessments for ${data.class.name}${pick.term ? ` in ${pick.term}` : ' this year'} yet.`} action={<Button onClick={() => setEditing({ name: '', type: 'exercise', customType: '', maxScore: 20, date: today(), term: pick.term || ctx.term, notes: '' })}><FiPlus /> New assessment</Button>} />
          ) : (
            <ul className="tas-list">
              {data.assessments.map((a) => {
                const st = summarise(a.scores.filter((s) => !s.absent && s.score != null).map((s) => s.score), a.maxScore)
                const entered = a.scores.length
                const done = entered >= data.students.length
                return (
                  <li key={a._id} className={`tas-item is-${a.type}`}>
                    <button type="button" className="tas-item__main" onClick={() => setScoring(a)}>
                      <span className="tas-item__type">{a.type === 'custom' ? a.customType : TYPE_LABEL[a.type]}</span>
                      <strong>{a.name}</strong>
                      <small>
                        {fmt(a.date)} · out of {a.maxScore}{a.term ? ` · ${a.term}` : ''}{!a.mine && a.createdByName ? ` · ${a.createdByName}` : ''}
                      </small>
                      <span className="tas-item__progress">
                        <span className="trk-bar"><span style={{ width: `${Math.round((entered / data.students.length) * 100)}%` }} /></span>
                        <em>{done ? <><FiCheck aria-hidden="true" /> All scored</> : `${entered}/${data.students.length} entered`}</em>
                      </span>
                    </button>
                    <div className="tas-item__side">
                      <span className="tas-item__avg" title="Class average">{st.count ? <><b>{st.avgPct}%</b><small>avg</small></> : <small>No scores</small>}</span>
                      <div className="tas-item__actions">
                        <Button size="sm" onClick={() => setScoring(a)}>{a.canEdit ? (done ? 'Edit scores' : 'Enter scores') : 'View'}</Button>
                        {a.canEdit && <Button size="sm" variant="ghost" onClick={() => setEditing({ ...a, date: a.date ? a.date.slice(0, 10) : today() })} aria-label={`Edit ${a.name}`}><FiEdit2 /></Button>}
                        {a.canEdit && <Button size="sm" variant="danger-ghost" onClick={() => setConfirm(a)} aria-label={`Delete ${a.name}`}><FiTrash2 /></Button>}
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}

      {editing && <AssessmentForm initial={editing} term={pick.term || ctx.term} busy={busy} onClose={() => setEditing(null)} onSave={saveDetails} />}
      {scoring && data && <ScoreSheet assessment={scoring} students={data.students} notify={notify} onSaved={replace} onClose={() => setScoring(null)} />}
      {confirm && (
        <ConfirmDialog
          title="Delete this assessment?"
          message={`“${confirm.name}” and its ${confirm.scores.length} score${confirm.scores.length === 1 ? '' : 's'} will be removed. This can't be undone.`}
          confirmLabel="Delete"
          danger
          busy={busy}
          onConfirm={remove}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  )
}
