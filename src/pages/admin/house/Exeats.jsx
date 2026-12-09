import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { FiCheck, FiX, FiLogOut, FiLogIn, FiPhone, FiMapPin, FiAlertTriangle } from 'react-icons/fi'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Button, Pill, Tabs, Loading, Empty, Modal, Field } from '../../../components/admin/AdminKit'
import StudentChip from './StudentChip'
import { useHouse, EXEAT_STATUS, dateTime } from './shared'

const VIEWS = [
  { id: 'pending', label: 'Waiting', match: (e) => e.status === 'pending' },
  { id: 'approved', label: 'Approved', match: (e) => e.status === 'approved' },
  { id: 'out', label: 'Out now', match: (e) => e.status === 'out' },
  { id: 'done', label: 'History', match: (e) => ['returned', 'declined', 'cancelled'].includes(e.status) },
]

/** Exeat requests from students: approve, sign out at the gate, sign back in. */
export default function Exeats() {
  const { apiFetch } = useAdminAuth()
  const { houseId, canManage, notify } = useHouse()
  const [list, setList] = useState(null)
  const [view, setView] = useState('pending')
  const [declining, setDeclining] = useState(null)
  const [busyId, setBusyId] = useState(null)

  const load = useCallback(() => {
    apiFetch(`/api/admin/house-ops/${houseId}/exeats`)
      .then((d) => setList(d.exeats || []))
      .catch((e) => notify('error', e.message))
  }, [apiFetch, houseId, notify])
  useEffect(load, [load])

  const act = async (e, action, note) => {
    setBusyId(e._id)
    try {
      const r = await apiFetch(`/api/admin/house-ops/${houseId}/exeats/${e._id}`, { method: 'PATCH', body: JSON.stringify({ action, note }) })
      setList((cur) => cur.map((x) => (x._id === r._id ? r : x)))
      notify('success', { approve: 'Approved — the student has been told', decline: 'Declined — the student has been told', out: 'Signed out', returned: 'Signed back in' }[action])
      setDeclining(null)
    } catch (err) { notify('error', err.message) } finally { setBusyId(null) }
  }

  const now = Date.now()
  const counts = useMemo(() => Object.fromEntries(VIEWS.map((v) => [v.id, (list || []).filter(v.match).length])), [list])
  const shown = (list || []).filter(VIEWS.find((v) => v.id === view).match)
    .sort((a, b) => (view === 'done' ? new Date(b.from) - new Date(a.from) : new Date(a.from) - new Date(b.from)))

  return (
    <>
      <Tabs tabs={VIEWS.map((v) => ({ id: v.id, label: v.label, count: v.id === 'done' ? undefined : counts[v.id] }))} value={view} onChange={setView} />
      <section className="ak-panel">
        {!list ? <Loading /> : shown.length === 0 ? (
          <Empty text={{ pending: 'No requests waiting', approved: 'Nobody is due to leave', out: 'Nobody is out on exeat', done: 'No past exeats' }[view]} />
        ) : (
          <ul className="hs-exeats">
            {shown.map((e) => {
              const overdue = e.status === 'out' && new Date(e.to).getTime() < now
              return (
                <li key={e._id} className={overdue ? 'is-overdue' : ''}>
                  <div className="hs-exeat-top">
                    <StudentChip s={e.student} />
                    {overdue ? <Pill tone="danger"><FiAlertTriangle /> Overdue</Pill> : <Pill tone={EXEAT_STATUS[e.status]?.tone}>{EXEAT_STATUS[e.status]?.label}</Pill>}
                  </div>
                  <p className="hs-exeat-reason">{e.reason}</p>
                  <div className="hs-exeat-facts">
                    <span><FiLogOut /> {dateTime(e.from)}</span>
                    <span><FiLogIn /> {dateTime(e.to)}</span>
                    {e.destination && <span><FiMapPin /> {e.destination}</span>}
                    {e.guardianName && <span><FiPhone /> {e.guardianName}{e.guardianPhone ? <> · <a href={`tel:${e.guardianPhone}`}>{e.guardianPhone}</a></> : ''}</span>}
                  </div>
                  {(e.decisionNote || e.decidedByName) && <p className="ak-muted">{e.status === 'declined' ? 'Declined' : 'Approved'} by {e.decidedByName}{e.decisionNote ? `: “${e.decisionNote}”` : ''}</p>}
                  {e.leftAt && <p className="ak-muted">Left {dateTime(e.leftAt)}{e.returnedAt ? ` · back ${dateTime(e.returnedAt)}` : ''}</p>}
                  {canManage && ['pending', 'approved', 'out'].includes(e.status) && (
                    <div className="hs-exeat-actions">
                      {e.status === 'pending' && <>
                        <Button size="sm" variant="ghost" onClick={() => setDeclining({ exeat: e, note: '' })} disabled={busyId === e._id}><FiX /> Decline</Button>
                        <Button size="sm" variant="success" onClick={() => act(e, 'approve')} disabled={busyId === e._id}><FiCheck /> Approve</Button>
                      </>}
                      {e.status === 'approved' && <>
                        <Button size="sm" variant="ghost" onClick={() => setDeclining({ exeat: e, note: '' })} disabled={busyId === e._id}><FiX /> Withdraw</Button>
                        <Button size="sm" onClick={() => act(e, 'out')} disabled={busyId === e._id}><FiLogOut /> Sign out</Button>
                      </>}
                      {e.status === 'out' && <Button size="sm" variant="success" onClick={() => act(e, 'returned')} disabled={busyId === e._id}><FiLogIn /> Signed back in</Button>}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>
      {declining && (
        <Modal title={declining.exeat.status === 'approved' ? 'Withdraw approval' : 'Decline exeat'} subtitle={declining.exeat.student.name} width={460} onClose={() => setDeclining(null)}
          footer={<><Button variant="ghost" onClick={() => setDeclining(null)}>Cancel</Button><Button variant="danger" onClick={() => act(declining.exeat, 'decline', declining.note)} disabled={!declining.note.trim() || busyId}>Decline</Button></>}>
          <Field label="Reason" hint="The student sees this." wide><textarea rows={3} value={declining.note} onChange={(ev) => setDeclining((d) => ({ ...d, note: ev.target.value }))} autoFocus /></Field>
        </Modal>
      )}
    </>
  )
}
