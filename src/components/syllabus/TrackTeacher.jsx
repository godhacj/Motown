import React, { useCallback, useEffect, useMemo, useState } from 'react'
import '../../styles/advanced/Syllabus.css'
import { FiCheck, FiSave, FiRotateCcw, FiLock, FiCheckCircle, FiCircle } from 'react-icons/fi'
import { Button, Loading, Empty, Notice } from '../admin/AdminKit'
import { useNotice } from '../admin/adminUtils'
import useCurriculum, { allSubjects, programsTaking, getJSON, sendJSON } from './useCurriculum'
import { ProgressRing } from './Progress'
import { subjectHue } from './syllabusMeta'

const when = (d) => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '')

/**
 * Track Completion, teacher side: pick a subject and a class, tick the topics
 * covered, save. Each class keeps its own record and percentage.
 */
export default function TrackTeacher() {
  const { curriculum, error: currError } = useCurriculum()
  const [notice, notify, clearNotice] = useNotice()
  const [summary, setSummary] = useState(null)
  const [subject, setSubject] = useState('')
  const [form, setForm] = useState('SHS 1')
  const [classes, setClasses] = useState([])
  const [classId, setClassId] = useState('')
  const [sheet, setSheet] = useState(null)
  const [checked, setChecked] = useState(new Set())
  const [loadingSheet, setLoadingSheet] = useState(false)
  const [saving, setSaving] = useState(false)

  const loadSummary = useCallback(() => getJSON('/api/syllabus/teach')
    .then((d) => { setSummary(d); setSubject((s) => s || d.defaultSubject || '') })
    .catch((e) => { setSummary({ classes: [] }); notify('error', e.message) }), [notify])
  useEffect(() => { loadSummary() }, [loadSummary])

  // Classes in the chosen form whose programme takes the subject.
  useEffect(() => {
    if (!curriculum || !subject) { setClasses([]); return }
    const programs = new Set(programsTaking(curriculum, subject))
    let live = true
    getJSON(`/api/syllabus/classes?form=${encodeURIComponent(form)}`)
      .then((list) => live && setClasses(list.filter((c) => programs.has(c.department))))
      .catch((e) => live && notify('error', e.message))
    return () => { live = false }
  }, [curriculum, subject, form, notify])

  const savedIds = useMemo(() => new Set((sheet?.topics || []).filter((t) => t.completed).map((t) => t._id)), [sheet])
  const dirty = sheet && (savedIds.size !== checked.size || [...checked].some((id) => !savedIds.has(id)))

  const openSheet = useCallback(async (subj, cls) => {
    if (!subj || !cls) { setSheet(null); return }
    setLoadingSheet(true)
    try {
      const d = await getJSON(`/api/syllabus/teach/sheet?subject=${encodeURIComponent(subj)}&classId=${cls}`)
      setSheet(d)
      setChecked(new Set(d.topics.filter((t) => t.completed).map((t) => t._id)))
    } catch (e) { notify('error', e.message); setSheet(null) } finally { setLoadingSheet(false) }
  }, [notify])

  const confirmLeave = () => !dirty || window.confirm('You have unsaved ticks. Discard them?')

  const pick = (next) => {
    if (!confirmLeave()) return
    const s = next.subject ?? subject
    const f = next.form ?? form
    const c = next.classId !== undefined ? next.classId : (next.subject || next.form ? '' : classId)
    setSubject(s); setForm(f); setClassId(c)
    openSheet(s, c)
  }

  const jumpTo = (rec) => {
    if (!confirmLeave()) return
    setSubject(rec.subject); setForm(rec.class.yearGroup); setClassId(rec.class._id)
    openSheet(rec.subject, rec.class._id)
  }

  const toggle = (id) => setChecked((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })

  const save = async () => {
    setSaving(true)
    try {
      const d = await sendJSON('/api/syllabus/teach/sheet', 'PUT', { subject, classId, completed: [...checked] })
      setSheet(d)
      setChecked(new Set(d.topics.filter((t) => t.completed).map((t) => t._id)))
      notify('success', `Saved. ${d.class.name} is ${d.percent}% through ${subject}.`)
      loadSummary()
    } catch (e) { notify('error', e.message) } finally { setSaving(false) }
  }

  if (currError) return <Empty text={currError} />
  if (!curriculum || !summary) return <Loading variant="cards" count={3} />

  const total = sheet?.total || 0
  const livePct = total ? Math.round((checked.size / total) * 100) : 0
  const readOnly = !!sheet?.owner

  return (
    <div className="trk" style={{ '--sv-hue': subjectHue(subject) }}>
      <Notice notice={notice} onClose={clearNotice} />

      {summary.classes.length > 0 && (
        <section className="trk-section">
          <h2>Your classes · {summary.academicYear}</h2>
          <ul className="trk-mine">
            {summary.classes.map((r) => (
              <li key={r._id} style={{ '--sv-hue': subjectHue(r.subject) }}>
                <button
                  type="button"
                  className={`trk-mine__item${sheet && sheet.class._id === r.class._id && sheet.subject === r.subject ? ' is-active' : ''}`}
                  onClick={() => jumpTo(r)}
                >
                  <ProgressRing percent={r.percent} size={42} />
                  <span>
                    <strong>{r.class.name}</strong>
                    <small>{r.subject} · {r.done}/{r.total} topics</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="trk-picker">
        <label>
          <span>Subject</span>
          <select value={subject} onChange={(e) => pick({ subject: e.target.value })}>
            <option value="">Choose the subject you teach</option>
            <optgroup label="Core">{curriculum.core.map((s) => <option key={s}>{s}</option>)}</optgroup>
            <optgroup label="Electives">{allSubjects(curriculum).filter((s) => !curriculum.core.includes(s)).sort().map((s) => <option key={s}>{s}</option>)}</optgroup>
          </select>
        </label>
        <label>
          <span>Form</span>
          <select value={form} onChange={(e) => pick({ form: e.target.value })}>
            {curriculum.forms.map((f) => <option key={f}>{f}</option>)}
          </select>
        </label>
        <label>
          <span>Class</span>
          <select value={classId} onChange={(e) => pick({ classId: e.target.value })} disabled={!subject}>
            <option value="">{subject ? (classes.length ? 'Choose the class' : 'No classes take this subject') : 'Choose a subject first'}</option>
            {classes.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
          </select>
        </label>
      </section>

      {loadingSheet ? <Loading count={5} /> : !sheet ? (
        <Empty text={summary.classes.length ? 'Pick one of your classes above, or choose a subject and class to start tracking another.' : 'Choose the subject and class you teach to see its topics.'} />
      ) : (
        <section className="trk-sheet">
          <header className="trk-sheet__head">
            <ProgressRing percent={livePct} size={64} />
            <div className="trk-sheet__title">
              <strong>{sheet.subject}</strong>
              <span>{sheet.class.name} · {checked.size} of {total} topics covered</span>
              {sheet.updatedAt && !dirty && <small><FiCheck aria-hidden="true" /> Saved {when(sheet.updatedAt)}</small>}
              {dirty && <small className="is-dirty">Unsaved changes</small>}
            </div>
            {!readOnly && (
              <div className="trk-sheet__actions">
                {dirty && <Button variant="ghost" onClick={() => setChecked(new Set(savedIds))} disabled={saving}><FiRotateCcw /> Undo</Button>}
                <Button onClick={save} disabled={saving || !dirty}><FiSave /> {saving ? 'Saving…' : 'Save'}</Button>
              </div>
            )}
          </header>
          <div className="trk-bar" aria-hidden="true"><span style={{ width: `${livePct}%` }} /></div>

          {readOnly && (
            <div className="sv-note is-info"><strong><FiLock aria-hidden="true" /> Tracked by {sheet.owner}</strong>Another teacher is already tracking {sheet.subject} for {sheet.class.name}. If this class is now yours, ask Academics to reassign it.</div>
          )}

          {!total ? (
            <Empty text={`Academics hasn't added the ${sheet.class.yearGroup} topics for ${sheet.subject} yet.`} />
          ) : (
            <ol className="trk-topics">
              {sheet.topics.map((t, i) => {
                const on = checked.has(t._id)
                const Icon = on ? FiCheckCircle : FiCircle
                return (
                  <li key={t._id}>
                    <button type="button" className={`trk-topic${on ? ' is-done' : ''}`} onClick={() => toggle(t._id)} disabled={readOnly} aria-pressed={on}>
                      <span className="trk-topic__num">{i + 1}</span>
                      <span className="trk-topic__title">{t.title}</span>
                      {on && t.at && savedIds.has(t._id) && <small>{when(t.at)}</small>}
                      <Icon className="trk-topic__tick" aria-hidden="true" />
                    </button>
                  </li>
                )
              })}
            </ol>
          )}
        </section>
      )}
    </div>
  )
}
