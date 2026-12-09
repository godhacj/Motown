import React, { useCallback, useEffect, useState } from 'react'
import { FiSend, FiTrash2, FiBell } from 'react-icons/fi'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Button, Pill, Loading, Empty, Field, ConfirmDialog, Toggle } from '../../../components/admin/AdminKit'
import { useHouse, dateTime } from './shared'

const EMPTY = { title: '', body: '', priority: 'normal' }

/** Notices to every student of the house; they pop up live and stay on the student's House page. */
export default function Notices() {
  const { apiFetch } = useAdminAuth()
  const { house, houseId, canManage, notify } = useHouse()
  const [list, setList] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [removing, setRemoving] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    apiFetch(`/api/admin/house-ops/${houseId}/notices`)
      .then((d) => setList(d.notices || []))
      .catch((e) => notify('error', e.message))
  }, [apiFetch, houseId, notify])
  useEffect(load, [load])

  const send = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      const n = await apiFetch(`/api/admin/house-ops/${houseId}/notices`, { method: 'POST', body: JSON.stringify(form) })
      setList((cur) => [n, ...(cur || [])])
      setForm(EMPTY)
      notify('success', `Sent to all ${house?.students?.length || ''} students of ${house?.name || 'the house'}`)
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  const remove = async () => {
    setBusy(true)
    try {
      await apiFetch(`/api/admin/house-ops/${houseId}/notices/${removing._id}`, { method: 'DELETE' })
      setList((cur) => cur.filter((n) => n._id !== removing._id))
      setRemoving(null)
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  return (
    <div className="hs-two-col">
      {canManage && (
        <form className="ak-panel hs-compose" onSubmit={send}>
          <h2>New notice</h2>
          <Field label="Title" wide><input className="ak-input" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} maxLength={120} placeholder="Dorm inspection tomorrow" /></Field>
          <Field label="Message" hint={`${form.body.length}/2000`} wide><textarea rows={5} value={form.body} onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))} maxLength={2000} placeholder="All cubicles must be ready by 6:00 am." /></Field>
          <Toggle checked={form.priority === 'urgent'} onChange={(v) => setForm((f) => ({ ...f, priority: v ? 'urgent' : 'normal' }))} label="Mark as urgent" />
          <Button type="submit" disabled={busy || !form.title.trim() || !form.body.trim()}><FiSend /> {busy ? 'Sending…' : `Send to ${house?.name || 'house'}`}</Button>
        </form>
      )}
      <section className="ak-panel">
        <h2>Sent notices</h2>
        {!list ? <Loading /> : list.length === 0 ? <Empty icon={FiBell} text="No notices yet" /> : (
          <ul className="hs-notices">
            {list.map((n) => (
              <li key={n._id} className={n.priority === 'urgent' ? 'is-urgent' : ''}>
                <div className="hs-note-head">
                  {n.priority === 'urgent' && <Pill tone="danger">Urgent</Pill>}
                  <strong>{n.title}</strong>
                  {canManage && <button type="button" className="ak-icon-btn" onClick={() => setRemoving(n)} aria-label="Delete notice"><FiTrash2 /></button>}
                </div>
                <p>{n.body}</p>
                <span className="ak-muted">{dateTime(n.createdAt)} · {n.createdByName}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {removing && <ConfirmDialog title="Delete this notice?" message={`“${removing.title}” will disappear from students’ House page.`} confirmLabel="Delete" danger busy={busy} onConfirm={remove} onCancel={() => setRemoving(null)} />}
    </div>
  )
}
