import React, { useMemo, useState } from 'react'
import { useHouse, fullName } from './shared'

/**
 * Pick a student of the current house. Type to narrow the list, then choose.
 * value: student _id ('' for none)
 */
export default function HouseStudentSelect({ value, onChange, label = 'Student', autoFocus }) {
  const { house } = useHouse()
  const [q, setQ] = useState('')
  const students = useMemo(() => {
    const n = q.trim().toLowerCase()
    return [...(house?.students || [])]
      .sort((a, b) => fullName(a).localeCompare(fullName(b)))
      .filter((s) => !n || s._id === value || [fullName(s), s.studentId, s.classLevel].join(' ').toLowerCase().includes(n))
  }, [house, q, value])
  return (
    <div className="hs-student-select">
      <input className="ak-input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a name or ID to narrow…" aria-label={`Search ${label.toLowerCase()}`} autoFocus={autoFocus} />
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} size={Math.min(6, Math.max(3, students.length + 1))}>
        <option value="">— Choose a student —</option>
        {students.map((s) => <option key={s._id} value={s._id}>{fullName(s)}{s.studentId ? ` · ${s.studentId}` : ''}{s.classLevel ? ` · ${s.classLevel}` : ''}</option>)}
      </select>
    </div>
  )
}
