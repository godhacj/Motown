import React, { useCallback, useEffect, useState } from 'react'
import { FiChevronLeft, FiChevronRight, FiFileText, FiExternalLink } from 'react-icons/fi'
import { MdFingerprint } from 'react-icons/md'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Button, Toolbar, SearchInput, DataTable, Modal, Field, Pill, Loading, Empty } from '../../../components/admin/AdminKit'
import { mediaUrl } from '../../../components/admin/adminUtils'

const STATUSES = ['Pending', 'Admitted', 'Waitlisted', 'Rejected']
const TONE = { Pending: 'accent', Admitted: 'success', Waitlisted: 'warning', Rejected: 'danger' }
const PROGRAMS = ['General Science', 'General Arts', 'Home Economics', 'Visual Arts', 'Agriculture']
const FORMS = ['SHS 1', 'SHS 2', 'SHS 3']

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const fullName = (s) => [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ')
const ageOf = (dob) => {
  if (!dob) return null
  const b = new Date(dob); const n = new Date()
  return n.getFullYear() - b.getFullYear() - (n < new Date(n.getFullYear(), b.getMonth(), b.getDate()) ? 1 : 0)
}

function Photo({ src, name, size = 36 }) {
  const url = mediaUrl(src)
  return url
    ? <img src={url} alt="" className="adm-photo" style={{ width: size, height: size }} />
    : <span className="adm-photo adm-photo--init" style={{ width: size, height: size }}>{(name || '?').slice(0, 1)}</span>
}

const columns = [
  { key: 'name', label: 'Applicant', className: 'is-primary', render: (s) => (
    <div className="ak-thumb-cell"><Photo src={s.passportPhoto} name={s.firstName} /><div><strong>{fullName(s)}</strong><span>{s.studentId} · BECE {s.jhsIndex || '—'}</span></div></div>
  ) },
  { key: 'program', label: 'Programme', render: (s) => s.program || '—' },
  { key: 'campus', label: 'Campus', render: (s) => s.campus || '—' },
  { key: 'previousSchool', label: 'JHS', render: (s) => s.previousSchool || '—' },
  { key: 'submitted', label: 'Submitted', render: (s) => fmtDate(s.admission?.submittedAt) },
  { key: 'status', label: 'Status', render: (s) => <Pill tone={TONE[s.admission?.status]}>{s.admission?.status || '—'}</Pill> },
]

function Row({ label, children }) {
  return <div className="adm-row"><span>{label}</span><div>{children || '—'}</div></div>
}

function Section({ title, children }) {
  return <section className="adm-section"><h4>{title}</h4>{children}</section>
}

function ApplicationDetail({ id, onClose, onDecided, notify }) {
  const { apiFetch } = useAdminAuth()
  const [app, setApp] = useState(null)
  const [error, setError] = useState(null)
  const [decision, setDecision] = useState({ status: '', note: '', classLevel: 'SHS 1', housingGender: '' })
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState(null)

  useEffect(() => {
    let on = true
    apiFetch(`/api/admin/data/applications/${id}`)
      .then((d) => {
        if (!on) return
        setApp(d)
        setDecision((x) => ({ ...x, status: d.admission?.status || 'Pending', note: d.admission?.note || '', housingGender: d.admission?.housingPool || '' }))
      })
      .catch((e) => on && setError(e.message))
    return () => { on = false }
  }, [apiFetch, id])

  const admitted = app?.admission?.status === 'Admitted'
  const admitting = decision.status === 'Admitted' && !admitted
  const needsPool = admitting && app?.campus === 'Boarding' && app?.gender === 'Prefer not to say' && !app?.house
  const changed = app && (decision.status !== app.admission?.status || decision.note.trim() !== (app.admission?.note || ''))

  const save = async () => {
    setFormError(null)
    if (needsPool && !decision.housingGender) { setFormError('Choose which boarding houses (boys or girls) this applicant joins.'); return }
    setBusy(true)
    try {
      const body = { status: decision.status, note: decision.note }
      if (admitting) { body.classLevel = decision.classLevel; if (needsPool) body.housingGender = decision.housingGender }
      const d = await apiFetch(`/api/admin/data/applications/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
      const who = fullName(app)
      notify('success', decision.status === 'Admitted' && !admitted
        ? `${who} admitted${d.assignedHouse ? ` and placed in ${d.assignedHouse}` : ''}. They can now sign in to the student portal.`
        : `${who} marked ${decision.status}.`)
      onDecided(d.application)
      onClose()
    } catch (e) { setFormError(e.message) }
    finally { setBusy(false) }
  }

  const footer = app && (
    <>
      <Button variant="ghost" onClick={onClose} disabled={busy}>Close</Button>
      {!admitted && <Button onClick={save} disabled={busy || !changed}>{busy ? 'Saving…' : 'Save decision'}</Button>}
    </>
  )

  return (
    <Modal title={app ? fullName(app) : 'Application'} subtitle={app ? `${app.studentId} · submitted ${fmtDate(app.admission?.submittedAt)}` : 'Admissions'} width={860} onClose={() => !busy && onClose()} footer={footer}>
      {error ? <Empty text={error} /> : !app ? <Loading /> : (
        <div className="adm-detail">
          <div className="adm-head">
            <Photo src={app.passportPhoto} name={app.firstName} size={96} />
            <div>
              <Pill tone={TONE[app.admission?.status]}>{app.admission?.status}</Pill>
              <p className="adm-head__line">{app.program} · {app.campus}{app.house ? ` · ${app.house}` : ''}{app.classLevel ? ` · ${app.classLevel}` : ''}</p>
              <p className="adm-head__line ak-muted">
                <MdFingerprint aria-hidden="true" /> {app.passkeyCount ? `Fingerprint registered (${app.passkeyCount})` : 'No fingerprint registered'}
              </p>
              {app.admission?.decidedAt && <p className="adm-head__line ak-muted">Last decision {fmtDate(app.admission.decidedAt)} by {app.admission.decidedBy || 'Admissions'}</p>}
            </div>
          </div>

          <Section title="Decision">
            {admitted
              ? <p className="ak-muted adm-p">This applicant has been admitted. Edit their record from the Students section.</p>
              : (
                <div className="adm-decide">
                  <div className="adm-choices" role="radiogroup" aria-label="Decision">
                    {STATUSES.map((s) => (
                      <button key={s} type="button" role="radio" aria-checked={decision.status === s}
                        className={`adm-choice adm-choice--${TONE[s]}${decision.status === s ? ' is-on' : ''}`}
                        onClick={() => setDecision((x) => ({ ...x, status: s }))}>{s === 'Admitted' ? 'Admit' : s === 'Waitlisted' ? 'Waitlist' : s === 'Rejected' ? 'Reject' : 'Pending'}</button>
                    ))}
                  </div>
                  {admitting && (
                    <div className="adm-decide__row">
                      <Field label="Start in form">
                        <select className="ak-input" value={decision.classLevel} onChange={(e) => setDecision((x) => ({ ...x, classLevel: e.target.value }))}>
                          {FORMS.map((f) => <option key={f}>{f}</option>)}
                        </select>
                      </Field>
                      {needsPool && (
                        <Field label="Boarding houses" hint="The applicant chose “Prefer not to say”.">
                          <select className="ak-input" value={decision.housingGender} onChange={(e) => setDecision((x) => ({ ...x, housingGender: e.target.value }))}>
                            <option value="">Choose…</option><option value="Male">Boys' houses</option><option value="Female">Girls' houses</option>
                          </select>
                        </Field>
                      )}
                    </div>
                  )}
                  <Field label="Message to the applicant" hint="Shown on their status page when they sign in." wide>
                    <textarea className="ak-input" rows={3} maxLength={1000} value={decision.note} onChange={(e) => setDecision((x) => ({ ...x, note: e.target.value }))}
                      placeholder={decision.status === 'Admitted' ? 'e.g. Report to school on 12 January with your admission letter.' : 'Optional'} />
                  </Field>
                  {admitting && <p className="ak-muted adm-p">Admitting activates the account{app.campus === 'Boarding' && !app.house ? ', places them in a boarding house at random' : ''} and opens their clearance record. This can't be undone here.</p>}
                  {formError && <p className="adm-error" role="alert">{formError}</p>}
                </div>
              )}
          </Section>

          <Section title="Personal">
            <Row label="Date of birth">{app.dob ? `${fmtDate(app.dob)} (age ${ageOf(app.dob)})` : null}</Row>
            <Row label="Gender">{app.gender}{app.admission?.housingPool ? ` · boarding pool: ${app.admission.housingPool}` : ''}</Row>
            <Row label="Nationality">{app.nationality}</Row>
            <Row label="Hometown">{app.hometown}</Row>
            <Row label="Place of birth">{app.placeOfBirth}</Row>
            <Row label="Ethnic group">{app.ethnicGroup}</Row>
            <Row label="Denomination">{app.denomination}</Row>
            <Row label="Home address">{app.homeAddress}{app.poBox ? ` · ${app.poBox}` : ''}</Row>
            <Row label="Email">{app.email}</Row>
            <Row label="Disability">{app.disability ? (app.disabilityNote || 'Yes') : 'None'}</Row>
          </Section>

          <Section title="Guardians">
            {(app.guardians || []).length === 0 ? <p className="ak-muted adm-p">None listed.</p> : app.guardians.map((g, i) => (
              <div key={i} className="adm-card">
                <strong>{g.name}</strong> <span className="ak-muted">({g.relation})</span>
                <div className="ak-muted">{[g.phone, g.email, g.occupation].filter(Boolean).join(' · ')}</div>
                {g.address && <div className="ak-muted">{g.address}</div>}
              </div>
            ))}
          </Section>

          <Section title="Junior high school">
            <Row label="School">{app.previousSchool}{app.previousSchoolLocation ? `, ${app.previousSchoolLocation}` : ''}</Row>
            <Row label="BECE index">{app.jhsIndex}</Row>
            {(app.beceResults || []).length > 0 && (
              <table className="adm-bece">
                <thead><tr><th>Subject</th><th>Grade</th></tr></thead>
                <tbody>{app.beceResults.map((r, i) => <tr key={i}><td>{r.subject}</td><td>{r.grade}</td></tr>)}</tbody>
              </table>
            )}
          </Section>

          {((app.records || []).length > 0 || (app.documents || []).length > 0) && (
            <Section title="Records & documents">
              {(app.records || []).map((r, i) => (
                <div key={i} className="adm-card"><strong>{r.title}</strong>{r.year && <span className="ak-muted"> · {r.year}</span>}{r.description && <div className="ak-muted">{r.description}</div>}</div>
              ))}
              {(app.documents || []).length > 0 && (
                <ul className="adm-docs">
                  {app.documents.map((d, i) => (
                    <li key={i}><a href={mediaUrl(d.url)} target="_blank" rel="noreferrer"><FiFileText aria-hidden="true" /> {d.name || `Document ${i + 1}`} <FiExternalLink aria-hidden="true" /></a></li>
                  ))}
                </ul>
              )}
            </Section>
          )}

          <Section title="Essays">
            <h5 className="adm-essay-q">Why Achimota?</h5>
            <p className="adm-essay">{app.essayWhy || '—'}</p>
            <h5 className="adm-essay-q">About me</h5>
            <p className="adm-essay">{app.essayPersonality || '—'}</p>
          </Section>
        </div>
      )}
    </Modal>
  )
}

/** Admissions: online applications, filtered by status, with a decision form. */
export default function Applications({ notify }) {
  const { apiFetch } = useAdminAuth()
  const [rows, setRows] = useState([])
  const [counts, setCounts] = useState({})
  const [status, setStatus] = useState('Pending')
  const [program, setProgram] = useState('')
  const [campus, setCampus] = useState('')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(1)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [openId, setOpenId] = useState(null)

  const load = useCallback(() => {
    setLoading(true)
    const params = new URLSearchParams({ page, limit: 25 })
    if (status) params.set('status', status)
    if (program) params.set('program', program)
    if (campus) params.set('campus', campus)
    if (q.trim()) params.set('q', q.trim())
    apiFetch(`/api/admin/data/applications?${params}`)
      .then((d) => { setRows(d.applications || []); setCounts(d.counts || {}); setTotal(d.total ?? 0); setPages(d.pages || 1) })
      .catch((e) => notify('error', e.message))
      .finally(() => setLoading(false))
  }, [apiFetch, page, status, program, campus, q, notify])

  useEffect(() => {
    const t = setTimeout(load, q ? 300 : 0)
    return () => clearTimeout(t)
  }, [load, q])

  const all = STATUSES.reduce((n, s) => n + (counts[s] || 0), 0)
  const chips = [{ id: '', label: 'All', n: all }, ...STATUSES.map((s) => ({ id: s, label: s, n: counts[s] || 0 }))]

  return (
    <section className="ak-panel">
      <div className="adm-chips" role="tablist" aria-label="Application status">
        {chips.map((c) => (
          <button key={c.id || 'all'} type="button" role="tab" aria-selected={status === c.id}
            className={`adm-chip${status === c.id ? ' is-on' : ''}`} onClick={() => { setStatus(c.id); setPage(1) }}>
            {c.label} <span className="adm-chip__n">{c.n}</span>
          </button>
        ))}
      </div>
      <Toolbar>
        <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1) }} placeholder="Name, application ID, BECE index or school…" />
        <select value={program} onChange={(e) => { setProgram(e.target.value); setPage(1) }} aria-label="Programme">
          <option value="">All programmes</option>{PROGRAMS.map((p) => <option key={p}>{p}</option>)}
        </select>
        <select value={campus} onChange={(e) => { setCampus(e.target.value); setPage(1) }} aria-label="Campus">
          <option value="">Boarding & day</option><option>Boarding</option><option>Day</option>
        </select>
      </Toolbar>
      <small className="ak-muted">{total} application{total === 1 ? '' : 's'}</small>
      {loading ? <Loading /> : (
        <DataTable columns={columns} rows={rows} onRowClick={(r) => setOpenId(r._id)}
          empty={q ? 'No matches' : status ? `No ${status.toLowerCase()} applications` : 'No applications yet'} />
      )}
      {pages > 1 && (
        <div className="ak-head">
          <span className="ak-muted">Page {page} of {pages}</span>
          <div className="ak-row-actions">
            <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page"><FiChevronLeft /></Button>
            <Button size="sm" variant="ghost" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} aria-label="Next page"><FiChevronRight /></Button>
          </div>
        </div>
      )}
      {openId && <ApplicationDetail id={openId} notify={notify} onClose={() => setOpenId(null)} onDecided={load} />}
    </section>
  )
}
