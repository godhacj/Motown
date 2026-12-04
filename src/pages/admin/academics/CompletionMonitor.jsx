import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { FiUser, FiAlertTriangle, FiRepeat } from 'react-icons/fi'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Toolbar, SearchInput, Stats, Loading, Empty, Pill, Button, Modal, Field } from '../../../components/admin/AdminKit'
import { formatDate } from '../../../components/admin/adminUtils'
import useCurriculum, { allSubjects } from '../../../components/syllabus/useCurriculum'
import { ProgressRing } from '../../../components/syllabus/Progress'
import { subjectHue } from '../../../components/syllabus/syllabusMeta'

const LOW = 50 // below this a class is flagged

/**
 * Academics → Completion: every teacher's Track Completion records this
 * school year, one row per class they track, grouped by teacher.
 */
export default function CompletionMonitor({ notify }) {
  const { apiFetch } = useAdminAuth()
  const { curriculum } = useCurriculum()
  const [program, setProgram] = useState('')
  const [form, setForm] = useState('')
  const [subject, setSubject] = useState('')
  const [q, setQ] = useState('')
  const [data, setData] = useState(null)
  const [reload, setReload] = useState(0)
  const [moving, setMoving] = useState(null)      // row being handed to another teacher
  const [teacherList, setTeacherList] = useState([])
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)

  const startMove = useCallback((r) => {
    setMoving(r); setTarget('')
    if (!teacherList.length) apiFetch('/api/admin/academics/syllabus/teachers').then((d) => setTeacherList(d.teachers || [])).catch((e) => notify('error', e.message))
  }, [apiFetch, notify, teacherList.length])

  const move = async () => {
    setBusy(true)
    try {
      const d = await apiFetch(`/api/admin/academics/curriculum/completion/${moving._id}`, { method: 'PATCH', body: JSON.stringify({ teacherId: target }) })
      notify('success', `${moving.class.name} ${moving.subject} is now tracked by ${d.teacherName}`)
      setMoving(null)
      setReload((n) => n + 1)
    } catch (e) { notify('error', e.message) } finally { setBusy(false) }
  }

  useEffect(() => {
    const params = new URLSearchParams()
    if (program) params.set('program', program)
    if (form) params.set('form', form)
    if (subject) params.set('subject', subject)
    if (q.trim()) params.set('q', q.trim())
    const t = setTimeout(() => {
      setData(null)
      apiFetch(`/api/admin/academics/curriculum/completion?${params}`)
        .then(setData)
        .catch((e) => { notify('error', e.message); setData({ rows: [] }) })
    }, q ? 300 : 0)
    return () => clearTimeout(t)
  }, [apiFetch, notify, program, form, subject, q, reload])

  const teachers = useMemo(() => {
    const by = new Map()
    for (const r of data?.rows || []) {
      const key = String(r.teacher)
      if (!by.has(key)) by.set(key, { id: key, name: r.teacherName || 'Unknown teacher', rows: [] })
      by.get(key).rows.push(r)
    }
    return [...by.values()].map((t) => ({ ...t, avg: Math.round(t.rows.reduce((n, r) => n + r.percent, 0) / t.rows.length) }))
  }, [data])

  const rows = data?.rows || []
  const avg = rows.length ? Math.round(rows.reduce((n, r) => n + r.percent, 0) / rows.length) : 0
  const low = rows.filter((r) => r.percent < LOW).length

  return (
    <section className="ak-panel">
      <Toolbar>
        <SearchInput value={q} onChange={setQ} placeholder="Teacher name…" />
        <select value={program} onChange={(e) => setProgram(e.target.value)} aria-label="Programme">
          <option value="">All programmes</option>{curriculum?.programs.map((p) => <option key={p.name}>{p.name}</option>)}
        </select>
        <select value={form} onChange={(e) => setForm(e.target.value)} aria-label="Form">
          <option value="">All forms</option><option>SHS 1</option><option>SHS 2</option><option>SHS 3</option>
        </select>
        <select value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject">
          <option value="">All subjects</option>{allSubjects(curriculum).map((s) => <option key={s}>{s}</option>)}
        </select>
        {data?.academicYear && <><span className="ak-spacer" /><Pill>{data.academicYear}</Pill></>}
      </Toolbar>

      <Stats items={[
        { label: 'Teachers tracking', value: teachers.length },
        { label: 'Classes tracked', value: rows.length },
        { label: 'Average completion', value: rows.length ? `${avg}%` : '—', tone: 'success' },
        { label: `Below ${LOW}%`, value: low, tone: low ? 'warning' : undefined },
      ]} />

      {!data ? <Loading variant="cards" count={3} /> : !teachers.length ? (
        <Empty icon={FiUser} text="No teacher has saved Track Completion progress for these filters yet." />
      ) : (
        <div className="acad-mon">
          {teachers.map((t) => (
            <article key={t.id} className="acad-mon__teacher">
              <header>
                <span className="acad-mon__avatar" aria-hidden="true">{t.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>
                <div>
                  <strong>{t.name}</strong>
                  <small>{t.rows.length} class{t.rows.length > 1 ? 'es' : ''} · average {t.avg}%</small>
                </div>
              </header>
              <ul>
                {t.rows.map((r) => (
                  <li key={r._id} style={{ '--sv-hue': subjectHue(r.subject) }}>
                    <ProgressRing percent={r.percent} size={40} />
                    <div className="acad-mon__row">
                      <strong>{r.class.name}</strong>
                      <small>{r.subject} · {r.done}/{r.total} topics{r.lastTicked ? ` · last ticked ${formatDate(r.lastTicked)}` : ''}</small>
                      <span className="trk-bar"><span style={{ width: `${r.percent}%` }} /></span>
                    </div>
                    {r.percent < LOW && <FiAlertTriangle className="acad-mon__flag" aria-label={`Below ${LOW}%`} />}
                    <Button size="sm" variant="ghost" onClick={() => startMove(r)} aria-label={`Reassign ${r.class.name} ${r.subject}`} title="Reassign to another teacher"><FiRepeat /></Button>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      )}

      {moving && (
        <Modal
          title="Reassign class"
          subtitle={`${moving.class.name} · ${moving.subject} · now ${moving.teacherName}`}
          width={520}
          onClose={() => !busy && setMoving(null)}
          footer={(
            <>
              <Button variant="ghost" onClick={() => setMoving(null)} disabled={busy}>Cancel</Button>
              <Button onClick={move} disabled={busy || !target}>{busy ? 'Saving…' : 'Reassign'}</Button>
            </>
          )}
        >
          <Field label="New teacher" hint={`The ${moving.done} ticked topic${moving.done === 1 ? '' : 's'} move with the class`} wide>
            <select value={target} onChange={(e) => setTarget(e.target.value)} disabled={!teacherList.length}>
              <option value="">{teacherList.length ? 'Choose a teacher' : 'Loading teachers…'}</option>
              {teacherList.filter((t) => String(t._id) !== String(moving.teacher)).map((t) => (
                <option key={t._id} value={t._id}>{t.name}{t.subject ? ` · ${t.subject}` : ''}{t.department ? ` · ${t.department}` : ''}</option>
              ))}
            </select>
          </Field>
        </Modal>
      )}
    </section>
  )
}
