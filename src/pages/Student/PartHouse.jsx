import React, { useCallback, useEffect, useState } from 'react'
import { FiHome, FiStar, FiBell, FiLogOut, FiLogIn, FiMapPin, FiPhone, FiAlertCircle, FiCheckCircle, FiClock, FiX, FiSend, FiAward, FiUsers } from 'react-icons/fi'
import API from '../../config/api'
import { useSocket } from '../../contexts/SocketContext.jsx'
import '../../styles/Student/StudentHouse.css'

/*
 * Student → House. Tabs: Overview, Exeats, Merits, Notices.
 * Data: GET /api/house/me. Live: exeat-updated, merit-awarded, house-notice.
 */


const EXEAT = {
  pending: { label: 'Waiting for housemaster', icon: FiClock, tone: 'warn' },
  approved: { label: 'Approved', icon: FiCheckCircle, tone: 'ok' },
  out: { label: 'Signed out', icon: FiLogOut, tone: 'info' },
  returned: { label: 'Back in house', icon: FiLogIn, tone: 'muted' },
  declined: { label: 'Declined', icon: FiX, tone: 'bad' },
  cancelled: { label: 'Cancelled', icon: FiX, tone: 'muted' },
}

const when = (v) => (v ? new Date(v).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '')
const day = (v) => (v ? new Date(v).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const localInput = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16) }

async function readJson(res) {
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Something went wrong (${res.status})`)
  return data
}

function ExeatForm({ student, onSent, onCancel }) {
  const g = (student?.guardians || [])[0] || {}
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1); tomorrow.setHours(14, 0, 0, 0)
  const back = new Date(tomorrow); back.setDate(back.getDate() + 2); back.setHours(17, 0, 0, 0)
  const [f, setF] = useState({ from: localInput(tomorrow), to: localInput(back), reason: '', destination: '', guardianName: g.name || '', guardianPhone: g.phone || '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (e) => { setError(''); setF((x) => ({ ...x, [k]: e.target.value })) }

  const submit = async (e) => {
    e.preventDefault()
    if (new Date(f.to) <= new Date(f.from)) return setError('You must return after you leave')
    setBusy(true)
    try {
      const r = await fetch(`${API}/api/house/me/exeats`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...f, from: new Date(f.from).toISOString(), to: new Date(f.to).toISOString() }) })
      onSent(await readJson(r))
    } catch (err) { setError(err.message === 'Failed to fetch' ? 'Could not reach the school server. Try again.' : err.message) } finally { setBusy(false) }
  }

  return (
    <form className="sh-card sh-form" onSubmit={submit}>
      <h3>Ask to leave campus</h3>
      <p className="sh-muted">Your housemaster approves it, then signs you out when you leave and back in when you return.</p>
      <div className="sh-grid">
        <label><span>Leaving</span><input type="datetime-local" value={f.from} onChange={set('from')} required /></label>
        <label><span>Back by</span><input type="datetime-local" value={f.to} min={f.from} onChange={set('to')} required /></label>
      </div>
      <label><span>Reason</span><textarea rows={3} value={f.reason} onChange={set('reason')} maxLength={500} placeholder="e.g. Hospital appointment, family wedding" required /></label>
      <label><span>Where you’re going <em>optional</em></span><input value={f.destination} onChange={set('destination')} maxLength={120} placeholder="Town or address" /></label>
      <div className="sh-grid">
        <label><span>Guardian picking you up</span><input value={f.guardianName} onChange={set('guardianName')} maxLength={80} required /></label>
        <label><span>Their phone</span><input type="tel" value={f.guardianPhone} onChange={set('guardianPhone')} maxLength={30} required /></label>
      </div>
      {error && <p className="sh-error" role="alert"><FiAlertCircle /> {error}</p>}
      <div className="sh-actions">
        <button type="button" className="sh-btn" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="submit" className="sh-btn is-primary" disabled={busy || !f.reason.trim()}><FiSend /> {busy ? 'Sending…' : 'Send request'}</button>
      </div>
    </form>
  )
}

export default function PartHouse({ tab, student }) {
  const { socket } = useSocket() || {}
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [asking, setAsking] = useState(false)
  const [flash, setFlash] = useState('')

  const load = useCallback(() => {
    setError('')
    fetch(`${API}/api/house/me`).then(readJson).then(setData).catch((e) => setError(e.message))
  }, [])
  useEffect(load, [load])

  useEffect(() => {
    if (!socket) return
    const onExeat = (x) => setData((d) => d && ({ ...d, exeats: d.exeats.some((e) => String(e._id) === String(x._id)) ? d.exeats.map((e) => (String(e._id) === String(x._id) ? x : e)) : [x, ...d.exeats] }))
    const onMerit = (m) => setData((d) => d && ({ ...d, merits: { total: d.merits.total + m.points, entries: [m, ...d.merits.entries] } }))
    const onNotice = (n) => setData((d) => d && ({ ...d, notices: [n, ...d.notices] }))
    socket.on('exeat-updated', onExeat)
    socket.on('merit-awarded', onMerit)
    socket.on('house-notice', onNotice)
    return () => { socket.off('exeat-updated', onExeat); socket.off('merit-awarded', onMerit); socket.off('house-notice', onNotice) }
  }, [socket])

  const cancel = async (x) => {
    try {
      const r = await fetch(`${API}/api/house/me/exeats/${x._id}/cancel`, { method: 'PATCH' })
      const updated = await readJson(r)
      setData((d) => ({ ...d, exeats: d.exeats.map((e) => (e._id === updated._id ? updated : e)) }))
    } catch (err) { setFlash(err.message) }
  }

  if (error) return <div className="stu-part-content"><div className="sh-card sh-empty"><FiAlertCircle /><p>{error}</p><button type="button" className="sh-btn" onClick={load}>Try again</button></div></div>
  if (!data) return <div className="stu-part-content"><div className="sh-card sh-empty"><p>Loading your house…</p></div></div>
  if (!data.house) return <div className="stu-part-content"><div className="sh-card sh-empty"><FiHome /><p>You haven’t been placed in a house yet. Ask the school office.</p></div></div>

  const { house, dorm, myRoles, prefects, merits, notices, exeats } = data
  const active = exeats.filter((e) => ['pending', 'approved', 'out'].includes(e.status))
  const past = exeats.filter((e) => !['pending', 'approved', 'out'].includes(e.status))

  return (
    <div className="stu-part-content sh">
      {(tab === 'Overview' || !tab) && (
        <>
          <div className="sh-hero">
            <FiHome aria-hidden="true" />
            <div>
              <h2>{house.name}</h2>
              <p>{[house.type, house.gender, house.compound && `${house.compound} compound`].filter(Boolean).join(' · ')}</p>
            </div>
            <div className="sh-hero-points"><strong>{house.points}</strong><span>house points</span></div>
          </div>
          <div className="sh-tiles">
            <div className="sh-tile"><FiHome /><strong>{dorm ? dorm.name : '—'}</strong><span>{dorm ? (dorm.bed ? `Bed ${dorm.bed}` : 'Dormitory') : 'No bed assigned yet'}</span></div>
            <div className={`sh-tile ${merits.total < 0 ? 'is-bad' : 'is-ok'}`}><FiStar /><strong>{merits.total > 0 ? '+' : ''}{merits.total}</strong><span>your merit points</span></div>
            <div className="sh-tile"><FiLogOut /><strong>{active.length}</strong><span>active exeat{active.length === 1 ? '' : 's'}</span></div>
          </div>
          {myRoles.length > 0 && <p className="sh-role"><FiAward /> You are <strong>{myRoles.join(' and ')}</strong></p>}
          {notices[0] && (
            <div className={`sh-card sh-notice${notices[0].priority === 'urgent' ? ' is-urgent' : ''}`}>
              <span className="sh-kicker"><FiBell /> Latest notice · {day(notices[0].createdAt)}</span>
              <h3>{notices[0].title}</h3>
              <p>{notices[0].body}</p>
            </div>
          )}
          <div className="sh-card">
            <h3><FiUsers /> House prefects</h3>
            {prefects.length === 0 ? <p className="sh-muted">None appointed yet.</p> : (
              <ul className="sh-list">{prefects.map((p, i) => <li key={i}><span>{p.name}{p.classLevel ? <small> · {p.classLevel}</small> : null}</span><em>{p.role}</em></li>)}</ul>
            )}
            {house.housemaster && <p className="sh-muted">Housemaster: {house.housemaster}</p>}
          </div>
        </>
      )}

      {tab === 'Exeats' && (
        <>
          {flash && <p className="sh-error" role="alert"><FiAlertCircle /> {flash}</p>}
          {asking ? (
            <ExeatForm student={student} onCancel={() => setAsking(false)} onSent={(x) => { setData((d) => ({ ...d, exeats: [x, ...d.exeats] })); setAsking(false) }} />
          ) : (
            <button type="button" className="sh-btn is-primary sh-cta" onClick={() => { setFlash(''); setAsking(true) }}><FiLogOut /> Ask for an exeat</button>
          )}
          {exeats.length === 0 && !asking && <div className="sh-card sh-empty"><FiLogOut /><p>No exeats yet.</p></div>}
          {[...active, ...past].map((x) => {
            const st = EXEAT[x.status] || EXEAT.pending
            const overdue = x.status === 'out' && new Date(x.to) < new Date()
            return (
              <div key={x._id} className={`sh-card sh-exeat${overdue ? ' is-overdue' : ''}`}>
                <div className="sh-exeat-top">
                  <span className={`sh-status is-${overdue ? 'bad' : st.tone}`}><st.icon /> {overdue ? 'Overdue — return now' : st.label}</span>
                  {['pending', 'approved'].includes(x.status) && <button type="button" className="sh-link" onClick={() => cancel(x)}>Cancel</button>}
                </div>
                <p className="sh-exeat-reason">{x.reason}</p>
                <div className="sh-facts">
                  <span><FiLogOut /> {when(x.from)}</span>
                  <span><FiLogIn /> {when(x.to)}</span>
                  {x.destination && <span><FiMapPin /> {x.destination}</span>}
                  {x.guardianName && <span><FiPhone /> {x.guardianName}</span>}
                </div>
                {x.decisionNote && <p className="sh-reply">{x.decidedByName ? `${x.decidedByName}: ` : ''}“{x.decisionNote}”</p>}
              </div>
            )
          })}
        </>
      )}

      {tab === 'Merits' && (
        <>
          <div className={`sh-total ${merits.total < 0 ? 'is-bad' : 'is-ok'}`}><strong>{merits.total > 0 ? '+' : ''}{merits.total}</strong><span>merit points in total</span></div>
          {merits.entries.length === 0 ? <div className="sh-card sh-empty"><FiStar /><p>No merits or demerits yet.</p></div> : (
            <div className="sh-card">
              <ul className="sh-list">
                {merits.entries.map((m) => (
                  <li key={m._id}>
                    <span>{m.reason}<small>{day(m.date)}{m.awardedByName ? ` · ${m.awardedByName}` : ''}</small></span>
                    <b className={m.points > 0 ? 'is-ok' : 'is-bad'}>{m.points > 0 ? '+' : ''}{m.points}</b>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {tab === 'Notices' && (
        notices.length === 0 ? <div className="sh-card sh-empty"><FiBell /><p>No notices from your house.</p></div> : notices.map((n) => (
          <div key={n._id} className={`sh-card sh-notice${n.priority === 'urgent' ? ' is-urgent' : ''}`}>
            <span className="sh-kicker">{n.priority === 'urgent' ? 'Urgent · ' : ''}{when(n.createdAt)}{n.createdByName ? ` · ${n.createdByName}` : ''}</span>
            <h3>{n.title}</h3>
            <p>{n.body}</p>
          </div>
        ))
      )}
    </div>
  )
}
