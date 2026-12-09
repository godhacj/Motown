import React, { useCallback, useEffect, useState } from 'react'
import { FiPlus, FiCheck, FiTrash2, FiMessageSquare, FiBookOpen, FiImage, FiX } from 'react-icons/fi'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Button, Pill, Loading, Empty, Modal, Field, FormGrid, Toolbar, ConfirmDialog } from '../../../components/admin/AdminKit'
import { formatDate, mediaUrl } from '../../../components/admin/adminUtils'
import uploadMedia from '../../../components/uploadMedia'
import HouseStudentSelect from './HouseStudentSelect'
import { LOG_KINDS, todayStr, dateTime } from './shared'

const KIND_TONE = { report: 'neutral', inspection: 'success', incident: 'warning', maintenance: 'accent', discipline: 'danger', other: 'neutral' }
const REFERRAL = { proposed: { label: 'Waiting for Domestic', tone: 'warning' }, accepted: { label: 'DC case opened', tone: 'danger' }, declined: { label: 'Domestic declined', tone: 'neutral' } }
const EMPTY = { kind: 'report', title: '', body: '', date: todayStr(), photos: [], studentId: '', severity: 'Minor' }

/**
 * House records for the senior housemaster and the Domestic office.
 * houseId: one house (and the "File a record" button when canFile), or
 * omitted to list every house this account may see.
 */
export default function Logbook({ houseId, canFile, notify, showHouse }) {
  const { apiFetch } = useAdminAuth()
  const [logs, setLogs] = useState(null)
  const [kind, setKind] = useState('')
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [comment, setComment] = useState({})
  const [removing, setRemoving] = useState(null)

  const load = useCallback(() => {
    const qs = new URLSearchParams()
    if (houseId) qs.set('houseId', houseId)
    if (kind) qs.set('kind', kind)
    apiFetch(`/api/admin/house-ops/logs?${qs}`)
      .then((d) => setLogs(d.logs || []))
      .catch((e) => notify('error', e.message))
  }, [apiFetch, houseId, kind, notify])
  useEffect(load, [load])

  const replace = (l) => setLogs((cur) => cur.map((x) => (x._id === l._id ? l : x)))

  const file = async () => {
    setBusy(true)
    try {
      const body = { kind: form.kind, title: form.title, body: form.body, date: form.date, photos: form.photos }
      if (form.kind === 'discipline') Object.assign(body, { studentId: form.studentId, severity: form.severity })
      const l = await apiFetch(`/api/admin/house-ops/${houseId}/logs`, { method: 'POST', body: JSON.stringify(body) })
      setLogs((cur) => [l, ...(cur || [])])
      setForm(null)
      notify('success', form.kind === 'discipline' ? 'Filed and sent to the Domestic office' : 'Filed — the senior housemaster and Domestic office can see it')
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  const addPhoto = async (e) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setUploading(true)
    try {
      const { url } = await uploadMedia(f, 'house-logs')
      setForm((x) => ({ ...x, photos: [...x.photos, url] }))
    } catch (err) { notify('error', err.message) } finally { setUploading(false) }
  }

  const ack = async (l) => {
    try { replace(await apiFetch(`/api/admin/house-ops/logs/${l._id}/ack`, { method: 'POST' })) } catch (err) { notify('error', err.message) }
  }
  const sendComment = async (l) => {
    const t = (comment[l._id] || '').trim()
    if (!t) return
    try {
      replace(await apiFetch(`/api/admin/house-ops/logs/${l._id}/comments`, { method: 'POST', body: JSON.stringify({ text: t }) }))
      setComment((c) => ({ ...c, [l._id]: '' }))
    } catch (err) { notify('error', err.message) }
  }
  const remove = async () => {
    setBusy(true)
    try {
      await apiFetch(`/api/admin/house-ops/logs/${removing._id}`, { method: 'DELETE' })
      setLogs((cur) => cur.filter((x) => x._id !== removing._id))
      setRemoving(null)
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  const canSave = form && form.title.trim() && (form.kind !== 'discipline' || (form.studentId && form.body.trim()))

  return (
    <>
      <section className="ak-panel">
        <Toolbar>
          <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind of record">
            <option value="">All records</option>
            {Object.entries(LOG_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          {canFile && <Button onClick={() => setForm({ ...EMPTY, date: todayStr() })}><FiPlus /> File a record</Button>}
        </Toolbar>
        {canFile && <p className="ak-muted hs-hint">Everything filed here is visible to the senior housemaster and the Domestic office. Discipline records go to Domestic as a proposed DC case.</p>}
        {!logs ? <Loading /> : logs.length === 0 ? <Empty icon={FiBookOpen} text="No records yet" /> : (
          <ul className="hs-logs">
            {logs.map((l) => (
              <li key={l._id} className={!l.acks.length ? 'is-unread' : ''}>
                <div className="hs-log-head">
                  <Pill tone={KIND_TONE[l.kind]}>{LOG_KINDS[l.kind]?.replace(' (to Domestic)', '') || l.kind}</Pill>
                  {showHouse && <strong className="hs-log-house">{l.house.name}</strong>}
                  <span className="ak-muted">{formatDate(l.date)} · {l.createdByName}</span>
                  {l.canDelete && <button type="button" className="ak-icon-btn hs-log-del" onClick={() => setRemoving(l)} aria-label="Delete record"><FiTrash2 /></button>}
                </div>
                <h3>{l.title}</h3>
                {l.student && (
                  <p className="hs-log-student">
                    About <strong>{l.student.name}</strong>{l.student.classLevel ? ` (${l.student.classLevel})` : ''}{l.severity ? ` · ${l.severity}` : ''}
                    {l.referral && <> · <Pill tone={REFERRAL[l.referral.status]?.tone}>{REFERRAL[l.referral.status]?.label}</Pill></>}
                  </p>
                )}
                {l.referral?.status === 'declined' && l.referral.note && <p className="ak-muted">Domestic: “{l.referral.note}”</p>}
                {l.body && <p className="hs-log-body">{l.body}</p>}
                {l.photos.length > 0 && (
                  <div className="hs-log-photos">
                    {l.photos.map((p) => <a key={p} href={mediaUrl(p)} target="_blank" rel="noreferrer"><img src={mediaUrl(p)} alt="" loading="lazy" /></a>)}
                  </div>
                )}
                <div className="hs-log-foot">
                  <span className="ak-muted">
                    {l.acks.length ? <><FiCheck /> Seen by {l.acks.map((a) => a.byName).join(', ')}</> : 'Not acknowledged yet'}
                  </span>
                  {l.canAck && <Button size="sm" variant="ghost" onClick={() => ack(l)}><FiCheck /> Acknowledge</Button>}
                </div>
                {l.comments.length > 0 && (
                  <ul className="hs-comments">
                    {l.comments.map((c) => <li key={c._id || c.at}><strong>{c.byName}</strong> <span className="ak-muted">({c.portal}) · {dateTime(c.at)}</span><p>{c.text}</p></li>)}
                  </ul>
                )}
                <div className="hs-comment-box">
                  <input className="ak-input" value={comment[l._id] || ''} onChange={(e) => setComment((c) => ({ ...c, [l._id]: e.target.value }))} onKeyDown={(e) => { if (e.key === 'Enter') sendComment(l) }} placeholder="Add a comment…" aria-label={`Comment on ${l.title}`} maxLength={1000} />
                  <Button size="sm" variant="ghost" onClick={() => sendComment(l)} disabled={!(comment[l._id] || '').trim()} aria-label="Send comment"><FiMessageSquare /></Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {form && (
        <Modal title="File a house record" width={620} onClose={() => !busy && setForm(null)}
          footer={<><Button variant="ghost" onClick={() => setForm(null)} disabled={busy}>Cancel</Button><Button onClick={file} disabled={busy || uploading || !canSave}>{busy ? 'Filing…' : form.kind === 'discipline' ? 'File and send to Domestic' : 'File record'}</Button></>}>
          <FormGrid>
            <Field label="Kind">
              <select value={form.kind} onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value }))}>
                {Object.entries(LOG_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Date"><input className="ak-input" type="date" max={todayStr()} value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} /></Field>
          </FormGrid>
          <Field label="Title" wide><input className="ak-input" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} maxLength={150} placeholder={{ report: 'Weekly house report', inspection: 'Saturday dorm inspection', incident: 'Power outage in the lower dorm', maintenance: 'Broken shower in block B', discipline: 'Fighting in the dormitory', other: '' }[form.kind]} /></Field>
          {form.kind === 'discipline' && (
            <>
              <Field label="Student" wide><HouseStudentSelect value={form.studentId} onChange={(v) => setForm((f) => ({ ...f, studentId: v }))} /></Field>
              <Field label="How serious?">
                <select value={form.severity} onChange={(e) => setForm((f) => ({ ...f, severity: e.target.value }))}>
                  <option>Minor</option><option>Major</option><option>Expulsion</option>
                </select>
              </Field>
            </>
          )}
          <Field label="Details" hint={form.kind === 'discipline' ? 'Required — the Domestic office reads this' : `${form.body.length}/5000`} wide><textarea rows={5} value={form.body} onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))} maxLength={5000} /></Field>
          <div className="ak-field is-wide">
            <span>Photos ({form.photos.length}/6)</span>
            <div className="hs-log-photos is-edit">
              {form.photos.map((p) => (
                <div key={p} className="hs-photo-edit">
                  <img src={mediaUrl(p)} alt="" />
                  <button type="button" className="ak-icon-btn" onClick={() => setForm((f) => ({ ...f, photos: f.photos.filter((x) => x !== p) }))} aria-label="Remove photo"><FiX /></button>
                </div>
              ))}
              {form.photos.length < 6 && (
                <label className="hs-photo-add">
                  <input type="file" accept="image/*" onChange={addPhoto} disabled={uploading} hidden />
                  <FiImage aria-hidden="true" /> {uploading ? 'Uploading…' : 'Add photo'}
                </label>
              )}
            </div>
          </div>
        </Modal>
      )}
      {removing && <ConfirmDialog title="Delete this record?" message={`“${removing.title}” will be removed for everyone.`} confirmLabel="Delete" danger busy={busy} onConfirm={remove} onCancel={() => setRemoving(null)} />}
    </>
  )
}
