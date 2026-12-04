import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { FiCheck, FiX, FiEye, FiEyeOff, FiTrash2, FiBookOpen, FiPlus, FiEdit2, FiFileText } from 'react-icons/fi'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Button, Pill, Toolbar, SearchInput, DataTable, Modal, ConfirmDialog, Field, Tabs, Loading, Toggle, FormGrid } from '../../../components/admin/AdminKit'
import { formatDate } from '../../../components/admin/adminUtils'
import SyllabusView, { ProgressBar } from '../../../components/syllabus/SyllabusView'
import SyllabusEditor from '../../../components/syllabus/SyllabusEditor'
import { blankSyllabus, toEditable, toPayload } from '../../../components/syllabus/syllabusForm'
import { FORMS, TERMS, metaLine } from '../../../components/syllabus/syllabusMeta'

const VIEWS = [
  { id: 'pending', label: 'Waiting for review' },
  { id: 'published', label: 'Published' },
  { id: 'unpublished', label: 'Not published' },
  { id: 'all', label: 'All' },
]

const REJECT_SUGGESTIONS = [
  'Please add learning objectives for each week.',
  'The weekly plan does not cover the full term.',
  'Please align topics with the national curriculum for this form.',
  'Attach the scheme of work.',
]

function StatusPill({ s }) {
  if (s.draft?.state === 'pending') return <Pill tone="warning">{s.isPublished ? 'Update pending' : 'New · pending'}</Pill>
  if (s.draft?.state === 'rejected') return <Pill tone="danger">Changes requested</Pill>
  if (s.isPublished === false) return <Pill>{s.topics?.length ? 'Hidden' : 'Teacher draft'}</Pill>
  return <Pill tone="success">Published</Pill>
}

/** Teacher picker grouped by department. Value is a teacher _id or ''. */
function TeacherSelect({ teachers, value, onChange, subject }) {
  const groups = useMemo(() => {
    const by = {}
    for (const t of teachers) (by[t.department || 'Other'] ||= []).push(t)
    return Object.entries(by).sort(([a], [b]) => a.localeCompare(b))
  }, [teachers])
  // Teachers whose subject matches go first, so the likely pick is near the top.
  const matches = subject ? teachers.filter((t) => t.subject && t.subject.toLowerCase() === subject.trim().toLowerCase()) : []
  return (
    <select value={value || ''} onChange={(e) => onChange(e.target.value)} disabled={!teachers.length}>
      <option value="">{teachers.length ? 'Not assigned' : 'Loading teachers…'}</option>
      {matches.length > 0 && (
        <optgroup label={`Teaches ${subject}`}>
          {matches.map((t) => <option key={`m${t._id}`} value={t._id}>{t.name}{t.yearGroup ? ` · ${t.yearGroup}` : ''}</option>)}
        </optgroup>
      )}
      {groups.map(([dept, list]) => (
        <optgroup key={dept} label={dept}>
          {list.map((t) => <option key={t._id} value={t._id}>{t.name}{t.subject ? ` · ${t.subject}` : ''}</option>)}
        </optgroup>
      ))}
    </select>
  )
}

/**
 * Academics → Syllabi: review teacher submissions, and write or edit any
 * syllabus directly. intent ({ kind: 'new', prefill } | { kind: 'open', id })
 * lets the Coverage tab jump straight to an editor.
 */
export default function SyllabusManager({ notify, onPending, intent, onIntentDone, onShowNotes }) {
  const { apiFetch } = useAdminAuth()
  const [view, setView] = useState('pending')
  const [q, setQ] = useState('')
  const [form, setForm] = useState('')
  const [term, setTerm] = useState('')
  const [items, setItems] = useState([])
  const [pending, setPending] = useState(0)
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(null)          // syllabus being reviewed / viewed
  const [compare, setCompare] = useState('draft') // which version the modal shows
  const [note, setNote] = useState('')
  const [editing, setEditing] = useState(null)    // editor state, or null
  const [teachers, setTeachers] = useState([])
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(null)

  const load = useCallback(() => {
    setLoading(true)
    const params = new URLSearchParams({ view })
    if (q.trim()) params.set('q', q.trim())
    if (form) params.set('form', form)
    if (term) params.set('term', term)
    apiFetch(`/api/admin/academics/syllabus?${params}`)
      .then((d) => { setItems(d.items || []); setPending(d.pending || 0); onPending?.(d.pending || 0) })
      .catch((e) => notify('error', e.message))
      .finally(() => setLoading(false))
  }, [apiFetch, notify, view, q, form, term, onPending])

  useEffect(() => { const t = setTimeout(load, q ? 300 : 0); return () => clearTimeout(t) }, [load, q])

  const loadTeachers = useCallback(() => {
    if (teachers.length) return
    apiFetch('/api/admin/academics/syllabus/teachers').then((d) => setTeachers(d.teachers || [])).catch((e) => notify('error', e.message))
  }, [apiFetch, notify, teachers.length])

  const openItem = (s) => { setOpen(s); setNote(''); setCompare(s.draft ? 'draft' : 'live') }

  const startNew = useCallback((prefill = {}) => {
    loadTeachers()
    setEditing({ ...blankSyllabus(prefill), teacherId: '', publish: true })
  }, [loadTeachers])

  const startEdit = (s) => {
    loadTeachers()
    setOpen(null)
    setEditing({ ...toEditable(s), teacherId: s.teacherId || '', publish: s.isPublished !== false })
  }

  // Jumps from the Coverage tab.
  useEffect(() => {
    if (!intent) return
    if (intent.kind === 'new') startNew(intent.prefill)
    if (intent.kind === 'open') {
      apiFetch(`/api/admin/academics/syllabus?view=all&id=${intent.id}`)
        .then((d) => { if (d.items?.[0]) openItem(d.items[0]); else notify('error', 'That syllabus no longer exists') })
        .catch((e) => notify('error', e.message))
    }
    onIntentDone?.()
  }, [intent]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    const f = editing
    if (!f.subject.trim()) return notify('error', 'Enter the subject')
    const body = { ...toPayload(f), teacherId: f.teacherId || null, publish: f.publish }
    if (f.publish && !body.topics.length) return notify('error', 'Add at least one topic, or untick “Visible to students”')
    setBusy(true)
    try {
      const doc = f._id
        ? await apiFetch(`/api/admin/academics/syllabus/${f._id}`, { method: 'PUT', body: JSON.stringify(body) })
        : await apiFetch('/api/admin/academics/syllabus', { method: 'POST', body: JSON.stringify(body) })
      notify('success', `${doc.subject} ${f._id ? 'saved' : 'created'}${doc.isPublished ? ' and visible to students' : ''}`)
      setEditing(null)
      load()
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  const review = async (decision) => {
    if (decision === 'rejected' && !note.trim()) return notify('error', 'Write a note telling the teacher what to change')
    setBusy(true)
    try {
      await apiFetch(`/api/admin/academics/syllabus/${open._id}/review`, { method: 'POST', body: JSON.stringify({ decision, note }) })
      notify('success', decision === 'approved' ? `${open.subject} is now published` : 'Sent back to the teacher with your note')
      setOpen(null)
      load()
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  const setPublished = async (s, isPublished) => {
    try {
      await apiFetch(`/api/admin/academics/syllabus/${s._id}/publish`, { method: 'PATCH', body: JSON.stringify({ isPublished }) })
      notify('success', isPublished ? `${s.subject} is visible to students` : `${s.subject} taken off the public Syllabus page`)
      load()
    } catch (err) { notify('error', err.message) }
  }

  const remove = async () => {
    setBusy(true)
    try {
      await apiFetch(`/api/admin/academics/syllabus/${confirm._id}`, { method: 'DELETE' })
      notify('success', 'Syllabus deleted')
      setConfirm(null)
      setOpen(null)
      load()
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  const columns = [
    {
      key: 'subject', label: 'Syllabus', className: 'is-primary',
      render: (s) => (
        <div className="ak-thumb-cell"><div>
          <strong>{s.subject}</strong>
          <span>{s.form} · {s.term} · {s.academicYear} · {s.program}</span>
        </div></div>
      ),
    },
    { key: 'teacherName', label: 'Teacher', render: (s) => s.teacherName || '—' },
    { key: 'status', label: 'Status', render: (s) => <StatusPill s={s} /> },
    { key: 'progress', label: 'Progress', render: (s) => (s.topics?.length ? <ProgressBar topics={s.topics} compact /> : '—') },
    { key: 'date', label: view === 'pending' ? 'Submitted' : 'Updated', render: (s) => formatDate(view === 'pending' ? s.draft?.submittedAt : s.updatedAt) },
    {
      key: 'actions', label: 'Actions', className: 'is-right',
      render: (s) => (
        <div className="ak-row-actions" onClick={(e) => e.stopPropagation()}>
          {s.draft?.state === 'pending'
            ? <Button size="sm" onClick={() => openItem(s)}>Review</Button>
            : <Button size="sm" variant="ghost" onClick={() => startEdit(s)} aria-label={`Edit ${s.subject}`}><FiEdit2 /></Button>}
          {s.isPublished !== false
            ? <Button size="sm" variant="ghost" onClick={() => setPublished(s, false)} aria-label={`Unpublish ${s.subject}`}><FiEyeOff /></Button>
            : s.topics?.length > 0 && <Button size="sm" variant="ghost" onClick={() => setPublished(s, true)} aria-label={`Publish ${s.subject}`}><FiEye /></Button>}
          <Button size="sm" variant="danger-ghost" onClick={() => setConfirm(s)} aria-label={`Delete ${s.subject}`}><FiTrash2 /></Button>
        </div>
      ),
    },
  ]

  const isPending = open?.draft?.state === 'pending'
  const shown = open && (compare === 'draft' && open.draft ? open.draft : open)

  return (
    <section className="ak-panel">
      <Toolbar>
        <Tabs tabs={VIEWS.map((v) => (v.id === 'pending' ? { ...v, count: pending } : v))} value={view} onChange={setView} />
        <span className="ak-spacer" />
        <Button onClick={() => startNew()}><FiPlus /> New syllabus</Button>
      </Toolbar>
      <Toolbar>
        <SearchInput value={q} onChange={setQ} placeholder="Subject, teacher, programme…" />
        <select value={form} onChange={(e) => setForm(e.target.value)} aria-label="Form">
          <option value="">All forms</option>{FORMS.map((f) => <option key={f}>{f}</option>)}
        </select>
        <select value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Term">
          <option value="">All terms</option>{TERMS.map((t) => <option key={t}>{t}</option>)}
        </select>
      </Toolbar>

      {loading ? <Loading /> : (
        <DataTable
          columns={columns}
          rows={items}
          onRowClick={openItem}
          empty={view === 'pending' ? 'Nothing waiting for review' : 'No syllabi here'}
        />
      )}
      {!loading && !items.length && view === 'pending' && <p className="ak-muted" style={{ textAlign: 'center' }}><FiBookOpen /> Teachers submit syllabi from the Teacher Portal → Syllabus.</p>}

      {open && (
        <Modal
          title={open.subject}
          subtitle={`${metaLine(open)} — ${open.teacherName || 'No teacher assigned'}`}
          width={820}
          onClose={() => !busy && setOpen(null)}
          footer={isPending ? (
            <>
              <Button variant="danger-ghost" onClick={() => review('rejected')} disabled={busy}><FiX /> Request changes</Button>
              <Button variant="success" onClick={() => review('approved')} disabled={busy}><FiCheck /> {busy ? 'Saving…' : open.isPublished ? 'Approve update' : 'Approve & publish'}</Button>
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={() => setOpen(null)}>Close</Button>
              {onShowNotes && <Button variant="ghost" onClick={() => { const s = open; setOpen(null); onShowNotes(s) }}><FiFileText /> Lesson notes</Button>}
              <Button onClick={() => startEdit(open)}><FiEdit2 /> Edit</Button>
            </>
          )}
        >
          {open.draft && open.topics?.length > 0 && (
            <Tabs
              tabs={[{ id: 'draft', label: isPending ? 'Submitted changes' : 'Teacher draft' }, { id: 'live', label: open.isPublished ? 'Currently published' : 'Approved version' }]}
              value={compare}
              onChange={setCompare}
            />
          )}
          {open.draft && !isPending && compare === 'draft' && (
            <div className="sv-note is-info"><strong>Not submitted yet</strong>The teacher is still working on this draft. You'll be able to approve it once they submit it.</div>
          )}
          {open.lastReview?.note && (
            <div className="sv-note is-info"><strong>Last review · {open.lastReview.decision} by {open.lastReview.by} · {formatDate(open.lastReview.at)}</strong>{open.lastReview.note}</div>
          )}
          <SyllabusView overview={shown.overview} topics={shown.topics} attachments={shown.fileAttachments} />

          {isPending && (
            <Field label="Note to the teacher" hint="Required when requesting changes; optional when approving" wide>
              <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
              <div className="ak-toolbar" style={{ marginTop: '0.4rem' }}>
                {REJECT_SUGGESTIONS.map((r) => <Button key={r} size="sm" variant="ghost" onClick={() => setNote(r)}>{r}</Button>)}
              </div>
            </Field>
          )}
        </Modal>
      )}

      {editing && (
        <Modal
          title={editing._id ? `Edit ${editing.subject}` : 'New syllabus'}
          subtitle={editing._id ? 'Your changes go straight to the published version' : 'Written by Academics — no review step needed'}
          width={860}
          onClose={() => !busy && setEditing(null)}
          footer={(
            <>
              <Button variant="ghost" onClick={() => setEditing(null)} disabled={busy}>Cancel</Button>
              <Button onClick={save} disabled={busy}>{busy ? 'Saving…' : editing._id ? 'Save changes' : 'Create syllabus'}</Button>
            </>
          )}
        >
          {editing.draft && (
            <div className="sv-note is-info">
              <strong>{editing.draft.state === 'pending' ? 'A teacher update is waiting for review' : 'The teacher has unsubmitted changes'}</strong>
              You're editing the approved version. {editing.draft.state === 'pending' ? 'Approving their update later will replace these edits.' : 'Their draft stays separate.'}
            </div>
          )}
          <SyllabusEditor value={editing} onChange={setEditing} notify={notify}>
            <FormGrid>
              <Field label="Teacher" hint="They can tick off progress and propose changes from the Teacher Portal">
                <TeacherSelect teachers={teachers} value={editing.teacherId} subject={editing.subject} onChange={(v) => setEditing((f) => ({ ...f, teacherId: v }))} />
              </Field>
              <Field label="Visibility">
                <Toggle checked={editing.publish} onChange={(v) => setEditing((f) => ({ ...f, publish: v }))} label="Visible to students" />
              </Field>
            </FormGrid>
          </SyllabusEditor>
        </Modal>
      )}

      {confirm && (
        <ConfirmDialog
          title="Delete this syllabus?"
          message={`${confirm.subject} (${confirm.form}, ${confirm.term} ${confirm.academicYear}) will be removed for everyone, including the teacher's draft. To just hide it from students, unpublish it instead.`}
          confirmLabel="Delete"
          danger
          busy={busy}
          onConfirm={remove}
          onCancel={() => setConfirm(null)}
        />
      )}
    </section>
  )
}

