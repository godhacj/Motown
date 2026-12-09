import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { FiEye, FiSend, FiRotateCcw, FiCalendar, FiMapPin, FiUser } from 'react-icons/fi'
import { useAdminAuth } from '../../contexts/AdminAuthContext'
import { Button, Pill, Stats, Toolbar, SearchInput, DataTable, Modal, Field, Tabs, Loading } from './AdminKit'
import { formatDate } from './adminUtils'

/*
 * Reports students and teachers send from Chat → Write Report.
 * The server decides which reports this account sees:
 *   house → incidents (housemasters: their own students only)
 *   academics → absences and feedback to teachers
 *   management → everything
 * Replying closes the report; the writer sees the reply in their Chat.
 */

const TYPES = ['Incident Report', 'Absence Report', 'Feedback to Teacher', 'General Report']
const STATUS = {
  pending: { label: 'New', tone: 'warning' },
  in_review: { label: 'In review', tone: 'accent' },
  reviewed: { label: 'Answered', tone: 'success' },
}
const LIMIT = 2000

const writer = (r) => (r.anonymous ? 'Anonymous' : r.submitterName || 'Unknown')
const dayRange = (a, b) => {
  const x = formatDate(a), y = formatDate(b || a)
  return x === y ? x : `${x} – ${y}`
}

export default function ReportsDesk({ notify, portal }) {
  const { apiFetch } = useAdminAuth()
  const [status, setStatus] = useState('pending')
  const [type, setType] = useState('')
  const [q, setQ] = useState('')
  const [reports, setReports] = useState([])
  const [counts, setCounts] = useState({ pending: 0, in_review: 0, reviewed: 0 })
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    const qs = new URLSearchParams()
    if (status !== 'all') qs.set('status', status)
    if (type) qs.set('type', type)
    apiFetch(`/api/reports/admin/list?${qs}`)
      .then((d) => { setReports(d.reports || []); setCounts(d.counts || {}) })
      .catch((e) => notify('error', e.message))
      .finally(() => setLoading(false))
  }, [apiFetch, notify, status, type])
  useEffect(load, [load])

  const visible = useMemo(() => {
    const n = q.trim().toLowerCase()
    if (!n) return reports
    return reports.filter((r) => [r.subject, r.body, writer(r), r.teacherName, r.location].join(' ').toLowerCase().includes(n))
  }, [reports, q])

  // Only offer the type filter when this account sees more than one type
  const typeChoices = portal === 'management' ? TYPES : portal === 'academics' ? ['Absence Report', 'Feedback to Teacher'] : []

  const openReport = (r) => { setOpen(r); setNote(r.reviewNote || '') }

  const update = async (body, done) => {
    setBusy(true)
    try {
      const r = await apiFetch(`/api/reports/admin/${open._id}`, { method: 'PATCH', body: JSON.stringify(body) })
      notify('success', done)
      setOpen(null)
      // Keep the list in step without a round trip when the row still belongs here
      setReports((cur) => (status === 'all' || r.status === status ? cur.map((x) => (x._id === r._id ? r : x)) : cur.filter((x) => x._id !== r._id)))
      setCounts((c) => ({ ...c, [open.status]: Math.max(0, (c[open.status] || 0) - 1), [r.status]: (c[r.status] || 0) + 1 }))
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  const columns = [
    { key: 'subject', label: 'Report', className: 'is-primary', render: (r) => <div className="ak-thumb-cell"><div><strong>{r.subject}</strong><span>{r.type}{r.teacherName ? ` · to ${r.teacherName}` : ''}</span></div></div> },
    { key: 'from', label: 'From', render: (r) => (r.anonymous ? <Pill>Anonymous</Pill> : <span>{writer(r)}{r.submitterRole ? <span className="ak-muted"> · {r.submitterRole}</span> : null}</span>) },
    { key: 'createdAt', label: 'Sent', render: (r) => formatDate(r.createdAt) },
    { key: 'status', label: 'Status', render: (r) => <Pill tone={STATUS[r.status]?.tone}>{STATUS[r.status]?.label || r.status}</Pill> },
  ]

  const trimmed = note.trim()
  const tooLong = trimmed.length > LIMIT

  return (
    <>
      <Stats items={[
        { label: 'New', value: counts.pending || 0, tone: 'warning' },
        { label: 'In review', value: counts.in_review || 0 },
        { label: 'Answered', value: counts.reviewed || 0, tone: 'success' },
      ]} />
      <section className="ak-panel">
        <Toolbar>
          <Tabs
            tabs={[
              { id: 'pending', label: `New${counts.pending ? ` (${counts.pending})` : ''}` },
              { id: 'in_review', label: 'In review' },
              { id: 'reviewed', label: 'Answered' },
              { id: 'all', label: 'All' },
            ]}
            value={status}
            onChange={setStatus}
          />
          <SearchInput value={q} onChange={setQ} placeholder="Subject, writer, teacher…" />
          {typeChoices.length > 0 && (
            <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Report type">
              <option value="">All types</option>{typeChoices.map((t) => <option key={t}>{t}</option>)}
            </select>
          )}
        </Toolbar>
        {loading ? <Loading /> : (
          <DataTable
            columns={columns}
            rows={visible}
            onRowClick={openReport}
            empty={reports.length ? 'No reports match' : status === 'pending' ? 'No new reports — all caught up' : 'No reports here'}
          />
        )}
      </section>

      {open && (
        <Modal
          title={open.subject}
          subtitle={`${open.type} · ${formatDate(open.createdAt)}`}
          width={620}
          onClose={() => !busy && setOpen(null)}
          footer={(
            <>
              {open.status === 'reviewed' ? (
                <Button variant="ghost" onClick={() => update({ status: 'in_review' }, 'Reopened')} disabled={busy}><FiRotateCcw /> Reopen</Button>
              ) : open.status === 'pending' ? (
                <Button variant="ghost" onClick={() => update({ status: 'in_review' }, 'Marked as in review — the writer can see you’ve picked it up')} disabled={busy}><FiEye /> Mark in review</Button>
              ) : null}
              <Button
                onClick={() => update({ status: 'reviewed', reviewNote: trimmed }, open.status === 'reviewed' ? 'Reply updated' : 'Reply sent — the report is answered')}
                disabled={busy || !trimmed || tooLong || (open.status === 'reviewed' && trimmed === (open.reviewNote || ''))}
              >
                <FiSend /> {busy ? 'Saving…' : open.status === 'reviewed' ? 'Update reply' : 'Send reply'}
              </Button>
            </>
          )}
        >
          <div className="ak-report-meta">
            <span><FiUser /> {open.anonymous ? 'Sent anonymously' : `${writer(open)}${open.submitterRole ? ` (${open.submitterRole})` : ''}`}</span>
            {open.teacherName && <span>About: <strong>{open.teacherName}</strong>{open.readByTeacherAt ? ' · seen by the teacher' : ''}</span>}
            {open.incidentDate && <span><FiCalendar /> {formatDate(open.incidentDate)}</span>}
            {open.location && <span><FiMapPin /> {open.location}</span>}
            {open.absenceFrom && <span><FiCalendar /> Away {dayRange(open.absenceFrom, open.absenceTo)}</span>}
          </div>
          <p className="ak-report-body">{open.body}</p>
          {open.status === 'reviewed' && open.reviewedAt && (
            <p className="ak-muted">Answered by {open.reviewerName || 'the office'} on {formatDate(open.reviewedAt)}.</p>
          )}
          <Field
            label="Reply to the writer"
            hint={tooLong ? `Too long — ${trimmed.length}/${LIMIT}` : open.anonymous ? 'They’ll read this in Chat. You can’t see who they are.' : 'They’ll read this in Chat → Write Report.'}
            wide
          >
            <textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What was done, or what happens next" />
          </Field>
        </Modal>
      )}
    </>
  )
}
