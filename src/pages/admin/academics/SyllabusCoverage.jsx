import React, { useEffect, useMemo, useState } from 'react'
import { FiPlus, FiAlertTriangle, FiCalendar, FiClock } from 'react-icons/fi'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Button, Toolbar, Loading, Empty, Stats } from '../../../components/admin/AdminKit'
import { FORMS, TERMS, currentAcademicYear } from '../../../components/syllabus/syllabusMeta'

const CELL_LABEL = {
  published: 'Published',
  pending: 'Waiting for review',
  rejected: 'Changes requested',
  draft: 'Teacher draft',
  hidden: 'Hidden',
}

function yearOptions(current) {
  const start = Number(String(current || currentAcademicYear()).slice(0, 4))
  return [start + 1, start, start - 1, start - 2].map((y) => `${y}/${String(y + 1).slice(-2)}`)
}

function Cell({ cell, onOpen, onAdd, label }) {
  if (!cell) {
    return (
      <button type="button" className="cov-cell is-missing" onClick={onAdd} aria-label={`Write a syllabus for ${label}`}>
        <FiPlus aria-hidden="true" /> <span>No syllabus</span>
      </button>
    )
  }
  const tone = cell.behind ? 'behind' : cell.status
  return (
    <button type="button" className={`cov-cell is-${tone}`} onClick={onOpen} aria-label={`${label}: ${CELL_LABEL[cell.status]}${cell.behind ? ', behind plan' : ''}. Open`}>
      <span className="cov-cell__status">
        {cell.behind && <FiAlertTriangle aria-hidden="true" />}
        {cell.behind ? `${cell.expected - cell.done} behind` : CELL_LABEL[cell.status]}
      </span>
      {cell.live && cell.total > 0 && (
        <span className="cov-cell__bar" aria-hidden="true"><span style={{ width: `${cell.pct}%` }} /></span>
      )}
      <small>
        {cell.live && cell.total > 0 ? `${cell.done}/${cell.total} topics` : cell.status === 'pending' && cell.live === false ? 'Not live yet' : ''}
        {cell.program === 'All' ? ' · all programmes' : ''}
      </small>
      {cell.teacherName && <small className="cov-cell__teacher">{cell.teacherName}</small>}
    </button>
  )
}

/**
 * Academics → Coverage: which subjects have a syllabus for each form, and
 * which classes are behind their weekly plan, one programme at a time.
 */
export default function SyllabusCoverage({ notify, onOpen, onNew, onGoTermDates }) {
  const { apiFetch } = useAdminAuth()
  const [year, setYear] = useState('')
  const [term, setTerm] = useState('')
  const [program, setProgram] = useState('')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    // The first load fills in year/term/program; don't refetch for that.
    if (data && year === data.academicYear && term === data.term && program === data.program) return
    let cancelled = false
    setLoading(true)
    const params = new URLSearchParams()
    if (year) params.set('year', year)
    if (term) params.set('term', term)
    if (program) params.set('program', program)
    apiFetch(`/api/admin/academics/syllabus/coverage?${params}`)
      .then((d) => { if (cancelled) return; setData(d); if (!year) setYear(d.academicYear); if (!term) setTerm(d.term); if (!program) setProgram(d.program) })
      .catch((e) => { if (!cancelled) notify('error', e.message) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [apiFetch, notify, year, term, program]) // eslint-disable-line react-hooks/exhaustive-deps

  const totals = useMemo(() => (data?.summary || []).reduce((a, s) => ({
    slots: a.slots + s.slots, published: a.published + s.published, pending: a.pending + s.pending, behind: a.behind + s.behind, missing: a.missing + s.missing,
  }), { slots: 0, published: 0, pending: 0, behind: 0, missing: 0 }), [data])

  const isCurrent = data && data.current && data.academicYear === data.current.academicYear && data.term === data.current.term

  return (
    <section className="ak-panel cov">
      <Toolbar>
        <select value={year} onChange={(e) => setYear(e.target.value)} aria-label="Academic year">
          {yearOptions(data?.current?.academicYear).map((y) => <option key={y}>{y}</option>)}
        </select>
        <select value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Term">
          {TERMS.map((t) => <option key={t}>{t}</option>)}
        </select>
        <span className="ak-spacer" />
        {data?.calendarSet && data.week && (
          <span className="cov-week"><FiClock aria-hidden="true" /> {data.week > data.weeks ? 'Term finished' : `Week ${data.week} of ${data.weeks}`}</span>
        )}
      </Toolbar>

      {data && !data.calendarSet && (
        <div className="sv-note is-info">
          <strong><FiCalendar aria-hidden="true" /> No dates set for {data.term} {data.academicYear}</strong>
          Coverage still shows which syllabi exist, but “behind plan” needs the term's start and end dates.{' '}
          <Button size="sm" variant="ghost" onClick={onGoTermDates}>Set term dates</Button>
        </div>
      )}

      {loading && !data ? <Loading /> : !data ? <Empty text="Couldn't load coverage." /> : (
        <>
          <Stats items={[
            { label: 'Syllabi published', value: `${totals.published}/${totals.slots}` },
            { label: 'Missing', value: totals.missing, tone: totals.missing ? 'danger' : undefined },
            { label: 'Waiting for review', value: totals.pending, tone: totals.pending ? 'warning' : undefined },
            { label: 'Behind plan', value: data.calendarSet ? totals.behind : '—', tone: totals.behind ? 'warning' : undefined },
          ]} />

          <div className="cov-programs" role="tablist" aria-label="Programme">
            {data.summary.map((s) => {
              const pct = s.slots ? Math.round((s.published / s.slots) * 100) : 0
              return (
                <button
                  key={s.program} type="button" role="tab" aria-selected={s.program === data.program}
                  className={`cov-program${s.program === data.program ? ' is-active' : ''}`}
                  onClick={() => setProgram(s.program)}
                >
                  <strong>{s.program}</strong>
                  <span className="cov-cell__bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
                  <small>{s.published}/{s.slots} published{s.behind ? ` · ${s.behind} behind` : ''}{s.pending ? ` · ${s.pending} to review` : ''}</small>
                </button>
              )
            })}
          </div>

          <div className={`cov-table-wrap${loading ? ' is-loading' : ''}`}>
            <table className="cov-table">
              <caption className="ak-sr-only">{data.program} syllabus coverage, {data.term} {data.academicYear}</caption>
              <thead>
                <tr><th scope="col">Subject</th>{FORMS.map((f) => <th key={f} scope="col">{f}</th>)}</tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.subject}>
                    <th scope="row">
                      <span>{r.subject}</span>
                      <small>{r.core ? 'Core' : r.extra ? 'Not in subject list' : 'Elective'}</small>
                    </th>
                    {FORMS.map((f) => (
                      <td key={f}>
                        <Cell
                          cell={r.cells[f]}
                          label={`${r.subject} ${f}`}
                          onOpen={() => onOpen(r.cells[f].syllabusId)}
                          onAdd={() => onNew({ subject: r.subject, form: f, term: data.term, academicYear: data.academicYear, program: r.core ? 'All' : data.program })}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!data.rows.length && <Empty text="No subjects are set up for this programme yet." />}

          <ul className="cov-legend" aria-label="Legend">
            <li><i className="is-published" /> Published, on track</li>
            <li><i className="is-behind" /> 2+ topics behind the weekly plan</li>
            <li><i className="is-pending" /> Waiting for review</li>
            <li><i className="is-rejected" /> Changes requested</li>
            <li><i className="is-missing" /> No syllabus — click to write one</li>
          </ul>
          {!isCurrent && data.current && <p className="ak-muted">You're looking at {data.term} {data.academicYear}; the current term is {data.current.term} {data.current.academicYear}.</p>}
        </>
      )}
    </section>
  )
}
