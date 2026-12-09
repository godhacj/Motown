import React, { useCallback, useEffect, useState } from 'react'
import { FiCheck, FiX, FiFlag } from 'react-icons/fi'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Button, Pill, Tabs, Loading, Empty, Modal, Field, FormGrid } from '../../../components/admin/AdminKit'
import { formatDate } from '../../../components/admin/adminUtils'
import StudentChip from './StudentChip'

const SEVERITIES = ['Minor', 'Major', 'Expulsion']
const SEV_TONE = { Minor: 'warning', Major: 'danger', Expulsion: 'danger' }

/** Domestic office: discipline records houses have sent, to accept as DC cases or send back. */
export default function Referrals({ notify, onAccepted }) {
  const { apiFetch } = useAdminAuth()
  const [status, setStatus] = useState('proposed')
  const [list, setList] = useState(null)
  const [accepting, setAccepting] = useState(null)
  const [declining, setDeclining] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    setList(null)
    apiFetch(`/api/admin/domestic/referrals?status=${status}`)
      .then((d) => setList(d.referrals || []))
      .catch((e) => notify('error', e.message))
  }, [apiFetch, status, notify])
  useEffect(load, [load])

  const accept = async () => {
    setBusy(true)
    try {
      await apiFetch(`/api/admin/domestic/referrals/${accepting._id}/accept`, { method: 'POST', body: JSON.stringify({ title: accepting.title, detail: accepting.body, severity: accepting.severity }) })
      notify('success', `DC case opened for ${accepting.student?.name}`)
      setList((cur) => cur.filter((x) => x._id !== accepting._id))
      setAccepting(null)
      onAccepted?.()
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  const decline = async () => {
    setBusy(true)
    try {
      await apiFetch(`/api/admin/domestic/referrals/${declining._id}/decline`, { method: 'POST', body: JSON.stringify({ note: declining.note }) })
      notify('success', 'Sent back to the house with your note')
      setList((cur) => cur.filter((x) => x._id !== declining._id))
      setDeclining(null)
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  return (
    <>
      <Tabs tabs={[{ id: 'proposed', label: 'Waiting' }, { id: 'accepted', label: 'Accepted' }, { id: 'declined', label: 'Sent back' }]} value={status} onChange={setStatus} />
      <section className="ak-panel">
        <p className="ak-muted hs-hint">Discipline records filed by housemasters. Accepting one adds a DC case to the student’s record.</p>
        {!list ? <Loading /> : list.length === 0 ? <Empty icon={FiFlag} text={status === 'proposed' ? 'Nothing waiting from the houses' : 'None'} /> : (
          <ul className="hs-logs">
            {list.map((r) => (
              <li key={r._id}>
                <div className="hs-log-head">
                  <Pill tone={SEV_TONE[r.severity]}>{r.severity}</Pill>
                  <strong className="hs-log-house">{r.house.name}</strong>
                  <span className="ak-muted">{formatDate(r.date)} · filed by {r.createdByName}</span>
                </div>
                <h3>{r.title}</h3>
                {r.student && <StudentChip s={r.student} />}
                {r.body && <p className="hs-log-body">{r.body}</p>}
                {r.referral?.decidedByName && <p className="ak-muted">{r.referral.status === 'accepted' ? 'Accepted' : 'Sent back'} by {r.referral.decidedByName}{r.referral.decidedAt ? ` on ${formatDate(r.referral.decidedAt)}` : ''}{r.referral.note ? `: “${r.referral.note}”` : ''}</p>}
                {status === 'proposed' && (
                  <div className="hs-exeat-actions">
                    <Button size="sm" variant="ghost" onClick={() => setDeclining({ ...r, note: '' })}><FiX /> Send back</Button>
                    <Button size="sm" onClick={() => setAccepting({ ...r, body: r.body || '' })}><FiCheck /> Open DC case</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      {accepting && (
        <Modal title="Open a DC case" subtitle={`${accepting.student?.name} · ${accepting.house.name}`} width={600} onClose={() => !busy && setAccepting(null)}
          footer={<><Button variant="ghost" onClick={() => setAccepting(null)} disabled={busy}>Cancel</Button><Button onClick={accept} disabled={busy || !accepting.title.trim()}>{busy ? 'Opening…' : 'Open case'}</Button></>}>
          <FormGrid>
            <Field label="Offence"><input className="ak-input" value={accepting.title} onChange={(e) => setAccepting((a) => ({ ...a, title: e.target.value }))} /></Field>
            <Field label="Severity"><select value={accepting.severity} onChange={(e) => setAccepting((a) => ({ ...a, severity: e.target.value }))}>{SEVERITIES.map((s) => <option key={s}>{s}</option>)}</select></Field>
          </FormGrid>
          <Field label="Details" wide><textarea rows={4} value={accepting.body} onChange={(e) => setAccepting((a) => ({ ...a, body: e.target.value }))} /></Field>
        </Modal>
      )}
      {declining && (
        <Modal title="Send back to the house" subtitle={declining.title} width={480} onClose={() => !busy && setDeclining(null)}
          footer={<><Button variant="ghost" onClick={() => setDeclining(null)} disabled={busy}>Cancel</Button><Button variant="danger" onClick={decline} disabled={busy || !declining.note.trim()}>Send back</Button></>}>
          <Field label="Why?" hint="The housemaster sees this in their logbook" wide><textarea rows={3} value={declining.note} onChange={(e) => setDeclining((d) => ({ ...d, note: e.target.value }))} autoFocus /></Field>
        </Modal>
      )}
    </>
  )
}
