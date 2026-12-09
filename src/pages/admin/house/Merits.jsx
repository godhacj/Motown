import React, { useCallback, useEffect, useState } from 'react'
import { FiPlus, FiTrash2, FiAward } from 'react-icons/fi'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Button, Pill, Tabs, Loading, Empty, Modal, Field, ConfirmDialog, SearchInput, Toolbar } from '../../../components/admin/AdminKit'
import { formatDate } from '../../../components/admin/adminUtils'
import StudentChip from './StudentChip'
import HouseStudentSelect from './HouseStudentSelect'
import { useHouse, fullName } from './shared'

const QUICK = [-5, -3, -1, 1, 3, 5]

/** Individual merits and demerits, with a house leaderboard. */
export default function Merits() {
  const { apiFetch } = useAdminAuth()
  const { houseId, canManage, notify } = useHouse()
  const [data, setData] = useState(null)
  const [view, setView] = useState('recent')
  const [form, setForm] = useState(null)
  const [removing, setRemoving] = useState(null)
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')

  const load = useCallback(() => {
    apiFetch(`/api/admin/house-ops/${houseId}/merits`)
      .then(setData)
      .catch((e) => notify('error', e.message))
  }, [apiFetch, houseId, notify])
  useEffect(load, [load])

  const save = async () => {
    setBusy(true)
    try {
      await apiFetch(`/api/admin/house-ops/${houseId}/merits`, { method: 'POST', body: JSON.stringify({ ...form, points: Number(form.points) }) })
      notify('success', `${Number(form.points) > 0 ? 'Merit' : 'Demerit'} recorded — the student can see it`)
      setForm(null)
      load()
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  const remove = async () => {
    setBusy(true)
    try {
      await apiFetch(`/api/admin/house-ops/${houseId}/merits/${removing._id}`, { method: 'DELETE' })
      setRemoving(null)
      load()
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  const n = q.trim().toLowerCase()
  const match = (s) => !n || fullName(s).toLowerCase().includes(n)
  const points = Number(form?.points)
  const validPoints = Number.isInteger(points) && points !== 0 && Math.abs(points) <= 50

  return (
    <>
      <div className="hs-section-head">
        <Tabs tabs={[{ id: 'recent', label: 'Recent' }, { id: 'board', label: 'Leaderboard' }]} value={view} onChange={setView} />
        {canManage && <Button onClick={() => setForm({ studentId: '', points: 1, reason: '', countsForHouse: false })}><FiPlus /> Give points</Button>}
      </div>
      <section className="ak-panel">
        <Toolbar><SearchInput value={q} onChange={setQ} placeholder="Find a student…" /></Toolbar>
        {!data ? <Loading /> : view === 'recent' ? (
          data.entries.filter((m) => match(m.student)).length === 0 ? <Empty icon={FiAward} text="No merits or demerits yet" /> : (
            <ul className="ak-list">
              {data.entries.filter((m) => match(m.student)).map((m) => (
                <li key={m._id}>
                  <StudentChip s={m.student} sub={`${m.reason} · ${formatDate(m.date)} · ${m.awardedByName}${m.countsForHouse ? ' · house points' : ''}`} />
                  <div className="ak-row-actions">
                    <Pill tone={m.points > 0 ? 'success' : 'danger'}>{m.points > 0 ? '+' : ''}{m.points}</Pill>
                    {m.canRemove && <Button size="sm" variant="danger-ghost" onClick={() => setRemoving(m)} aria-label="Take back"><FiTrash2 /></Button>}
                  </div>
                </li>
              ))}
            </ul>
          )
        ) : (
          <ol className="ak-list hs-board">
            {data.leaderboard.filter((r) => match(r.student)).map((r, i) => (
              <li key={r.student._id}>
                <div className="hs-board-who"><span className={`ak-rank is-${i + 1}`}>{i + 1}</span><StudentChip s={r.student} /></div>
                <div className="ak-row-actions">
                  <span className="ak-muted">+{r.merits} / −{r.demerits}</span>
                  <Pill tone={r.net > 0 ? 'success' : r.net < 0 ? 'danger' : 'neutral'}>{r.net > 0 ? '+' : ''}{r.net}</Pill>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      {form && (
        <Modal title="Give merit or demerit points" width={520} onClose={() => !busy && setForm(null)}
          footer={<><Button variant="ghost" onClick={() => setForm(null)} disabled={busy}>Cancel</Button><Button onClick={save} disabled={busy || !form.studentId || !form.reason.trim() || !validPoints}>{busy ? 'Saving…' : 'Save'}</Button></>}>
          <Field label="Student" wide><HouseStudentSelect value={form.studentId} onChange={(v) => setForm((f) => ({ ...f, studentId: v }))} autoFocus /></Field>
          <Field label="Points" hint="Positive for a merit, negative for a demerit (−50 to 50)" wide>
            <div className="hs-points">
              {QUICK.map((p) => <button key={p} type="button" className={`hs-point${points === p ? ' is-active' : ''}${p < 0 ? ' is-neg' : ''}`} onClick={() => setForm((f) => ({ ...f, points: p }))}>{p > 0 ? `+${p}` : p}</button>)}
              <input className="ak-input hs-point-input" type="number" min={-50} max={50} step={1} value={form.points} onChange={(e) => setForm((f) => ({ ...f, points: e.target.value }))} aria-label="Points" />
            </div>
          </Field>
          <Field label="Reason" hint="The student sees this on their profile" wide><input className="ak-input" value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} maxLength={300} placeholder={points < 0 ? 'Late for prep' : 'Cleanest cubicle this week'} /></Field>
          <label className="hs-check"><input type="checkbox" checked={form.countsForHouse} onChange={(e) => setForm((f) => ({ ...f, countsForHouse: e.target.checked }))} /> Also add these points to the house total</label>
        </Modal>
      )}
      {removing && <ConfirmDialog title="Take these points back?" message={`${removing.student.name}: ${removing.points > 0 ? '+' : ''}${removing.points} for “${removing.reason}”${removing.countsForHouse ? '. The house total will change too.' : ''}`} confirmLabel="Take back" danger busy={busy} onConfirm={remove} onCancel={() => setRemoving(null)} />}
    </>
  )
}
