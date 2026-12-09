import React, { useCallback, useEffect, useState } from 'react'
import { FiPhone, FiMessageCircle, FiTrash2, FiPlus } from 'react-icons/fi'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Modal, Tabs, Pill, Button, Loading, Empty, Field } from '../../../components/admin/AdminKit'
import { formatDate } from '../../../components/admin/adminUtils'
import StudentChip from './StudentChip'
import { useHouse, EXEAT_STATUS, ROLL_STATUS, NOTE_CATEGORIES, dateTime } from './shared'

const waLink = (phone) => {
  const digits = String(phone || '').replace(/[^\d+]/g, '').replace(/^\+/, '')
  const intl = digits.startsWith('0') ? `233${digits.slice(1)}` : digits
  return `https://wa.me/${intl}`
}

/** Everything a housemaster needs about one student, in a modal. */
export default function StudentSheet({ studentId, onClose }) {
  const { apiFetch } = useAdminAuth()
  const { houseId, canManage, notify } = useHouse()
  const [data, setData] = useState(null)
  const [tab, setTab] = useState('overview')
  const [merit, setMerit] = useState(null)
  const [note, setNote] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    apiFetch(`/api/admin/house-ops/${houseId}/students/${studentId}`)
      .then(setData)
      .catch((e) => { notify('error', e.message); onClose() })
  }, [apiFetch, houseId, studentId, notify, onClose])
  useEffect(load, [load])

  const giveMerit = async () => {
    setBusy(true)
    try {
      await apiFetch(`/api/admin/house-ops/${houseId}/merits`, { method: 'POST', body: JSON.stringify({ studentId, points: Number(merit.points), reason: merit.reason, countsForHouse: merit.countsForHouse }) })
      notify('success', `${Number(merit.points) > 0 ? 'Merit' : 'Demerit'} recorded`)
      setMerit(null)
      load()
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  const addNote = async () => {
    setBusy(true)
    try {
      await apiFetch(`/api/admin/house-ops/${houseId}/students/${studentId}/notes`, { method: 'POST', body: JSON.stringify(note) })
      setNote(null)
      load()
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  const removeNote = async (id) => {
    try {
      await apiFetch(`/api/admin/house-ops/${houseId}/notes/${id}`, { method: 'DELETE' })
      load()
    } catch (err) { notify('error', err.message) }
  }

  const s = data?.student
  const tabs = [
    { id: 'overview', label: 'Overview' },
    { id: 'attendance', label: 'Roll call' },
    { id: 'merits', label: 'Merits', count: data?.merits?.length },
    { id: 'exeats', label: 'Exeats', count: data?.exeats?.length },
    ...(data?.notes ? [{ id: 'notes', label: 'Pastoral', count: data.notes.length }] : []),
    { id: 'records', label: 'DC & reports' },
  ]

  return (
    <Modal title={s ? `${s.firstName} ${s.lastName}` : 'Student'} subtitle={data ? [s.studentId, s.classLevel, s.program].filter(Boolean).join(' · ') : 'Loading…'} width={720} onClose={() => !busy && onClose()}>
      {!data ? <Loading /> : (
        <div className="hs-sheet">
          <div className="hs-sheet-head">
            <StudentChip s={{ ...s, name: `${s.firstName} ${s.lastName}`, photo: s.passportPhoto || s.avatar }} sub={[data.dorm ? `${data.dorm.name}${data.dorm.bed ? `, bed ${data.dorm.bed}` : ''}` : 'No bed assigned', data.prefectRole].filter(Boolean).join(' · ')} />
            <div className="hs-sheet-badges">
              <Pill tone={data.meritTotal >= 0 ? 'success' : 'danger'}>{data.meritTotal >= 0 ? '+' : ''}{data.meritTotal} merit</Pill>
              {s.status && <Pill tone={s.status === 'Active' ? 'success' : 'neutral'}>{s.status}</Pill>}
            </div>
          </div>
          {canManage && (
            <div className="hs-sheet-actions">
              <Button size="sm" variant="ghost" onClick={() => setMerit({ points: 2, reason: '', countsForHouse: false })}><FiPlus /> Merit / demerit</Button>
              <Button size="sm" variant="ghost" onClick={() => { setTab('notes'); setNote({ category: 'welfare', text: '' }) }}><FiPlus /> Pastoral note</Button>
            </div>
          )}
          {merit && (
            <div className="hs-inline-form">
              <div className="hs-points">
                {[-5, -2, -1, 1, 2, 5].map((p) => (
                  <button key={p} type="button" className={`hs-point${Number(merit.points) === p ? ' is-active' : ''}${p < 0 ? ' is-neg' : ''}`} onClick={() => setMerit((m) => ({ ...m, points: p }))}>{p > 0 ? `+${p}` : p}</button>
                ))}
              </div>
              <input className="ak-input" value={merit.reason} onChange={(e) => setMerit((m) => ({ ...m, reason: e.target.value }))} placeholder="Reason (the student will see this)" aria-label="Reason" autoFocus />
              <label className="hs-check"><input type="checkbox" checked={merit.countsForHouse} onChange={(e) => setMerit((m) => ({ ...m, countsForHouse: e.target.checked }))} /> Also count toward house points</label>
              <div className="hs-inline-actions">
                <Button size="sm" variant="ghost" onClick={() => setMerit(null)} disabled={busy}>Cancel</Button>
                <Button size="sm" onClick={giveMerit} disabled={busy || !merit.reason.trim()}>Save</Button>
              </div>
            </div>
          )}

          <Tabs tabs={tabs} value={tab} onChange={setTab} />

          {tab === 'overview' && (
            <div className="hs-sheet-grid">
              <section>
                <h3>Guardians</h3>
                {(s.guardians || []).length === 0 ? <p className="ak-muted">No guardian on record.</p> : (
                  <ul className="hs-guardians">
                    {s.guardians.map((g, i) => (
                      <li key={i}>
                        <div><strong>{g.name || 'Guardian'}</strong><span>{[g.relation, g.phone].filter(Boolean).join(' · ')}</span></div>
                        {g.phone && (
                          <div className="ak-row-actions">
                            <a className="ak-btn is-ghost is-sm" href={`tel:${g.phone}`} aria-label={`Call ${g.name || 'guardian'}`}><FiPhone /></a>
                            <a className="ak-btn is-ghost is-sm" href={waLink(g.phone)} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${g.name || 'guardian'}`}><FiMessageCircle /></a>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section>
                <h3>Last 30 roll calls</h3>
                <div className="hs-att-summary">
                  {Object.entries(ROLL_STATUS).map(([k, v]) => <span key={k}><Pill tone={v.tone}>{data.attendanceSummary[k] || 0}</Pill> {v.label}</span>)}
                </div>
                <h3>About</h3>
                <dl className="hs-facts">
                  {s.gender && <><dt>Gender</dt><dd>{s.gender}</dd></>}
                  {s.dob && <><dt>Born</dt><dd>{formatDate(s.dob)}</dd></>}
                  {s.campus && <><dt>Campus</dt><dd>{s.campus}</dd></>}
                  {s.hometown && <><dt>Hometown</dt><dd>{s.hometown}</dd></>}
                  {s.disability && <><dt>Needs</dt><dd>{s.disabilityNote || 'Has a disability on record'}</dd></>}
                </dl>
              </section>
            </div>
          )}

          {tab === 'attendance' && (data.attendance.length === 0 ? <Empty text="No roll calls recorded yet" /> : (
            <ul className="ak-list">
              {data.attendance.map((a) => (
                <li key={a.date + a.session}><div><strong>{formatDate(a.date)}</strong><span style={{ textTransform: 'capitalize' }}>{a.session}{a.note ? ` · ${a.note}` : ''}</span></div><Pill tone={ROLL_STATUS[a.status]?.tone}>{ROLL_STATUS[a.status]?.label || a.status}</Pill></li>
              ))}
            </ul>
          ))}

          {tab === 'merits' && (data.merits.length === 0 ? <Empty text="No merits or demerits yet" /> : (
            <ul className="ak-list">
              {data.merits.map((m) => (
                <li key={m._id}><div><strong>{m.reason}</strong><span>{formatDate(m.date)} · {m.awardedByName}{m.countsForHouse ? ' · counted for house' : ''}</span></div><Pill tone={m.points > 0 ? 'success' : 'danger'}>{m.points > 0 ? '+' : ''}{m.points}</Pill></li>
              ))}
            </ul>
          ))}

          {tab === 'exeats' && (data.exeats.length === 0 ? <Empty text="No exeats" /> : (
            <ul className="ak-list">
              {data.exeats.map((e) => (
                <li key={e._id}><div><strong>{e.reason}</strong><span>{dateTime(e.from)} → {dateTime(e.to)}{e.destination ? ` · ${e.destination}` : ''}</span></div><Pill tone={EXEAT_STATUS[e.status]?.tone}>{EXEAT_STATUS[e.status]?.label}</Pill></li>
              ))}
            </ul>
          ))}

          {tab === 'notes' && data.notes && (
            <>
              {canManage && note && (
                <div className="hs-inline-form">
                  <Field label="Kind">
                    <select value={note.category} onChange={(e) => setNote((n) => ({ ...n, category: e.target.value }))}>
                      {NOTE_CATEGORIES.map((c) => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)}
                    </select>
                  </Field>
                  <Field label="Note" hint="Only house staff and management can read pastoral notes." wide>
                    <textarea rows={3} value={note.text} onChange={(e) => setNote((n) => ({ ...n, text: e.target.value }))} autoFocus />
                  </Field>
                  <div className="hs-inline-actions">
                    <Button size="sm" variant="ghost" onClick={() => setNote(null)} disabled={busy}>Cancel</Button>
                    <Button size="sm" onClick={addNote} disabled={busy || !note.text.trim()}>Save note</Button>
                  </div>
                </div>
              )}
              {data.notes.length === 0 ? <Empty text="No pastoral notes" /> : (
                <ul className="hs-notes">
                  {data.notes.map((n) => (
                    <li key={n._id}>
                      <div className="hs-note-head"><Pill>{n.category}</Pill><span>{formatDate(n.createdAt)} · {n.createdByName}</span>
                        {n.canRemove && <button type="button" className="ak-icon-btn" onClick={() => removeNote(n._id)} aria-label="Delete note"><FiTrash2 /></button>}
                      </div>
                      <p>{n.text}</p>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {tab === 'records' && (
            <div className="hs-sheet-grid">
              <section>
                <h3>DC cases</h3>
                {data.dcCases.length === 0 ? <p className="ak-muted">None.</p> : (
                  <ul className="ak-list">{data.dcCases.map((c, i) => <li key={i}><div><strong>{c.title}</strong><span>{formatDate(c.date)}{c.resolution ? ` · ${c.resolution}` : ' · open'}</span></div><Pill tone={c.severity === 'Minor' ? 'warning' : 'danger'}>{c.severity}</Pill></li>)}</ul>
                )}
              </section>
              <section>
                <h3>Reports they sent</h3>
                {data.reports.length === 0 ? <p className="ak-muted">None (anonymous reports are not shown).</p> : (
                  <ul className="ak-list">{data.reports.map((r) => <li key={r._id}><div><strong>{r.subject}</strong><span>{r.type} · {formatDate(r.createdAt)}</span></div><Pill>{r.status}</Pill></li>)}</ul>
                )}
              </section>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
