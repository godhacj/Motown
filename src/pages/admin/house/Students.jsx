import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { FiRepeat } from 'react-icons/fi'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Button, Pill, Toolbar, SearchInput, DataTable, Modal, Field } from '../../../components/admin/AdminKit'
import StudentChip from './StudentChip'
import StudentSheet from './StudentSheet'
import { useHouse, fullName } from './shared'

/** The house roll: search, dorm and prefect columns, tap a student for their sheet. */
export default function Students({ houses }) {
  const { apiFetch } = useAdminAuth()
  const { house, houseId, isSenior, notify, reloadHouse } = useHouse()
  const [q, setQ] = useState('')
  const [form, setForm] = useState('')
  const [dorms, setDorms] = useState(null)
  const [openId, setOpenId] = useState(null)
  const [moving, setMoving] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    apiFetch(`/api/admin/house-ops/${houseId}/dorms`).then(setDorms).catch(() => setDorms(null))
  }, [apiFetch, houseId])

  const placeOf = useMemo(() => {
    const m = new Map()
    dorms?.allocations?.forEach((a) => {
      const d = dorms.dorms.find((x) => x._id === a.dorm)
      m.set(a.student._id, `${d?.name || 'Dorm'}${a.bed ? ` · ${a.bed}` : ''}`)
    })
    return m
  }, [dorms])
  const roleOf = useMemo(() => new Map((dorms?.prefects || []).map((p) => [p.student._id, p.role])), [dorms])

  const forms = useMemo(() => [...new Set((house?.students || []).map((s) => s.classLevel).filter(Boolean))].sort(), [house])
  const rows = useMemo(() => {
    const n = q.trim().toLowerCase()
    return (house?.students || [])
      .filter((s) => (!form || s.classLevel === form) && (!n || [fullName(s), s.studentId, s.classLevel, s.program].join(' ').toLowerCase().includes(n)))
      .sort((a, b) => (a.lastName || '').localeCompare(b.lastName || ''))
  }, [house, q, form])

  const close = useCallback(() => setOpenId(null), [])

  const move = async () => {
    setBusy(true)
    try {
      const r = await apiFetch(`/api/admin/house/${houseId}/students`, { method: 'PATCH', body: JSON.stringify({ studentId: moving.student._id, toHouseId: moving.toHouseId }) })
      notify('success', r.message)
      setMoving(null)
      reloadHouse()
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  const columns = [
    { key: 'name', label: 'Student', className: 'is-primary', render: (s) => <StudentChip s={{ ...s, photo: s.passportPhoto || s.avatar }} /> },
    { key: 'program', label: 'Programme', render: (s) => s.program || '—' },
    { key: 'bed', label: 'Dorm / bed', render: (s) => placeOf.get(s._id) || <span className="ak-muted">—</span> },
    { key: 'role', label: 'Role', render: (s) => (roleOf.get(s._id) ? <Pill tone="accent">{roleOf.get(s._id)}</Pill> : '—') },
    ...(isSenior ? [{ key: 'actions', label: '', className: 'is-right', render: (s) => <div className="ak-row-actions" onClick={(e) => e.stopPropagation()}><Button size="sm" variant="ghost" onClick={() => setMoving({ student: s, toHouseId: '' })}><FiRepeat /> Move</Button></div> }] : []),
  ]

  return (
    <section className="ak-panel">
      <Toolbar>
        <SearchInput value={q} onChange={setQ} placeholder="Search name, ID, programme…" />
        {forms.length > 1 && (
          <select value={form} onChange={(e) => setForm(e.target.value)} aria-label="Form">
            <option value="">All forms</option>{forms.map((f) => <option key={f}>{f}</option>)}
          </select>
        )}
      </Toolbar>
      <p className="ak-muted hs-hint">{rows.length} of {house?.students?.length || 0} students · tap a student for their profile, guardians, merits and notes.</p>
      <DataTable columns={columns} rows={rows} onRowClick={(s) => setOpenId(s._id)} empty={q || form ? 'No students match' : 'No students in this house'} />

      {openId && <StudentSheet studentId={openId} onClose={close} />}

      {moving && (
        <Modal title={`Move ${fullName(moving.student)}`} subtitle={`Currently in ${house.name}`} width={460} onClose={() => !busy && setMoving(null)}
          footer={<><Button variant="ghost" onClick={() => setMoving(null)} disabled={busy}>Cancel</Button><Button onClick={move} disabled={busy || !moving.toHouseId}>{busy ? 'Moving…' : 'Move student'}</Button></>}>
          <Field label="New house">
            <select value={moving.toHouseId} onChange={(e) => setMoving((m) => ({ ...m, toHouseId: e.target.value }))}>
              <option value="">Choose a house…</option>
              {(houses || []).filter((h) => h._id !== houseId).map((h) => <option key={h._id} value={h._id}>{h.name}</option>)}
            </select>
          </Field>
        </Modal>
      )}
    </section>
  )
}
