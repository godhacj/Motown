import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { FiPlus, FiEdit2, FiSend, FiRotateCcw, FiTrash2, FiCheckSquare, FiBookOpen, FiAlertTriangle } from 'react-icons/fi'
import API from '../../config/api'
import { Button, Pill, Modal, ConfirmDialog, Notice, Empty, Loading, Tabs } from '../../components/admin/AdminKit'
import { useNotice, formatDate } from '../../components/admin/adminUtils'
import SyllabusView, { ProgressBar } from '../../components/syllabus/SyllabusView'
import SyllabusEditor from '../../components/syllabus/SyllabusEditor'
import { blankSyllabus, toEditable, toPayload } from '../../components/syllabus/syllabusForm'
import { FORMS, PROGRAMS, STATUS_META, progressOf, focusTopic, weekFor, isCurrent, termLabel, metaLine } from '../../components/syllabus/syllabusMeta'

async function call(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${API}/api/portal/syllabus${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`)
  return data
}

// Content the editor should open with: the draft if one exists, else the live version.
const workingCopy = (s) => s.draft || s

const FILTERS = [
  { id: 'current', label: 'This term' },
  { id: 'action', label: 'Needs action' },
  { id: 'all', label: 'All' },
]

export default function PartSyllabus({ profile }) {
  const teacherId = profile?.teacherId
  const [items, setItems] = useState([])
  const [term, setTerm] = useState(null)
  const [loading, setLoading] = useState(true)
  const [notice, notify, clearNotice] = useNotice()
  const [filter, setFilter] = useState('current')
  const [editing, setEditing] = useState(null)
  const [viewing, setViewing] = useState(null)
  const [confirm, setConfirm] = useState(null)   // { kind: 'submit'|'withdraw'|'discard', item }
  const [busy, setBusy] = useState(false)
  const [busyTopic, setBusyTopic] = useState(null)

  const load = useCallback(() => {
    if (!teacherId) return
    setLoading(true)
    call(`?teacherId=${teacherId}`)
      .then((d) => { setItems(d.items || []); setTerm(d.term || null) })
      .catch((e) => notify('error', e.message))
      .finally(() => setLoading(false))
  }, [teacherId, notify])
  useEffect(load, [load])

  const replace = (doc) => {
    setItems((list) => (list.some((x) => x._id === doc._id) ? list.map((x) => (x._id === doc._id ? doc : x)) : [doc, ...list]))
    setViewing((v) => (v && v._id === doc._id ? doc : v))
  }

  const needsAction = (s) => s.status === 'rejected' || progressOf(s.topics, weekFor(s, term)).behind
  const counts = useMemo(() => ({
    current: items.filter((s) => isCurrent(s, term)).length,
    action: items.filter(needsAction).length,
    rejected: items.filter((s) => s.status === 'rejected').length,
  }), [items, term]) // eslint-disable-line react-hooks/exhaustive-deps

  // Default to "All" when nothing is filed under the current term.
  useEffect(() => { if (!loading && filter === 'current' && !counts.current && items.length) setFilter('all') }, [loading]) // eslint-disable-line react-hooks/exhaustive-deps

  const shown = items.filter((s) => filter === 'all' || (filter === 'current' ? isCurrent(s, term) : needsAction(s)))

  // ── Editor ──
  const openNew = () => setEditing(blankSyllabus({
    subject: profile?.subject?.name || '',
    form: FORMS.includes(profile?.yearGroup) ? profile.yearGroup : 'SHS 1',
    ...(term ? { term: term.term, academicYear: term.academicYear } : {}),
    program: PROGRAMS.includes(profile?.department) ? profile.department : 'All',
  }))
  const openEdit = (s) => setEditing(toEditable(s, workingCopy(s)))

  const save = async (andSubmit) => {
    const f = editing
    if (!f.subject.trim()) return notify('error', 'Enter the subject')
    const body = { teacherId, ...toPayload(f, { details: !f.isPublished }) }
    if (andSubmit && !body.topics.length) return notify('error', 'Add at least one topic before submitting')
    setBusy(true)
    try {
      let doc = f._id ? await call(`/${f._id}`, { method: 'PATCH', body }) : await call('', { method: 'POST', body })
      if (andSubmit) doc = await call(`/${doc._id}/submit`, { method: 'POST', body: { teacherId } })
      replace(doc)
      setEditing(null)
      notify('success', andSubmit ? 'Sent to Academics for review' : 'Draft saved')
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  // ── Actions ──
  const runConfirm = async () => {
    const { kind, item } = confirm
    setBusy(true)
    try {
      if (kind === 'discard') {
        const res = await call(`/${item._id}?teacherId=${teacherId}`, { method: 'DELETE' })
        if (res.deleted) setItems((l) => l.filter((x) => x._id !== item._id))
        else replace(res)
        notify('success', res.deleted ? 'Syllabus deleted' : 'Draft changes discarded')
      } else {
        replace(await call(`/${item._id}/${kind}`, { method: 'POST', body: { teacherId } }))
        notify('success', kind === 'submit' ? 'Sent to Academics for review' : 'Withdrawn — you can edit it again')
      }
      setConfirm(null)
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  const toggleTopic = async (s, topic) => {
    setBusyTopic(topic._id)
    try { replace(await call(`/${s._id}/progress`, { method: 'PATCH', body: { teacherId, topicId: topic._id, completed: !topic.completed } })) }
    catch (err) { notify('error', err.message) }
    finally { setBusyTopic(null) }
  }

  if (!teacherId) return <Empty icon={FiBookOpen} text="Sign in as a teacher to manage your syllabi." />

  // Approved content (live topics) can be tracked even while it's hidden.
  const trackable = (s) => s.topics?.length > 0
  const canDiscard = (s) => s.status !== 'pending' && (s.draft || (!s.isPublished && !s.topics?.length))

  return (
    <div className="ak-panel" style={{ boxShadow: 'none' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0 }}>My syllabi</h2>
          <p className="ak-muted" style={{ margin: '0.2rem 0 0' }}>
            {term ? `${termLabel(term)}. ` : ''}Drafts go to Academics for review; published syllabi stay visible to students while you prepare changes.
          </p>
        </div>
        <Button onClick={openNew}><FiPlus /> New syllabus</Button>
      </div>
      <Notice notice={notice} onClose={clearNotice} />

      {counts.rejected > 0 && <div className="sv-note"><strong>Action needed</strong>Academics asked for changes on {counts.rejected} syllabus{counts.rejected > 1 ? 'es' : ''}.</div>}

      {items.length > 0 && (
        <Tabs tabs={FILTERS.map((t) => ({ ...t, count: t.id === 'all' ? items.length : counts[t.id] }))} value={filter} onChange={setFilter} />
      )}

      {loading ? <Loading variant="cards" /> : !items.length ? (
        <Empty icon={FiBookOpen} text="You haven't written a syllabus yet." action={<Button onClick={openNew}><FiPlus /> Start one</Button>} />
      ) : !shown.length ? (
        <Empty icon={FiBookOpen} text={filter === 'action' ? 'Nothing needs your attention.' : 'No syllabi for this term yet.'} action={filter === 'current' ? <Button onClick={openNew}><FiPlus /> Write one for this term</Button> : null} />
      ) : (
        <div className="sv-grid">
          {shown.map((s) => {
            const meta = STATUS_META[s.status] || STATUS_META.draft
            const week = weekFor(s, term)
            const { behind, expected, done } = progressOf(s.topics, week)
            const focus = isCurrent(s, term) && trackable(s) ? focusTopic(s.topics, week) : null
            return (
              <article key={s._id} className={`sv-card${behind ? ' is-behind' : ''}`}>
                <div className="sv-card__head">
                  <h3>{s.subject}</h3>
                  <Pill tone={meta.tone}>{meta.label}</Pill>
                </div>
                <div className="sv-card__meta"><span>{metaLine(s)}</span></div>
                {focus && focus.kind !== 'done' && (
                  <div className="sv-card__focus">
                    <small>{focus.kind === 'this-week' ? 'This week' : 'Up next'} · Week {focus.topic.weekNumber}</small>
                    <span>{focus.topic.topicTitle}</span>
                  </div>
                )}
                {trackable(s) && <ProgressBar topics={s.topics} week={week} />}
                {behind && <small className="sv-behind"><FiAlertTriangle aria-hidden="true" /> {expected - done} topics from earlier weeks aren't ticked yet</small>}
                {s.status === 'rejected' && s.draft?.reviewNote && <div className="sv-note"><strong>Academics</strong>{s.draft.reviewNote}</div>}
                {s.status === 'pending' && <small className="ak-muted">Submitted {formatDate(s.draft?.submittedAt)}</small>}
                {s.status === 'hidden' && <small className="ak-muted">Academics hasn't made this visible to students yet.</small>}
                <div className="sv-card__actions">
                  {trackable(s) && <Button size="sm" variant={focus ? 'primary' : 'ghost'} onClick={() => setViewing(s)}><FiCheckSquare /> Track progress</Button>}
                  {s.status !== 'pending' && <Button size="sm" variant="ghost" onClick={() => openEdit(s)}><FiEdit2 /> {s.isPublished && !s.draft ? 'Propose changes' : 'Edit'}</Button>}
                  {['draft', 'editing', 'rejected'].includes(s.status) && <Button size="sm" variant={focus ? 'ghost' : 'primary'} onClick={() => setConfirm({ kind: 'submit', item: s })}><FiSend /> Submit</Button>}
                  {s.status === 'pending' && <Button size="sm" variant="ghost" onClick={() => setConfirm({ kind: 'withdraw', item: s })}><FiRotateCcw /> Withdraw</Button>}
                  {canDiscard(s) && (
                    <Button size="sm" variant="danger-ghost" onClick={() => setConfirm({ kind: 'discard', item: s })} aria-label={s.topics?.length ? 'Discard changes' : 'Delete draft'}><FiTrash2 /></Button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}

      {editing && (
        <Modal
          title={editing._id ? `Edit ${editing.subject}` : 'New syllabus'}
          subtitle={editing.isPublished ? 'Changes are reviewed before they replace the published version' : 'Save as a draft, or submit when ready'}
          width={860}
          onClose={() => !busy && setEditing(null)}
          footer={(
            <>
              <Button variant="ghost" onClick={() => setEditing(null)} disabled={busy}>Cancel</Button>
              <Button variant="ghost" onClick={() => save(false)} disabled={busy}>Save draft</Button>
              <Button onClick={() => save(true)} disabled={busy}><FiSend /> {busy ? 'Saving…' : 'Submit for review'}</Button>
            </>
          )}
        >
          {editing.draft?.reviewNote && editing.status === 'rejected' && <div className="sv-note"><strong>Academics asked for changes</strong>{editing.draft.reviewNote}</div>}
          <SyllabusEditor value={editing} onChange={setEditing} lockDetails={editing.isPublished} notify={notify} />
        </Modal>
      )}

      {viewing && (
        <Modal title={viewing.subject} subtitle={`${metaLine(viewing)} — tick topics as you cover them`} width={760} onClose={() => setViewing(null)}>
          <SyllabusView
            overview={viewing.overview} topics={viewing.topics} attachments={viewing.fileAttachments}
            onToggle={(t) => toggleTopic(viewing, t)} busyTopic={busyTopic} currentWeek={weekFor(viewing, term)}
          />
        </Modal>
      )}

      {confirm && (
        <ConfirmDialog
          title={{ submit: 'Submit for review?', withdraw: 'Withdraw from review?', discard: confirm.item.topics?.length ? 'Discard your changes?' : 'Delete this draft?' }[confirm.kind]}
          message={{
            submit: `Academics will review “${confirm.item.subject}”. You can't edit it while it's waiting, but you can withdraw it.`,
            withdraw: 'It goes back to being a draft you can edit. You will need to submit it again.',
            discard: confirm.item.topics?.length ? 'The approved version stays as it is; only your unsubmitted changes are lost.' : 'This draft will be deleted permanently.',
          }[confirm.kind]}
          confirmLabel={{ submit: 'Submit', withdraw: 'Withdraw', discard: confirm.item.topics?.length ? 'Discard' : 'Delete' }[confirm.kind]}
          danger={confirm.kind === 'discard'}
          busy={busy}
          onConfirm={runConfirm}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  )
}
