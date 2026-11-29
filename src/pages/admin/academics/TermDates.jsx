import React, { useCallback, useEffect, useState } from 'react'
import { FiCalendar, FiSave } from 'react-icons/fi'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Button, Field, Toolbar, Loading, ConfirmDialog } from '../../../components/admin/AdminKit'
import { termLabel } from '../../../components/syllabus/syllabusMeta'

// Date → YYYY-MM-DD in local time (what <input type="date"> wants).
const toInput = (v) => {
  if (!v) return ''
  const d = new Date(v)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const weeksBetween = (a, b) => (a && b && b > a ? Math.ceil((new Date(b) - new Date(a) + 86400000) / (7 * 86400000)) : null)

function shiftYear(y, by) {
  const start = Number(String(y).slice(0, 4)) + by
  return `${start}/${String(start + 1).slice(-2)}`
}

/**
 * Academics → Term dates. The dates drive "this week" on every Syllabus page
 * and the behind-plan warnings on Coverage.
 */
export default function TermDates({ notify }) {
  const { apiFetch } = useAdminAuth()
  const [year, setYear] = useState('')
  const [rows, setRows] = useState([])
  const [current, setCurrent] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [leaving, setLeaving] = useState(null) // year shift waiting on discard confirm

  const load = useCallback((y) => {
    setLoading(true)
    apiFetch(`/api/admin/academics/syllabus/calendar${y ? `?year=${encodeURIComponent(y)}` : ''}`)
      .then((d) => {
        setYear(d.academicYear)
        setCurrent(d.current)
        setRows(d.terms.map((t) => ({ term: t.term, startDate: toInput(t.startDate), endDate: toInput(t.endDate) })))
        setDirty(false)
      })
      .catch((e) => notify('error', e.message))
      .finally(() => setLoading(false))
  }, [apiFetch, notify])

  useEffect(() => { load() }, [load])

  const set = (i, k) => (e) => { setDirty(true); setRows((list) => list.map((r, j) => (j === i ? { ...r, [k]: e.target.value } : r))) }

  const save = async () => {
    setBusy(true)
    try {
      await apiFetch('/api/admin/academics/syllabus/calendar', { method: 'PUT', body: JSON.stringify({ academicYear: year, terms: rows }) })
      notify('success', `Term dates for ${year} saved`)
      load(year)
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  const go = (by) => {
    if (dirty) return setLeaving(by)
    load(shiftYear(year, by))
  }

  return (
    <section className="ak-panel">
      <Toolbar>
        <Button variant="ghost" size="sm" onClick={() => go(-1)} disabled={loading} aria-label="Previous academic year">‹</Button>
        <strong className="td-year">{year || '…'}</strong>
        <Button variant="ghost" size="sm" onClick={() => go(1)} disabled={loading} aria-label="Next academic year">›</Button>
        <span className="ak-spacer" />
        {current && <span className="cov-week"><FiCalendar aria-hidden="true" /> Now: {current.source === 'calendar' ? termLabel(current) : `${current.term} ${current.academicYear} (estimated — no dates set)`}</span>}
      </Toolbar>
      <p className="ak-muted" style={{ margin: 0 }}>
        Week 1 starts on the first day of term. Students and teachers see the current week's topic, and Coverage flags classes two or more topics behind their plan. Leave both dates blank to clear a term.
      </p>

      {loading ? <Loading count={3} /> : (
        <div className="td-grid">
          {rows.map((r, i) => {
            const weeks = weeksBetween(r.startDate, r.endDate)
            return (
              <div key={r.term} className="td-term">
                <h3>{r.term}</h3>
                <Field label="First day"><input className="ak-input" type="date" value={r.startDate} onChange={set(i, 'startDate')} /></Field>
                <Field label="Last day"><input className="ak-input" type="date" value={r.endDate} min={r.startDate || undefined} onChange={set(i, 'endDate')} /></Field>
                <small className="ak-muted">{weeks ? `${weeks} weeks` : r.startDate || r.endDate ? 'Enter both dates' : 'Not set'}</small>
              </div>
            )
          })}
        </div>
      )}

      <div className="ak-toolbar" style={{ justifyContent: 'flex-end' }}>
        <Button onClick={save} disabled={busy || loading || !dirty}><FiSave /> {busy ? 'Saving…' : 'Save term dates'}</Button>
      </div>
      {leaving != null && (
        <ConfirmDialog
          title="Discard unsaved dates?"
          message={`Your changes to ${year} haven't been saved.`}
          confirmLabel="Discard"
          danger
          onConfirm={() => { const by = leaving; setLeaving(null); load(shiftYear(year, by)) }}
          onCancel={() => setLeaving(null)}
        />
      )}
    </section>
  )
}
