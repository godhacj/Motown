import React, { useCallback, useEffect, useState } from 'react'
import { FiPlus, FiTrash2, FiEdit2, FiHome, FiStar, FiX } from 'react-icons/fi'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Button, Pill, Loading, Empty, Modal, Field, FormGrid, Tabs } from '../../../components/admin/AdminKit'
import StudentChip from './StudentChip'
import HouseStudentSelect from './HouseStudentSelect'
import { useHouse } from './shared'

const ROLE_SUGGESTIONS = ['House Captain', 'Assistant House Captain', 'Dorm Prefect', 'Sanitation Prefect', 'Dining Hall Prefect', 'Entertainment Prefect']

/** Dormitories with capacity, who sleeps where, and the house prefects. */
export default function Dorms() {
  const { apiFetch } = useAdminAuth()
  const { houseId, canManage, notify } = useHouse()
  const [data, setData] = useState(null)
  const [view, setView] = useState('dorms')
  const [editingDorms, setEditingDorms] = useState(null)
  const [placing, setPlacing] = useState(null)   // { studentId, dormId, bed, name? }
  const [prefect, setPrefect] = useState(null)   // { studentId, role }
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    apiFetch(`/api/admin/house-ops/${houseId}/dorms`).then(setData).catch((e) => notify('error', e.message))
  }, [apiFetch, houseId, notify])
  useEffect(load, [load])

  const put = async (path, body, done) => {
    setBusy(true)
    try {
      const d = await apiFetch(`/api/admin/house-ops/${houseId}/${path}`, { method: 'PUT', body: JSON.stringify(body) })
      setData(d)
      if (done) notify('success', done)
      return true
    } catch (err) { notify('error', err.message); return false } finally { setBusy(false) }
  }

  const saveDorms = async () => {
    const removed = data.dorms.filter((d) => !editingDorms.some((x) => x._id === d._id) && d.occupied)
    if (removed.length && !window.confirm(`${removed.map((d) => d.name).join(', ')} will be removed and ${removed.reduce((n, d) => n + d.occupied, 0)} students will lose their bed. Continue?`)) return
    if (await put('dorms', { dorms: editingDorms.map(({ _id, name, capacity }) => ({ _id, name, capacity: Number(capacity) || 0 })) }, 'Dormitories saved')) setEditingDorms(null)
  }
  const place = async () => { if (await put('allocations', { studentId: placing.studentId, dormId: placing.dormId || null, bed: placing.bed }, placing.dormId ? 'Bed assigned' : 'Bed cleared')) setPlacing(null) }
  const savePrefects = (list, done) => put('prefects', { prefects: list.map((p) => ({ studentId: p.student._id, role: p.role })) }, done)
  const addPrefect = async () => {
    const s = { _id: prefect.studentId }
    if (await savePrefects([...data.prefects, { student: s, role: prefect.role.trim() }], `${prefect.role.trim()} appointed`)) setPrefect(null)
  }

  if (!data) return <Loading variant="cards" count={3} />
  const bedsFree = data.dorms.reduce((n, d) => n + Math.max(0, (d.capacity || 0) - d.occupied), 0)

  return (
    <>
      <div className="hs-section-head">
        <Tabs tabs={[{ id: 'dorms', label: 'Dormitories', icon: FiHome }, { id: 'prefects', label: 'Prefects', icon: FiStar, count: data.prefects.length }]} value={view} onChange={setView} />
        {canManage && view === 'dorms' && <Button variant="ghost" onClick={() => setEditingDorms(data.dorms.map((d) => ({ ...d })))}><FiEdit2 /> Edit dormitories</Button>}
        {canManage && view === 'prefects' && <Button onClick={() => setPrefect({ studentId: '', role: '' })}><FiPlus /> Appoint prefect</Button>}
      </div>

      {view === 'dorms' ? (
        <>
          <p className="ak-muted hs-hint">{data.dorms.length} dormitories · {data.unallocated.length} students without a bed · {bedsFree} free beds</p>
          {data.dorms.length === 0 ? (
            <section className="ak-panel"><Empty icon={FiHome} text="No dormitories set up yet" action={canManage && <Button onClick={() => setEditingDorms([{ name: '', capacity: 20 }])}><FiPlus /> Add dormitories</Button>} /></section>
          ) : (
            <div className="hs-dorms">
              {data.dorms.map((d) => {
                const people = data.allocations.filter((a) => a.dorm === d._id).sort((a, b) => (a.bed || '').localeCompare(b.bed || '', undefined, { numeric: true }))
                const full = d.capacity && d.occupied >= d.capacity
                return (
                  <section key={d._id} className="ak-panel hs-dorm">
                    <div className="hs-dorm-head">
                      <h2>{d.name}</h2>
                      <Pill tone={full ? 'danger' : 'neutral'}>{d.occupied}{d.capacity ? ` / ${d.capacity}` : ''} beds</Pill>
                    </div>
                    {d.capacity > 0 && <div className="hs-meter" role="presentation"><span style={{ width: `${Math.min(100, (d.occupied / d.capacity) * 100)}%` }} /></div>}
                    {people.length === 0 ? <p className="ak-muted">Empty</p> : (
                      <ul className="hs-dorm-list">
                        {people.map((a) => (
                          <li key={a.student._id}>
                            <span className="hs-bed">{a.bed || '—'}</span>
                            <StudentChip s={a.student} />
                            {canManage && <button type="button" className="ak-icon-btn" onClick={() => setPlacing({ studentId: a.student._id, name: a.student.name, dormId: a.dorm, bed: a.bed })} aria-label={`Move ${a.student.name}`}><FiEdit2 /></button>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                )
              })}
            </div>
          )}
          {data.unallocated.length > 0 && (
            <section className="ak-panel">
              <h2>Without a bed ({data.unallocated.length})</h2>
              <ul className="ak-list">
                {data.unallocated.map((s) => (
                  <li key={s._id}>
                    <StudentChip s={s} />
                    {canManage && data.dorms.length > 0 && <Button size="sm" variant="ghost" onClick={() => setPlacing({ studentId: s._id, name: s.name, dormId: data.dorms.find((d) => !d.capacity || d.occupied < d.capacity)?._id || '', bed: '' })}>Assign bed</Button>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      ) : (
        <section className="ak-panel">
          {data.prefects.length === 0 ? <Empty icon={FiStar} text="No house prefects appointed" /> : (
            <ul className="ak-list">
              {data.prefects.map((p, i) => (
                <li key={p.student._id + p.role}>
                  <StudentChip s={p.student} />
                  <div className="ak-row-actions">
                    <Pill tone="accent">{p.role}</Pill>
                    {canManage && <Button size="sm" variant="danger-ghost" disabled={busy} onClick={() => savePrefects(data.prefects.filter((_, j) => j !== i), `${p.student.name} is no longer ${p.role}`)} aria-label={`Remove ${p.role}`}><FiX /></Button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {editingDorms && (
        <Modal title="Dormitories" subtitle="Name each dormitory and how many beds it has" width={560} onClose={() => !busy && setEditingDorms(null)}
          footer={<><Button variant="ghost" onClick={() => setEditingDorms(null)} disabled={busy}>Cancel</Button><Button onClick={saveDorms} disabled={busy || editingDorms.some((d) => !String(d.name).trim())}>{busy ? 'Saving…' : 'Save'}</Button></>}>
          <ul className="hs-dorm-editor">
            {editingDorms.map((d, i) => (
              <li key={d._id || `new-${i}`}>
                <input className="ak-input" value={d.name} onChange={(e) => setEditingDorms((l) => l.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder="e.g. Lower dorm" aria-label="Dormitory name" />
                <input className="ak-input" type="number" min={0} max={500} value={d.capacity} onChange={(e) => setEditingDorms((l) => l.map((x, j) => (j === i ? { ...x, capacity: e.target.value } : x)))} aria-label="Beds" />
                <span className="ak-muted">beds</span>
                <button type="button" className="ak-icon-btn" onClick={() => setEditingDorms((l) => l.filter((_, j) => j !== i))} aria-label={`Remove ${d.name || 'dormitory'}`}><FiTrash2 /></button>
              </li>
            ))}
          </ul>
          <Button variant="ghost" size="sm" onClick={() => setEditingDorms((l) => [...l, { name: '', capacity: 20 }])}><FiPlus /> Add a dormitory</Button>
        </Modal>
      )}

      {placing && (
        <Modal title={`Bed for ${placing.name}`} width={460} onClose={() => !busy && setPlacing(null)}
          footer={<>
            {data.allocations.some((a) => a.student._id === placing.studentId) && <Button variant="danger-ghost" onClick={() => put('allocations', { studentId: placing.studentId, dormId: null }, 'Bed cleared').then((ok) => ok && setPlacing(null))} disabled={busy}>Clear bed</Button>}
            <Button variant="ghost" onClick={() => setPlacing(null)} disabled={busy}>Cancel</Button>
            <Button onClick={place} disabled={busy || !placing.dormId}>{busy ? 'Saving…' : 'Save'}</Button>
          </>}>
          <FormGrid>
            <Field label="Dormitory">
              <select value={placing.dormId} onChange={(e) => setPlacing((p) => ({ ...p, dormId: e.target.value }))}>
                <option value="">Choose…</option>
                {data.dorms.map((d) => <option key={d._id} value={d._id}>{d.name} ({d.occupied}{d.capacity ? `/${d.capacity}` : ''})</option>)}
              </select>
            </Field>
            <Field label="Bed" hint="Optional, e.g. 12A"><input className="ak-input" value={placing.bed || ''} onChange={(e) => setPlacing((p) => ({ ...p, bed: e.target.value }))} maxLength={20} /></Field>
          </FormGrid>
        </Modal>
      )}

      {prefect && (
        <Modal title="Appoint a house prefect" width={520} onClose={() => !busy && setPrefect(null)}
          footer={<><Button variant="ghost" onClick={() => setPrefect(null)} disabled={busy}>Cancel</Button><Button onClick={addPrefect} disabled={busy || !prefect.studentId || !prefect.role.trim()}>{busy ? 'Saving…' : 'Appoint'}</Button></>}>
          <Field label="Student" wide><HouseStudentSelect value={prefect.studentId} onChange={(v) => setPrefect((p) => ({ ...p, studentId: v }))} autoFocus /></Field>
          <Field label="Role" wide>
            <input className="ak-input" list="hs-prefect-roles" value={prefect.role} onChange={(e) => setPrefect((p) => ({ ...p, role: e.target.value }))} maxLength={60} placeholder="House Captain" />
            <datalist id="hs-prefect-roles">{ROLE_SUGGESTIONS.map((r) => <option key={r} value={r} />)}</datalist>
          </Field>
        </Modal>
      )}
    </>
  )
}
