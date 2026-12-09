import React, { useCallback, useEffect, useState } from 'react'
import { FiCheckCircle, FiAlertTriangle, FiClipboard, FiLogOut, FiBookOpen, FiFlag } from 'react-icons/fi'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Stats, DataTable, Pill, Loading, Button } from '../../../components/admin/AdminKit'
import { formatDate } from '../../../components/admin/adminUtils'

/**
 * At-a-glance view. One house: today's checklist. Several houses (senior,
 * management, domestic): a table comparing them; clicking a row opens it.
 */
export default function HouseOverview({ notify, houseId, onOpenHouse, goTo }) {
  const { apiFetch } = useAdminAuth()
  const [houses, setHouses] = useState(null)

  const load = useCallback(() => {
    apiFetch('/api/admin/house-ops/summary')
      .then((d) => setHouses(d.houses || []))
      .catch((e) => { notify('error', e.message); setHouses([]) })
  }, [apiFetch, notify])
  useEffect(load, [load])

  if (!houses) return <Loading variant="cards" count={4} />

  const one = houseId ? houses.find((h) => h._id === houseId) : null

  if (one) {
    const todo = [
      !one.rollCallToday && { icon: FiClipboard, tone: 'warning', text: 'Today’s roll call hasn’t been taken', action: 'Take roll call', to: 'rollcall' },
      one.pendingExeats > 0 && { icon: FiLogOut, tone: 'warning', text: `${one.pendingExeats} exeat request${one.pendingExeats > 1 ? 's' : ''} waiting for you`, action: 'Review', to: 'exeats' },
      one.overdue > 0 && { icon: FiAlertTriangle, tone: 'danger', text: `${one.overdue} student${one.overdue > 1 ? 's are' : ' is'} overdue back from exeat`, action: 'See who', to: 'exeats' },
      one.openReferrals > 0 && { icon: FiFlag, tone: 'neutral', text: `${one.openReferrals} discipline record${one.openReferrals > 1 ? 's' : ''} waiting for the Domestic office`, action: 'Logbook', to: 'logbook' },
    ].filter(Boolean)
    return (
      <>
        <Stats items={[
          { label: 'Students', value: one.students },
          { label: 'House points', value: one.points, tone: 'success' },
          { label: 'Out on exeat', value: one.outNow },
          { label: 'Absences this week', value: one.absencesThisWeek, tone: one.absencesThisWeek ? 'warning' : undefined },
        ]} />
        <section className="ak-panel">
          <h2>Today</h2>
          {todo.length === 0 ? (
            <p className="hs-allclear"><FiCheckCircle aria-hidden="true" /> All caught up — roll call taken and no requests waiting.</p>
          ) : (
            <ul className="hs-todo">
              {todo.map((t) => (
                <li key={t.text} className={`is-${t.tone}`}>
                  <t.icon aria-hidden="true" />
                  <span>{t.text}</span>
                  <Button size="sm" variant="ghost" onClick={() => goTo(t.to)}>{t.action}</Button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="ak-panel">
          <h2>This week</h2>
          <div className="hs-week">
            <div><strong>+{one.meritsThisWeek}</strong><span>merit points given</span></div>
            <div><strong>−{one.demeritsThisWeek}</strong><span>demerit points</span></div>
            <div><strong>{one.logsThisWeek}</strong><span>logbook records</span></div>
            <div><strong>{one.latestRollCall ? formatDate(one.latestRollCall.date) : '—'}</strong><span>last roll call{one.latestRollCall ? ` (${one.latestRollCall.session})` : ''}</span></div>
          </div>
          <div className="hs-week-actions">
            <Button variant="ghost" onClick={() => goTo('logbook')}><FiBookOpen /> File a record</Button>
          </div>
        </section>
      </>
    )
  }

  const sum = (k) => houses.reduce((n, h) => n + (h[k] || 0), 0)
  const columns = [
    { key: 'name', label: 'House', className: 'is-primary', render: (h) => <div className="ak-thumb-cell"><div><strong>{h.name}</strong><span style={{ textTransform: 'capitalize' }}>{[h.type, h.gender].filter(Boolean).join(' · ')} · {h.students} students</span></div></div> },
    { key: 'points', label: 'Points', render: (h) => <Pill tone="success">{h.points}</Pill> },
    { key: 'roll', label: 'Roll call', render: (h) => (h.rollCallToday ? <Pill tone="success">Taken today</Pill> : <Pill tone="warning">Not today</Pill>) },
    { key: 'absent', label: 'Absences (7d)', render: (h) => h.absencesThisWeek || '—' },
    { key: 'exeats', label: 'Exeats', render: (h) => <span>{h.outNow} out{h.overdue ? <> · <Pill tone="danger">{h.overdue} overdue</Pill></> : ''}{h.pendingExeats ? ` · ${h.pendingExeats} waiting` : ''}</span> },
    { key: 'logs', label: 'Logbook', render: (h) => <span>{h.logsThisWeek} this week{h.unacknowledged ? <> · <Pill tone="warning">{h.unacknowledged} unread</Pill></> : ''}</span> },
    { key: 'ref', label: 'To Domestic', render: (h) => (h.openReferrals ? <Pill tone="danger">{h.openReferrals}</Pill> : '—') },
  ]
  return (
    <>
      <Stats items={[
        { label: 'Houses', value: houses.length },
        { label: 'Out on exeat', value: sum('outNow') },
        { label: 'Overdue back', value: sum('overdue'), tone: sum('overdue') ? 'danger' : undefined },
        { label: 'No roll call today', value: houses.filter((h) => !h.rollCallToday).length, tone: 'warning' },
      ]} />
      <section className="ak-panel">
        <h2>All houses</h2>
        <DataTable columns={columns} rows={houses} onRowClick={onOpenHouse ? (h) => onOpenHouse(h._id) : undefined} empty="No houses" />
      </section>
    </>
  )
}
