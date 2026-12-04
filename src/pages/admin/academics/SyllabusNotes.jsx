import React, { useCallback, useEffect, useState } from 'react'
import { FiEye, FiEyeOff, FiX } from 'react-icons/fi'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Button, Pill, Toolbar, SearchInput, DataTable, Modal, Field, Tabs, Loading } from '../../../components/admin/AdminKit'
import { formatDate } from '../../../components/admin/adminUtils'
import SafeHtml from '../../../components/syllabus/SafeHtml'
import { TERMS, metaLine } from '../../../components/syllabus/syllabusMeta'

const STATES = [
  { id: 'all', label: 'All' },
  { id: 'shown', label: 'On Syllabus page' },
  { id: 'hidden', label: 'Hidden' },
]

const HIDE_REASONS = [
  'Belongs to a different subject or form.',
  'Contains errors. Please revise and resubmit.',
  'Duplicate of another note.',
]

/**
 * Academics → Lesson notes: notes teachers publish to the Syllabus page.
 * Academics can read them and take any off the page (teachers editing the
 * note won't undo that). `syllabus` narrows the list to one course.
 */
export default function SyllabusNotes({ notify, syllabus, onClearSyllabus, onHiddenCount }) {
  const { apiFetch } = useAdminAuth()
  const [state, setState] = useState('all')
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  const [items, setItems] = useState([])
  const [hidden, setHidden] = useState(0)
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    const params = new URLSearchParams({ state })
    if (q.trim()) params.set('q', q.trim())
    if (term) params.set('term', term)
    if (syllabus?._id) params.set('syllabusId', syllabus._id)
    apiFetch(`/api/admin/academics/notes?${params}`)
      .then((d) => { setItems(d.items || []); setHidden(d.hidden || 0); onHiddenCount?.(d.hidden || 0) })
      .catch((e) => notify('error', e.message))
      .finally(() => setLoading(false))
  }, [apiFetch, notify, state, q, term, syllabus, onHiddenCount])

  useEffect(() => { const t = setTimeout(load, q ? 300 : 0); return () => clearTimeout(t) }, [load, q])

  const openNote = async (row) => {
    setOpen({ ...row, loading: true }); setReason('')
    try { setOpen(await apiFetch(`/api/admin/academics/notes/${row._id}`)) }
    catch (e) { notify('error', e.message); setOpen(null) }
  }

  const setHiddenState = async (n, hide) => {
    setBusy(true)
    try {
      const row = await apiFetch(`/api/admin/academics/notes/${n._id}`, { method: 'PATCH', body: JSON.stringify({ hidden: hide, note: reason }) })
      notify('success', hide ? `“${n.title}” taken off the Syllabus page` : `“${n.title}” is back on the Syllabus page`)
      if (open?._id === n._id) setOpen((o) => o && { ...o, hidden: row.hidden })
      load()
    } catch (e) { notify('error', e.message) } finally { setBusy(false) }
  }

  const columns = [
    {
      key: 'title', label: 'Note', className: 'is-primary',
      render: (n) => (
        <div className="ak-thumb-cell"><div>
          <strong>{n.title}</strong>
          <span>{[n.subject || 'No subject', n.className, n.term].filter(Boolean).join(' · ')}</span>
        </div></div>
      ),
    },
    { key: 'teacherName', label: 'Teacher', render: (n) => n.teacherName || '—' },
    { key: 'status', label: 'Status', render: (n) => (n.hidden ? <Pill tone="danger">Hidden</Pill> : <Pill tone="success">On Syllabus page</Pill>) },
    { key: 'updatedAt', label: 'Updated', render: (n) => formatDate(n.updatedAt) },
    {
      key: 'actions', label: 'Actions', className: 'is-right',
      render: (n) => (
        <div className="ak-row-actions" onClick={(e) => e.stopPropagation()}>
          {n.hidden
            ? <Button size="sm" variant="ghost" onClick={() => setHiddenState(n, false)} disabled={busy} aria-label={`Show ${n.title} on the Syllabus page`}><FiEye /></Button>
            : <Button size="sm" variant="ghost" onClick={() => setHiddenState(n, true)} disabled={busy} aria-label={`Hide ${n.title} from the Syllabus page`}><FiEyeOff /></Button>}
        </div>
      ),
    },
  ]

  return (
    <section className="ak-panel">
      <Toolbar>
        <Tabs tabs={STATES.map((s) => (s.id === 'hidden' ? { ...s, count: hidden } : s))} value={state} onChange={setState} />
      </Toolbar>
      <Toolbar>
        <SearchInput value={q} onChange={setQ} placeholder="Title, teacher or subject…" />
        <select value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Term">
          <option value="">All terms</option>{TERMS.map((t) => <option key={t}>{t}</option>)}
        </select>
        {syllabus && (
          <span className="acad-filter-chip">
            Under {syllabus.subject} · {metaLine(syllabus)}
            <button type="button" onClick={onClearSyllabus} aria-label="Show notes for every syllabus"><FiX /></button>
          </span>
        )}
      </Toolbar>

      {loading ? <Loading /> : (
        <DataTable
          columns={columns}
          rows={items}
          onRowClick={openNote}
          empty={syllabus ? 'No lesson notes match this syllabus' : state === 'hidden' ? 'No hidden notes' : 'Teachers haven’t shared any lesson notes to the Syllabus page yet'}
        />
      )}

      {open && (
        <Modal
          title={open.title}
          subtitle={[open.teacherName, open.subject, open.className, open.term, open.updatedAt && `Updated ${formatDate(open.updatedAt)}`].filter(Boolean).join(' · ')}
          width={760}
          onClose={() => !busy && setOpen(null)}
          footer={open.loading ? null : (
            <>
              <Button variant="ghost" onClick={() => setOpen(null)} disabled={busy}>Close</Button>
              {open.hidden
                ? <Button onClick={() => setHiddenState(open, false)} disabled={busy}><FiEye /> Show on Syllabus page</Button>
                : <Button variant="danger" onClick={() => setHiddenState(open, true)} disabled={busy}><FiEyeOff /> Hide from Syllabus page</Button>}
            </>
          )}
        >
          {open.loading ? <Loading /> : (
            <>
              {open.hidden && (
                <div className="sv-note">
                  <strong>Hidden by {open.hidden.by} · {formatDate(open.hidden.at)}</strong>
                  {open.hidden.note || 'No reason given.'}
                </div>
              )}
              {open.content ? <SafeHtml className="sv-rich" html={open.content} /> : <p className="ak-muted">This note has no text.</p>}
              {!open.hidden && (
                <Field label="Reason for hiding" hint="Optional. The teacher sees this in the Teacher Portal" wide>
                  <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
                  <div className="ak-toolbar" style={{ marginTop: '0.4rem' }}>
                    {HIDE_REASONS.map((r) => <Button key={r} size="sm" variant="ghost" onClick={() => setReason(r)}>{r}</Button>)}
                  </div>
                </Field>
              )}
            </>
          )}
        </Modal>
      )}
    </section>
  )
}
