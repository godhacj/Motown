import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { FiCheck, FiSave } from 'react-icons/fi'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Button, Pill, Toolbar, SearchInput, Loading, Empty, Tabs } from '../../../components/admin/AdminKit'
import { formatDate } from '../../../components/admin/adminUtils'
import StudentChip from './StudentChip'
import { useHouse, ROLL_STATUS, todayStr, fullName } from './shared'

const ORDER = ['present', 'absent', 'exeat', 'sick', 'excused']

/** Morning / evening roll call: one tap per student, then save. */
export default function RollCall() {
  const { apiFetch } = useAdminAuth()
  const { houseId, canManage, notify } = useHouse()
  const [view, setView] = useState('take')
  const [date, setDate] = useState(todayStr())
  const [session, setSession] = useState(() => (new Date().getHours() < 12 ? 'morning' : 'evening'))
  const [sheet, setSheet] = useState(null)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const [history, setHistory] = useState(null)

  const load = useCallback(() => {
    setSheet(null)
    apiFetch(`/api/admin/house-ops/${houseId}/rollcall?date=${date}&session=${session}`)
      .then((d) => { setSheet(d); setDirty(false) })
      .catch((e) => notify('error', e.message))
  }, [apiFetch, houseId, date, session, notify])
  useEffect(load, [load])

  useEffect(() => {
    if (view !== 'history') return
    setHistory(null)
    apiFetch(`/api/admin/house-ops/${houseId}/rollcall/history?days=14`)
      .then((d) => setHistory(d.history || []))
      .catch((e) => notify('error', e.message))
  }, [apiFetch, houseId, view, notify])

  const mark = (id, status) => {
    if (!canManage) return
    setDirty(true)
    setSheet((s) => ({ ...s, entries: s.entries.map((e) => (e.student._id === id ? { ...e, status } : e)) }))
  }
  const setNote = (id, note) => { setDirty(true); setSheet((s) => ({ ...s, entries: s.entries.map((e) => (e.student._id === id ? { ...e, note } : e)) })) }
  const allPresent = () => { setDirty(true); setSheet((s) => ({ ...s, entries: s.entries.map((e) => (e.onExeat ? e : { ...e, status: 'present' })) })) }

  const save = async () => {
    setBusy(true)
    try {
      const r = await apiFetch(`/api/admin/house-ops/${houseId}/rollcall`, { method: 'PUT', body: JSON.stringify({ date, session, entries: sheet.entries.map((e) => ({ studentId: e.student._id, status: e.status, note: e.note })) }) })
      notify('success', `Roll call saved — ${r.counts.present} present, ${r.counts.absent} absent`)
      setSheet((s) => ({ ...s, taken: true, takenByName: r.takenByName, updatedAt: r.updatedAt }))
      setDirty(false)
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  const counts = useMemo(() => ORDER.reduce((o, k) => ({ ...o, [k]: (sheet?.entries || []).filter((e) => e.status === k).length }), {}), [sheet])
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase()
    return (sheet?.entries || []).filter((e) => !n || [fullName(e.student), e.student.studentId].join(' ').toLowerCase().includes(n))
  }, [sheet, q])

  return (
    <>
      <Tabs tabs={[{ id: 'take', label: 'Take roll call' }, { id: 'history', label: 'Last 14 days' }]} value={view} onChange={setView} />
      {view === 'take' ? (
        <section className="ak-panel">
          <Toolbar>
            <input className="ak-input hs-date" type="date" value={date} max={todayStr()} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Date" />
            <div className="hs-seg" role="radiogroup" aria-label="Session">
              {['morning', 'evening'].map((s) => <button key={s} type="button" role="radio" aria-checked={session === s} className={session === s ? 'is-active' : ''} onClick={() => setSession(s)}>{s[0].toUpperCase() + s.slice(1)}</button>)}
            </div>
            <SearchInput value={q} onChange={setQ} placeholder="Find a student…" />
          </Toolbar>
          {!sheet ? <Loading /> : sheet.entries.length === 0 ? <Empty text="No students in this house" /> : (
            <>
              <div className="hs-roll-bar">
                <div className="hs-roll-counts">
                  {ORDER.map((k) => <span key={k}><Pill tone={ROLL_STATUS[k].tone}>{counts[k]}</Pill> {ROLL_STATUS[k].label}</span>)}
                </div>
                <span className="ak-muted">{sheet.taken ? `Saved by ${sheet.takenByName}${dirty ? ' · unsaved changes' : ''}` : 'Not taken yet — everyone starts as present'}</span>
              </div>
              <ul className="hs-roll">
                {shown.map((e) => (
                  <li key={e.student._id} className={`is-${e.status}`}>
                    <StudentChip s={e.student} sub={e.onExeat ? 'On an approved exeat' : undefined} />
                    <div className="hs-roll-marks" role="radiogroup" aria-label={`${fullName(e.student)} status`}>
                      {ORDER.map((k) => (
                        <button key={k} type="button" role="radio" aria-checked={e.status === k} aria-label={ROLL_STATUS[k].label} title={ROLL_STATUS[k].label}
                          className={`hs-mark is-${k}${e.status === k ? ' is-active' : ''}`} onClick={() => mark(e.student._id, k)} disabled={!canManage}>
                          {ROLL_STATUS[k].short}
                        </button>
                      ))}
                    </div>
                    {(e.status === 'absent' || e.status === 'sick' || e.status === 'excused' || e.note) && canManage && (
                      <input className="ak-input hs-roll-note" value={e.note || ''} onChange={(ev) => setNote(e.student._id, ev.target.value)} placeholder="Note (optional)" aria-label={`Note for ${fullName(e.student)}`} maxLength={200} />
                    )}
                  </li>
                ))}
              </ul>
              {canManage && (
                <div className="hs-sticky-save">
                  <Button variant="ghost" onClick={allPresent} disabled={busy}><FiCheck /> All present</Button>
                  <Button onClick={save} disabled={busy || (!dirty && sheet.taken)}><FiSave /> {busy ? 'Saving…' : sheet.taken ? 'Save changes' : 'Save roll call'}</Button>
                </div>
              )}
            </>
          )}
        </section>
      ) : (
        <section className="ak-panel">
          {!history ? <Loading /> : history.length === 0 ? <Empty text="No roll calls in the last 14 days" /> : (
            <ul className="ak-list hs-history">
              {history.map((h) => (
                <li key={h.date + h.session}>
                  <div>
                    <strong>{formatDate(h.date)} · <span style={{ textTransform: 'capitalize' }}>{h.session}</span></strong>
                    <span>{h.absent.length ? `Absent: ${h.absent.map((s) => s.name).join(', ')}` : 'Nobody absent'} · by {h.takenByName}</span>
                  </div>
                  <div className="ak-row-actions">
                    {ORDER.filter((k) => k !== 'present' && h.counts[k]).map((k) => <Pill key={k} tone={ROLL_STATUS[k].tone}>{h.counts[k]} {ROLL_STATUS[k].label.toLowerCase()}</Pill>)}
                    <Button size="sm" variant="ghost" onClick={() => { setDate(h.date); setSession(h.session); setView('take') }}>Open</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  )
}
