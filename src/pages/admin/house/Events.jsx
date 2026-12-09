import React, { useState } from 'react'
import { FiPlus, FiTrash2, FiAward } from 'react-icons/fi'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Button, Pill, Empty, Modal, Field, FormGrid, ConfirmDialog, Stats } from '../../../components/admin/AdminKit'
import { formatDate } from '../../../components/admin/adminUtils'
import { useHouse, todayStr } from './shared'

/** House competitions and the points they earned. Housemasters log their own; seniors can undo any. */
export default function Events({ onPointsChange }) {
  const { apiFetch } = useAdminAuth()
  const { house, houseId, canManage, isSenior, notify, setHouse } = useHouse()
  const [form, setForm] = useState(null)
  const [removing, setRemoving] = useState(null)
  const [busy, setBusy] = useState(false)

  const add = async () => {
    setBusy(true)
    try {
      const h = await apiFetch(`/api/admin/house/${houseId}/events`, { method: 'POST', body: JSON.stringify({ ...form, pointsEarned: Number(form.pointsEarned) || 0 }) })
      setHouse((cur) => ({ ...cur, points: h.points, events: h.events }))
      setForm(null)
      onPointsChange?.()
      notify('success', `${form.pointsEarned >= 0 ? '+' : ''}${form.pointsEarned} points for ${house.name}`)
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  const remove = async () => {
    setBusy(true)
    try {
      const h = await apiFetch(`/api/admin/house/${houseId}/events/${removing._id}`, { method: 'DELETE' })
      setHouse((cur) => ({ ...cur, points: h.points, events: h.events }))
      setRemoving(null)
      onPointsChange?.()
      notify('success', 'Event removed and points reversed')
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  const events = [...(house?.events || [])].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0))
  return (
    <>
      <Stats items={[
        { label: 'House points', value: house?.points || 0, tone: 'success' },
        { label: 'Events', value: events.length },
      ]} />
      <section className="ak-panel">
        <div className="ak-head">
          <h2>Events & points</h2>
          {canManage && <Button onClick={() => setForm({ eventName: '', date: todayStr(), result: '', pointsEarned: 10 })}><FiPlus /> Award points</Button>}
        </div>
        {!events.length ? <Empty icon={FiAward} text="No events logged yet" /> : (
          <ul className="ak-list">
            {events.map((e) => (
              <li key={e._id}>
                <div><strong>{e.eventName}</strong><span>{formatDate(e.date)}{e.result ? ` · ${e.result}` : ''}{e.loggedByName ? ` · ${e.loggedByName}` : ''}</span></div>
                <div className="ak-row-actions">
                  <Pill tone={e.pointsEarned >= 0 ? 'success' : 'danger'}>{e.pointsEarned >= 0 ? '+' : ''}{e.pointsEarned || 0}</Pill>
                  {canManage && (isSenior || e.loggedByName) && <Button size="sm" variant="danger-ghost" onClick={() => setRemoving(e)} aria-label="Remove event"><FiTrash2 /></Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {form && (
        <Modal title="Award house points" subtitle={house.name} width={520} onClose={() => !busy && setForm(null)}
          footer={<><Button variant="ghost" onClick={() => setForm(null)} disabled={busy}>Cancel</Button><Button onClick={add} disabled={busy || !form.eventName.trim()}>{busy ? 'Saving…' : 'Save'}</Button></>}>
          <Field label="Event" wide><input className="ak-input" value={form.eventName} onChange={(e) => setForm((f) => ({ ...f, eventName: e.target.value }))} placeholder="Inter-house athletics" /></Field>
          <FormGrid>
            <Field label="Date"><input className="ak-input" type="date" value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} /></Field>
            <Field label="Points" hint="Negative to deduct"><input className="ak-input" type="number" value={form.pointsEarned} onChange={(e) => setForm((f) => ({ ...f, pointsEarned: e.target.value }))} /></Field>
          </FormGrid>
          <Field label="Result" wide><input className="ak-input" value={form.result} onChange={(e) => setForm((f) => ({ ...f, result: e.target.value }))} placeholder="1st place" /></Field>
        </Modal>
      )}
      {removing && <ConfirmDialog title="Remove this event?" message={`${removing.eventName} — ${removing.pointsEarned || 0} points will be taken back from ${house.name}.`} confirmLabel="Remove" danger busy={busy} onConfirm={remove} onCancel={() => setRemoving(null)} />}
    </>
  )
}
