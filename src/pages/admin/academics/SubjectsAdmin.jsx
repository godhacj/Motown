import React, { useCallback, useEffect, useRef, useState } from 'react'
import { FiPlus, FiTrash2, FiArrowUp, FiArrowDown, FiSave, FiEdit2, FiUploadCloud, FiExternalLink, FiList, FiLayers, FiClipboard } from 'react-icons/fi'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Button, Pill, Tabs, Loading, Empty, Modal, Field, FormGrid, ConfirmDialog } from '../../../components/admin/AdminKit'
import { formatDate } from '../../../components/admin/adminUtils'
import uploadMedia from '../../../components/uploadMedia'
import useCurriculum from '../../../components/syllabus/useCurriculum'
import { KINDS } from '../../../components/syllabus/placeholders'
import { subjectHue } from '../../../components/syllabus/syllabusMeta'

const KIND_ICON = { material: FiLayers, outline: FiList, assignment: FiClipboard }
const BLANK = { title: '', description: '', form: '', url: '', fileName: '', dueDate: '' }

/** Topic list for one subject + form, edited in place. */
function TopicsEditor({ subject, notify }) {
  const { apiFetch } = useAdminAuth()
  const [form, setForm] = useState('SHS 1')
  const [data, setData] = useState(null)
  const [rows, setRows] = useState([])
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    setData(null)
    apiFetch(`/api/admin/academics/curriculum/topics?subject=${encodeURIComponent(subject)}`)
      .then((d) => setData(d))
      .catch((e) => notify('error', e.message))
  }, [apiFetch, notify, subject])
  useEffect(() => { load() }, [load])
  useEffect(() => { if (data) setRows(data.forms[form].topics.map((t) => ({ _id: t._id, title: t.title }))) }, [data, form])

  const current = data?.forms[form]
  const sig = (list) => JSON.stringify(list.filter((t) => t.title.trim()).map((t) => [t._id || '', t.title.trim()]))
  const dirty = !!current && sig(rows) !== sig(current.topics)

  const set = (i, title) => setRows((r) => r.map((x, j) => (j === i ? { ...x, title } : x)))
  const move = (i, by) => setRows((r) => { const n = [...r]; const [x] = n.splice(i, 1); n.splice(i + by, 0, x); return n })
  const remove = (i) => setRows((r) => r.filter((_, j) => j !== i))

  const switchForm = (f) => {
    if (dirty && !window.confirm('Discard unsaved topic changes?')) return
    setForm(f)
  }

  const save = async () => {
    setBusy(true)
    try {
      await apiFetch('/api/admin/academics/curriculum/topics', { method: 'PUT', body: JSON.stringify({ subject, form, topics: rows }) })
      notify('success', `${subject} ${form} topics saved`)
      load()
    } catch (e) { notify('error', e.message) } finally { setBusy(false) }
  }

  return (
    <div className="acad-topics">
      <Tabs tabs={['SHS 1', 'SHS 2', 'SHS 3'].map((f) => ({ id: f, label: f, count: data?.forms[f].topics.length }))} value={form} onChange={switchForm} />
      {!data ? <Loading count={4} /> : (
        <>
          {current.isDemo && (
            <div className="sv-note is-info"><strong>Placeholder topics</strong>These are demo topics. Replace them with the real {form} topics and save.</div>
          )}
          <ol className="acad-topic-rows">
            {rows.map((r, i) => (
              <li key={r._id || `new-${i}`}>
                <span className="acad-topic-rows__num">{i + 1}</span>
                <input className="ak-input" value={r.title} onChange={(e) => set(i, e.target.value)} placeholder="Topic title" maxLength={200} aria-label={`Topic ${i + 1}`} />
                <Button size="sm" variant="ghost" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up"><FiArrowUp /></Button>
                <Button size="sm" variant="ghost" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label="Move down"><FiArrowDown /></Button>
                <Button size="sm" variant="danger-ghost" onClick={() => remove(i)} aria-label={`Remove topic ${i + 1}`}><FiTrash2 /></Button>
              </li>
            ))}
          </ol>
          <div className="ak-toolbar">
            <Button variant="ghost" onClick={() => setRows((r) => [...r, { title: '' }])}><FiPlus /> Add topic</Button>
            <span className="ak-spacer" />
            {current.updatedAt && <small className="ak-muted">Last saved {formatDate(current.updatedAt)}{current.updatedBy ? ` by ${current.updatedBy}` : ''}</small>}
            <Button onClick={save} disabled={busy || !dirty}><FiSave /> {busy ? 'Saving…' : 'Save topics'}</Button>
          </div>
          <p className="ak-muted acad-hint">Teachers' ticks stay attached to a topic when you rename or reorder it. Removing a topic removes its ticks from everyone's percentage.</p>
        </>
      )}
    </div>
  )
}

/** Materials, draft & outline, or general assignments for a subject. */
function ResourcesEditor({ subject, kind, notify }) {
  const { apiFetch } = useAdminAuth()
  const [items, setItems] = useState(null)
  const [editing, setEditing] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef(null)
  const label = KINDS.find((k) => k.id === kind)

  const load = useCallback(() => {
    setItems(null)
    apiFetch(`/api/admin/academics/curriculum/resources?subject=${encodeURIComponent(subject)}&kind=${kind}`)
      .then((d) => setItems(d.items || []))
      .catch((e) => notify('error', e.message))
  }, [apiFetch, notify, subject, kind])
  useEffect(() => { load() }, [load])

  const set = (k) => (e) => setEditing((f) => ({ ...f, [k]: e.target.value }))

  const upload = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploading(true)
    try {
      const { url } = await uploadMedia(file, 'syllabus')
      setEditing((f) => ({ ...f, url, fileName: file.name, title: f.title || file.name.replace(/\.[^.]+$/, '') }))
    } catch (err) { notify('error', err.message) } finally { setUploading(false) }
  }

  const save = async () => {
    const f = editing
    const body = { subject, kind, title: f.title, description: f.description, form: f.form, url: f.url, fileName: f.fileName, dueDate: f.dueDate || null }
    setBusy(true)
    try {
      await apiFetch(f._id ? `/api/admin/academics/curriculum/resources/${f._id}` : '/api/admin/academics/curriculum/resources', { method: f._id ? 'PUT' : 'POST', body: JSON.stringify(body) })
      notify('success', `${f.title} ${f._id ? 'updated' : 'added'}`)
      setEditing(null)
      load()
    } catch (e) { notify('error', e.message) } finally { setBusy(false) }
  }

  const remove = async () => {
    setBusy(true)
    try {
      await apiFetch(`/api/admin/academics/curriculum/resources/${confirm._id}`, { method: 'DELETE' })
      notify('success', `${confirm.title} removed`)
      setConfirm(null)
      load()
    } catch (e) { notify('error', e.message) } finally { setBusy(false) }
  }

  const Icon = KIND_ICON[kind]

  return (
    <div className="acad-res">
      <div className="ak-toolbar">
        <span className="ak-spacer" />
        <Button onClick={() => setEditing({ ...BLANK })}><FiPlus /> Add {kind === 'assignment' ? 'assignment' : kind === 'outline' ? 'draft or outline' : 'material'}</Button>
      </div>
      {!items ? <Loading count={3} /> : !items.length ? (
        <Empty icon={Icon} text={`${label.empty}. Students see placeholders until you add one.`} />
      ) : (
        <ul className="acad-res__list">
          {items.map((r) => (
            <li key={r._id}>
              <span className="acad-res__icon" aria-hidden="true"><Icon /></span>
              <div className="acad-res__text">
                <strong>{r.title}</strong>
                {r.description && <span>{r.description}</span>}
                <small>{[r.form || 'All forms', r.dueDate && `Due ${formatDate(r.dueDate)}`, `Added ${formatDate(r.createdAt)}`, r.createdBy].filter(Boolean).join(' · ')}</small>
              </div>
              <div className="ak-row-actions">
                {r.url && <a className="ak-btn is-ghost is-sm" href={r.url} target="_blank" rel="noreferrer" aria-label={`Open ${r.title}`}><FiExternalLink /></a>}
                <Button size="sm" variant="ghost" onClick={() => setEditing({ ...BLANK, ...r, form: r.form || '', dueDate: r.dueDate ? r.dueDate.slice(0, 10) : '' })} aria-label={`Edit ${r.title}`}><FiEdit2 /></Button>
                <Button size="sm" variant="danger-ghost" onClick={() => setConfirm(r)} aria-label={`Delete ${r.title}`}><FiTrash2 /></Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <Modal
          title={editing._id ? `Edit ${editing.title}` : `New: ${label.label.toLowerCase()}`}
          subtitle={subject}
          width={620}
          onClose={() => !busy && setEditing(null)}
          footer={(
            <>
              <Button variant="ghost" onClick={() => setEditing(null)} disabled={busy}>Cancel</Button>
              <Button onClick={save} disabled={busy || uploading || !editing.title.trim()}>{busy ? 'Saving…' : 'Save'}</Button>
            </>
          )}
        >
          <FormGrid>
            <Field label="Title" wide><input className="ak-input" value={editing.title} onChange={set('title')} maxLength={160} /></Field>
            <Field label="Form">
              <select value={editing.form} onChange={set('form')}>
                <option value="">All forms</option><option>SHS 1</option><option>SHS 2</option><option>SHS 3</option>
              </select>
            </Field>
            {kind === 'assignment' && <Field label="Due date"><input className="ak-input" type="date" value={editing.dueDate} onChange={set('dueDate')} /></Field>}
            <Field label="Description" wide><textarea rows={3} value={editing.description} onChange={set('description')} maxLength={2000} /></Field>
            <Field label="File or link" hint="Upload a PDF or image, or paste a link (Google Drive, YouTube…)" wide>
              <div className="acad-file">
                <input className="ak-input" value={editing.url} onChange={(e) => setEditing((f) => ({ ...f, url: e.target.value, fileName: '' }))} placeholder="https://…" />
                <input ref={fileRef} type="file" accept="application/pdf,image/*" hidden onChange={upload} />
                <Button variant="ghost" onClick={() => fileRef.current?.click()} disabled={uploading}><FiUploadCloud /> {uploading ? 'Uploading…' : 'Upload'}</Button>
              </div>
              {editing.fileName && <small className="ak-muted">Uploaded: {editing.fileName}</small>}
            </Field>
          </FormGrid>
        </Modal>
      )}

      {confirm && (
        <ConfirmDialog
          title="Remove this item?"
          message={`“${confirm.title}” will no longer show on the Syllabus page.`}
          confirmLabel="Remove"
          danger
          busy={busy}
          onConfirm={remove}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  )
}

/**
 * Academics → Subjects: for each subject, the topic list teachers tick in
 * Track Completion, plus the materials, draft & outline and general
 * assignments students see on the Syllabus page.
 */
export default function SubjectsAdmin({ notify }) {
  const { curriculum, error } = useCurriculum()
  const [subject, setSubject] = useState('')
  const [tab, setTab] = useState('topics')

  useEffect(() => { if (curriculum && !subject) setSubject(curriculum.core[0]) }, [curriculum, subject])

  if (error) return <Empty text={error} />
  if (!curriculum || !subject) return <Loading />

  const electives = [...new Set(curriculum.programs.flatMap((p) => p.electives))].sort()
  const takenBy = curriculum.core.includes(subject) ? 'Every programme' : curriculum.programs.filter((p) => p.electives.includes(subject)).map((p) => p.name).join(', ')

  return (
    <section className="ak-panel acad-subjects">
      <aside className="acad-subjects__list" aria-label="Subjects">
        {[['Core', curriculum.core], ['Electives', electives]].map(([group, list]) => (
          <div key={group}>
            <h3>{group}</h3>
            {list.map((s) => (
              <button key={s} type="button" className={`acad-subjects__item${s === subject ? ' is-active' : ''}`} style={{ '--sv-hue': subjectHue(s) }} onClick={() => setSubject(s)}>
                <i aria-hidden="true" /> {s}
              </button>
            ))}
          </div>
        ))}
      </aside>
      <div className="acad-subjects__main">
        <div className="acad-subjects__head">
          <strong>{subject}</strong>
          <Pill>{takenBy}</Pill>
        </div>
        <Tabs
          tabs={[{ id: 'topics', label: 'Topics', icon: FiList }, ...KINDS.map((k) => ({ id: k.id, label: k.label, icon: KIND_ICON[k.id] }))]}
          value={tab}
          onChange={setTab}
        />
        {tab === 'topics'
          ? <TopicsEditor key={subject} subject={subject} notify={notify} />
          : <ResourcesEditor key={`${subject}|${tab}`} subject={subject} kind={tab} notify={notify} />}
      </div>
    </section>
  )
}
