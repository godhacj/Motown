import React, { useEffect, useMemo, useState } from 'react'
import '../../styles/advanced/Syllabus.css'
import { FiEdit2, FiCheckCircle, FiCircle, FiChevronDown, FiUser, FiActivity } from 'react-icons/fi'
import { Button, Loading, Empty, Notice, Stats, Pill } from '../admin/AdminKit'
import { useNotice } from '../admin/adminUtils'
import useCurriculum, { getJSON, sendJSON } from './useCurriculum'
import { ProgressRing, ProgressBar } from './Progress'
import { subjectHue } from './syllabusMeta'

const when = (d) => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '')

/** Choose programme, form, class and the 4 electives, then save. */
function Setup({ curriculum, initial, onSaved, onCancel, notify }) {
  const [program, setProgram] = useState(initial.program || '')
  const [form, setForm] = useState(initial.form || 'SHS 1')
  const [classId, setClassId] = useState(initial.classId || '')
  const [electives, setElectives] = useState(initial.electives || [])
  const [classes, setClasses] = useState([])
  const [saving, setSaving] = useState(false)
  const need = curriculum.electiveCount
  const options = curriculum.programs.find((p) => p.name === program)?.electives || []

  useEffect(() => {
    if (!program) { setClasses([]); return }
    let live = true
    getJSON(`/api/syllabus/classes?program=${encodeURIComponent(program)}&form=${encodeURIComponent(form)}`)
      .then((list) => live && setClasses(list))
      .catch((e) => live && notify('error', e.message))
    return () => { live = false }
  }, [program, form, notify])

  const changeProgram = (p) => { setProgram(p); setClassId(''); setElectives([]) }
  const toggle = (s) => setElectives((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : prev.length >= need ? prev : [...prev, s]))

  const save = async () => {
    setSaving(true)
    try { onSaved(await sendJSON('/api/syllabus/tracking', 'PUT', { program, classId, electives })) }
    catch (e) { notify('error', e.message) } finally { setSaving(false) }
  }

  const ready = program && classId && electives.length === need

  return (
    <section className="trk-setup">
      <div className="trk-picker">
        <label>
          <span>Programme</span>
          <select value={program} onChange={(e) => changeProgram(e.target.value)}>
            <option value="">Choose your programme</option>
            {curriculum.programs.map((p) => <option key={p.name}>{p.name}</option>)}
          </select>
        </label>
        <label>
          <span>Form</span>
          <select value={form} onChange={(e) => { setForm(e.target.value); setClassId('') }}>
            {curriculum.forms.map((f) => <option key={f}>{f}</option>)}
          </select>
        </label>
        <label>
          <span>Class</span>
          <select value={classId} onChange={(e) => setClassId(e.target.value)} disabled={!program}>
            <option value="">{program ? 'Choose your class' : 'Choose a programme first'}</option>
            {classes.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
          </select>
        </label>
      </div>

      {program && (
        <div className="trk-choose">
          <div className="trk-choose__group">
            <h3>Core subjects</h3>
            <div className="trk-chips">
              {curriculum.core.map((s) => <span key={s} className="trk-chip is-locked"><FiCheckCircle aria-hidden="true" /> {s}</span>)}
            </div>
          </div>
          <div className="trk-choose__group">
            <h3>Your electives <em className={electives.length === need ? 'is-ok' : ''}>{electives.length}/{need}</em></h3>
            <div className="trk-chips">
              {options.map((s) => {
                const on = electives.includes(s)
                const full = !on && electives.length >= need
                return (
                  <button key={s} type="button" className={`trk-chip${on ? ' is-on' : ''}`} style={{ '--sv-hue': subjectHue(s) }} onClick={() => toggle(s)} disabled={full} aria-pressed={on}>
                    {on ? <FiCheckCircle aria-hidden="true" /> : <FiCircle aria-hidden="true" />} {s}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}

      <div className="trk-setup__actions">
        {onCancel && <Button variant="ghost" onClick={onCancel} disabled={saving}>Cancel</Button>}
        <Button onClick={save} disabled={!ready || saving}><FiActivity /> {saving ? 'Saving…' : 'Track completion'}</Button>
      </div>
    </section>
  )
}

/** One subject's progress; expands to the topic list. */
function SubjectProgress({ s }) {
  const [open, setOpen] = useState(false)
  return (
    <li className={`trk-subject${open ? ' is-open' : ''}`} style={{ '--sv-hue': subjectHue(s.subject) }}>
      <button type="button" className="trk-subject__head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <ProgressRing percent={s.percent} size={48} />
        <span className="trk-subject__text">
          <strong>{s.subject} {s.core && <Pill>Core</Pill>}</strong>
          <small>
            <FiUser aria-hidden="true" /> {s.teacherName || 'Not tracked by a teacher yet'}
            {s.updatedAt ? ` · updated ${when(s.updatedAt)}` : ''}
          </small>
          <ProgressBar percent={s.percent} />
        </span>
        <span className="trk-subject__count">{s.done}/{s.total}</span>
        <FiChevronDown className="trk-subject__chev" aria-hidden="true" />
      </button>
      {open && (
        !s.total ? <p className="trk-subject__empty">Topics for this subject haven't been added yet.</p> : (
          <ol className="trk-topics is-readonly">
            {s.topics.map((t, i) => (
              <li key={t._id}>
                <div className={`trk-topic${t.completed ? ' is-done' : ''}`}>
                  <span className="trk-topic__num">{i + 1}</span>
                  <span className="trk-topic__title">{t.title}</span>
                  {t.completed && t.at && <small>{when(t.at)}</small>}
                  {t.completed ? <FiCheckCircle className="trk-topic__tick" aria-label="Covered" /> : <FiCircle className="trk-topic__tick" aria-label="Not covered yet" />}
                </div>
              </li>
            ))}
          </ol>
        )
      )}
    </li>
  )
}

/**
 * Track Completion, student side. The first time, the student picks their
 * class and electives; after that the page loads their teachers' latest ticks.
 */
export default function TrackStudent() {
  const { curriculum, error: currError } = useCurriculum()
  const [notice, notify, clearNotice] = useNotice()
  const [data, setData] = useState(null)
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    getJSON('/api/syllabus/tracking').then(setData).catch((e) => { notify('error', e.message); setData({ profile: null, suggest: {}, subjects: [] }) })
  }, [notify])

  const totals = useMemo(() => {
    const list = data?.subjects || []
    const done = list.reduce((n, s) => n + s.done, 0)
    const total = list.reduce((n, s) => n + s.total, 0)
    return { pct: total ? Math.round((done / total) * 100) : 0, tracked: list.filter((s) => s.teacherName).length, count: list.length }
  }, [data])

  if (currError) return <Empty text={currError} />
  if (!curriculum || !data) return <Loading variant="cards" count={4} />

  const p = data.profile
  if (!p || editing) {
    const initial = p
      ? { program: p.program, form: p.class.yearGroup, classId: p.class._id, electives: p.electives }
      : { program: data.suggest?.program, form: data.suggest?.form }
    return (
      <div className="trk">
        <Notice notice={notice} onClose={clearNotice} />
        <Setup
          curriculum={curriculum}
          initial={initial}
          notify={notify}
          onCancel={p ? () => setEditing(false) : null}
          onSaved={(d) => { setData(d); setEditing(false); notify('success', 'Saved. Your teachers’ progress will show here every time you visit.') }}
        />
      </div>
    )
  }

  return (
    <div className="trk">
      <Notice notice={notice} onClose={clearNotice} />
      <div className="trk-profile">
        <span className="syl-term">{p.class.name} · {p.program} · {data.academicYear}</span>
        <span className="syl-bar__spacer" />
        <Button variant="ghost" size="sm" onClick={() => setEditing(true)}><FiEdit2 /> Change subjects or class</Button>
      </div>
      <Stats items={[
        { label: 'Overall completion', value: `${totals.pct}%`, tone: 'success' },
        { label: 'Subjects', value: totals.count },
        { label: 'Tracked by teachers', value: `${totals.tracked}/${totals.count}` },
      ]} />
      <ul className="trk-subjects">
        {data.subjects.map((s) => <SubjectProgress key={s.subject} s={s} />)}
      </ul>
    </div>
  )
}
