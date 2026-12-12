import React, { useCallback, useEffect, useState } from 'react'
import { FiCheck, FiX, FiInbox, FiFileText, FiImage, FiBell } from 'react-icons/fi'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Button, Pill, Toolbar, Tabs, Empty, Modal, Field, Loading } from '../../../components/admin/AdminKit'
import { mediaUrl, formatDate } from '../../../components/admin/adminUtils'
import { sanitizeHtml } from '../../../components/syllabus/sanitize'
import '../../../styles/components/SyllabusShared.css' // .sv-note callout

const STATES = [
  { id: 'pending', label: 'Waiting for review' },
  { id: 'rejected', label: 'Changes requested' },
  { id: 'approved', label: 'Approved' },
]

const NOTE_SUGGESTIONS = [
  'Please use a clearer, higher-resolution photo.',
  'Please add a short description of the event.',
  'Check spelling and names before resubmitting.',
  'Make sure everyone pictured has agreed to be shown.',
]

const KIND = {
  posts:         { label: 'Page post',     where: 'Page',          Icon: FiFileText },
  gallery:       { label: 'Gallery photo', where: 'Gallery',       Icon: FiImage },
  announcements: { label: 'Announcement',  where: 'Announcements', Icon: FiBell },
}
const kindOf = (s) => KIND[s.kind] || KIND.posts
const AUDIENCE = { all: 'Everyone', students: 'Students', teachers: 'Teachers', parents: 'Parents', admins: 'Staff offices' }

// Who sent it: "Ama Owusu", "Kofi Mensah · Student · SHS 2 · Aggrey"
const isStudentSub = (s) => s.submission?.fromKind === 'student'
const senderOf = (s) => s.submission?.teacherName || (isStudentSub(s) ? 'A student' : 'Teacher')
const senderLine = (s) => [senderOf(s), isStudentSub(s) && 'Student', s.submission?.studentClass].filter(Boolean).join(' · ')

const imageOf = (s) => mediaUrl(
  s.kind === 'posts' ? s.coverImage
    : s.kind === 'announcements' ? (s.attachments || []).find((a) => a?.type === 'image' && a.url)?.url
      : s.src)

export default function SubmissionsTab({ notify, onPending }) {
  const { apiFetch } = useAdminAuth()
  const [state, setState] = useState('pending')
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    apiFetch(`/api/admin/media/submissions?state=${state}`)
      .then((d) => { setItems(d.items || []); onPending?.(d.pending || 0) })
      .catch((e) => notify('error', e.message))
      .finally(() => setLoading(false))
  }, [apiFetch, notify, state, onPending])
  useEffect(load, [load])

  const review = async (decision) => {
    if (decision === 'rejected' && !note.trim()) return notify('error', 'Write a note telling the sender what to change')
    setBusy(true)
    try {
      await apiFetch(`/api/admin/media/submissions/${open.kind}/${open._id}/review`, { method: 'POST', body: JSON.stringify({ decision, note }) })
      notify('success', decision === 'approved'
        ? `Published on ${kindOf(open).where}`
        : 'Sent back with your note')
      setOpen(null)
      load()
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  return (
    <section className="ak-panel">
      <Toolbar><Tabs tabs={STATES} value={state} onChange={setState} /></Toolbar>

      {loading ? <Loading variant="cards" /> : !items.length ? (
        <Empty icon={FiInbox} text={state === 'pending' ? 'Nothing waiting for review' : 'Nothing here'} />
      ) : (
        <div className="ak-card-grid">
          {items.map((s) => (
            <article key={s._id} className="ak-card">
              <div className="ak-card__media">
                {imageOf(s) ? <img src={imageOf(s)} alt="" loading="lazy" /> : null}
                <Pill tone="accent">{isStudentSub(s) ? 'Student request' : kindOf(s).label}</Pill>
              </div>
              <div className="ak-card__body">
                <strong title={s.title}>{s.title}</strong>
                <span>{senderLine(s)} · {formatDate(s.submission?.submittedAt)}</span>
                {s.submission?.reviewNote && <span title={s.submission.reviewNote}>Note: {s.submission.reviewNote}</span>}
              </div>
              <div className="ak-card__actions">
                <Button size="sm" variant={state === 'pending' ? 'primary' : 'ghost'} onClick={() => { setOpen(s); setNote('') }}>
                  {state === 'pending' ? 'Review' : 'View'}
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}

      {open && (
        <Modal
          title={open.title}
          subtitle={`${isStudentSub(open) ? 'Announcement request' : kindOf(open).label} from ${senderLine(open)} · ${formatDate(open.submission?.submittedAt)}`}
          width={720}
          onClose={() => !busy && setOpen(null)}
          footer={open.submission?.state === 'pending' ? (
            <>
              <Button variant="danger-ghost" onClick={() => review('rejected')} disabled={busy}><FiX /> Request changes</Button>
              <Button variant="success" onClick={() => review('approved')} disabled={busy}><FiCheck /> {busy ? 'Saving…' : 'Approve & publish'}</Button>
            </>
          ) : null}
        >
          {imageOf(open) && <img src={imageOf(open)} alt="" style={{ width: '100%', maxHeight: 420, objectFit: 'contain', borderRadius: 'var(--radius-md)', background: 'var(--background-hover)' }} />}
          <div className="ak-toolbar">
            {React.createElement(kindOf(open).Icon)}
            {open.kind === 'announcements' && <Pill tone={open.priority === 'high' ? 'danger' : undefined}>{open.priority || 'medium'} priority</Pill>}
            {open.kind === 'announcements' && (open.audience || []).map((a) => <Pill key={a}>{AUDIENCE[a] || a}</Pill>)}
            {open.category && <Pill>{open.category}</Pill>}
            {open.location && <Pill>{open.location}</Pill>}
            {(open.tags || []).map((t) => <Pill key={t}>#{t}</Pill>)}
          </div>
          {open.kind === 'announcements'
            ? <div className="ak-muted" style={{ lineHeight: 1.6 }} dangerouslySetInnerHTML={{ __html: sanitizeHtml(/<[a-z][\s\S]*>/i.test(open.content || '') ? open.content : String(open.content || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')) }} />
            : <p className="ak-muted" style={{ whiteSpace: 'pre-line' }}>{open.kind === 'posts' ? open.body : open.description || 'No description.'}</p>}
          {open.submission?.reviewNote && (
            <div className="sv-note is-info"><strong>Review note · {open.submission.reviewedBy} · {formatDate(open.submission.reviewedAt)}</strong>{open.submission.reviewNote}</div>
          )}
          {open.submission?.state === 'pending' && (
            <Field label="Note to the sender" hint="Required when requesting changes" wide>
              <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
              <div className="ak-toolbar" style={{ marginTop: '0.4rem' }}>
                {NOTE_SUGGESTIONS.map((r) => <Button key={r} size="sm" variant="ghost" onClick={() => setNote(r)}>{r}</Button>)}
              </div>
            </Field>
          )}
        </Modal>
      )}
    </section>
  )
}
