import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  FiUsers, FiUploadCloud, FiSend, FiKey, FiPrinter, FiPlus, FiChevronLeft, FiChevronRight,
  FiSmartphone, FiMail, FiRefreshCw, FiUserCheck, FiInfo, FiTrash2,
} from 'react-icons/fi'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import {
  Button, Pill, Toolbar, SearchInput, DataTable, Stats, Modal, Field, Loading, Tabs, ConfirmDialog, Toggle,
} from '../../../components/admin/AdminKit'
import { formatDate } from '../../../components/admin/adminUtils'
import ImportTab from './placements/ImportTab'
import OutboxTab from './placements/OutboxTab'
import { printSlips } from './placements/slips'
import '../../../styles/admin/Data/Placements.css'

const PROGRAMMES = ['General Science', 'General Arts', 'Home Economics', 'Visual Arts', 'Agriculture']
const STATUS = {
  'awaiting-token': { label: 'No token yet', tone: 'neutral' },
  'token-issued': { label: 'Token issued', tone: 'accent' },
  used: { label: 'Applied', tone: 'success' },
}
const DELIVERY_TONE = { simulated: 'warning', sent: 'success', failed: 'danger', collected: 'success' }
const DELIVERY_LABEL = { simulated: 'demo', sent: 'sent', failed: 'failed', collected: 'collected' }
const EMPTY = { fullName: '', jhsIndex: '', gender: '', programme: '', residence: '', aggregate: '', jhsSchool: '', phone: '', email: '', notes: '' }

function DeliveryIcons({ p }) {
  return (
    <span className="pl-deliv">
      {p.token?.collectedAt && <span title={`Collected at the office ${formatDate(p.token.collectedAt)}`}><FiUserCheck /></span>}
      {p.phone && <span className={p.lastSms ? `is-${p.lastSms.status}` : 'is-none'} title={p.lastSms ? `SMS ${DELIVERY_LABEL[p.lastSms.status]} ${formatDate(p.lastSms.at)}` : `Has phone ${p.phone}, not texted`}><FiSmartphone /></span>}
      {p.email && <span className={p.lastEmail ? `is-${p.lastEmail.status}` : 'is-none'} title={p.lastEmail ? `Email ${DELIVERY_LABEL[p.lastEmail.status]} ${formatDate(p.lastEmail.at)}` : `Has email ${p.email}, not emailed`}><FiMail /></span>}
      {!p.phone && !p.email && !p.token?.collectedAt && <span className="ak-muted" title="No phone or email: the student must collect the token at the office">office</span>}
    </span>
  )
}

/** Big token display used when handing a token over at the desk. */
function TokenModal({ shown, onClose }) {
  if (!shown) return null
  return (
    <Modal title={shown.title} subtitle={shown.subtitle} width={520} onClose={onClose}
      footer={<><Button variant="ghost" onClick={() => printSlips(shown.tokens)}><FiPrinter /> Print slip{shown.tokens.length === 1 ? '' : 's'}</Button><Button onClick={onClose}>Done</Button></>}>
      {shown.note && <p className="ak-muted">{shown.note}</p>}
      <div className="pl-codes">
        {shown.tokens.slice(0, 30).map((t) => (
          <div key={t._id} className="pl-code">
            <span>{t.fullName} · {t.jhsIndex}</span>
            <strong>{t.code}</strong>
          </div>
        ))}
        {shown.tokens.length > 30 && <p className="ak-muted">…and {shown.tokens.length - 30} more. Print the slips to see them all.</p>}
      </div>
    </Modal>
  )
}

function PlacementForm({ value, onChange, disabled }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value })
  return (
    <div className="ak-form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
      <Field label="Full name *" wide><input className="ak-input" value={value.fullName || ''} onChange={set('fullName')} disabled={disabled} placeholder="As on the placement list" /></Field>
      <Field label="JHS index number *"><input className="ak-input" value={value.jhsIndex || ''} onChange={set('jhsIndex')} disabled={disabled} /></Field>
      <Field label="Gender"><select value={value.gender || ''} onChange={set('gender')} disabled={disabled}><option value="">—</option><option>Male</option><option>Female</option></select></Field>
      <Field label="Programme"><select value={value.programme || ''} onChange={set('programme')} disabled={disabled}><option value="">—</option>{PROGRAMMES.map((p) => <option key={p}>{p}</option>)}</select></Field>
      <Field label="Residential status"><select value={value.residence || ''} onChange={set('residence')} disabled={disabled}><option value="">—</option><option>Boarding</option><option>Day</option></select></Field>
      <Field label="Aggregate"><input className="ak-input" type="number" min="6" max="54" value={value.aggregate ?? ''} onChange={set('aggregate')} disabled={disabled} /></Field>
      <Field label="JHS attended"><input className="ak-input" value={value.jhsSchool || ''} onChange={set('jhsSchool')} disabled={disabled} /></Field>
      <Field label="Phone" hint="For sending the token by SMS"><input className="ak-input" type="tel" value={value.phone || ''} onChange={set('phone')} disabled={disabled} placeholder="e.g. 024 123 4567" /></Field>
      <Field label="Email"><input className="ak-input" type="email" value={value.email || ''} onChange={set('email')} disabled={disabled} /></Field>
      <Field label="Notes" wide><textarea rows={2} value={value.notes || ''} onChange={set('notes')} disabled={disabled} /></Field>
    </div>
  )
}

function PlacementRecord({ id, notify, onClose, onChanged, onShowTokens }) {
  const { apiFetch } = useAdminAuth()
  const [p, setP] = useState(null)
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState('')
  const [confirm, setConfirm] = useState(null)

  const load = useCallback(() => apiFetch(`/api/admin/placements/${id}`).then((d) => { setP(d); setForm(d) }).catch((e) => notify('error', e.message)), [apiFetch, id, notify])
  useEffect(() => { load() }, [load])

  const run = async (label, fn) => {
    setBusy(label)
    try { await fn() } catch (err) { notify('error', err.message) } finally { setBusy(''); setConfirm(null) }
  }

  const save = () => run('save', async () => {
    const body = Object.fromEntries(Object.keys(EMPTY).map((k) => [k, form[k] ?? '']))
    const saved = await apiFetch(`/api/admin/placements/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
    setP(saved); setForm(saved); notify('success', 'Saved'); onChanged()
  })
  const collect = () => run('collect', async () => {
    const r = await apiFetch(`/api/admin/placements/${id}/collect`, { method: 'POST', body: JSON.stringify({}) })
    setP(r.placement); onChanged()
    onShowTokens({ title: 'Hand this token over', subtitle: r.placement.fullName, note: 'Check the student’s placement form and ID before handing it over. The hand-over has been recorded.', tokens: [{ ...r.placement, code: r.code }] })
  })
  const reveal = () => run('reveal', async () => {
    const r = await apiFetch('/api/admin/placements/tokens/reveal', { method: 'POST', body: JSON.stringify({ ids: [id] }) })
    onShowTokens({ title: 'Admission token', subtitle: p.fullName, note: 'This view has been recorded in the audit log.', tokens: r.tokens })
  })
  const generate = (regenerate) => run('generate', async () => {
    const r = await apiFetch('/api/admin/placements/tokens/generate', { method: 'POST', body: JSON.stringify({ ids: [id], regenerate }) })
    await load(); onChanged()
    if (r.tokens.length) onShowTokens({ title: regenerate ? 'New token issued' : 'Token generated', subtitle: p.fullName, note: regenerate ? 'The old token no longer works. Give the student this one.' : null, tokens: r.tokens })
  })
  const send = (channel) => run(channel, async () => {
    const r = await apiFetch('/api/admin/placements/send', { method: 'POST', body: JSON.stringify({ ids: [id], channels: [channel] }) })
    if (r.failed) notify('error', r.errors[0]?.error || 'Sending failed')
    else notify('success', r.simulated ? `${channel === 'sms' ? 'SMS' : 'Email'} recorded in the demo outbox (not actually sent)` : 'Sent')
    await load(); onChanged()
  })
  const remove = () => run('delete', async () => {
    await apiFetch(`/api/admin/placements/${id}`, { method: 'DELETE' })
    notify('success', 'Removed'); onChanged(); onClose()
  })

  const used = p?.status === 'used'
  const dirty = p && form && Object.keys(EMPTY).some((k) => String(form[k] ?? '') !== String(p[k] ?? ''))

  return (
    <Modal title={p?.fullName || 'Placed student'} subtitle={p ? `Index ${p.jhsIndex}${p.placementYear ? ` · placement ${p.placementYear}` : ''}` : ''} width={820} onClose={() => !busy && onClose()}
      footer={p && !used ? (
        <>
          <Button variant="danger-ghost" onClick={() => setConfirm('delete')} disabled={!!busy}><FiTrash2 /> Remove</Button>
          <span style={{ flex: 1 }} />
          <Button variant="ghost" onClick={onClose} disabled={!!busy}>Close</Button>
          <Button onClick={save} disabled={!!busy || !dirty}>{busy === 'save' ? 'Saving…' : 'Save changes'}</Button>
        </>
      ) : <Button variant="ghost" onClick={onClose}>Close</Button>}>
      {!p ? <Loading /> : (
        <>
          <div className="pl-token-panel">
            <div>
              <Pill tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Pill>
              <p className="ak-muted">
                {used && <>Applied {formatDate(p.application?.submittedAt)} as <b>{p.application?.studentId || '—'}</b>. The token is spent.</>}
                {p.status === 'token-issued' && <>Token generated {formatDate(p.token.generatedAt)} by {p.token.generatedBy || '—'}{p.token.collectedAt ? `, collected at the office ${formatDate(p.token.collectedAt)}` : ''}.</>}
                {p.status === 'awaiting-token' && <>No token yet. Generate one, or issue it directly when the student visits.</>}
              </p>
            </div>
            {!used && (
              <div className="ak-row-actions pl-token-actions">
                <Button onClick={collect} disabled={!!busy}><FiUserCheck /> {busy === 'collect' ? 'Issuing…' : 'Issue at office'}</Button>
                {p.status === 'awaiting-token'
                  ? <Button variant="ghost" onClick={() => generate(false)} disabled={!!busy}><FiKey /> Generate</Button>
                  : <>
                      <Button variant="ghost" onClick={reveal} disabled={!!busy}><FiKey /> Show token</Button>
                      <Button variant="ghost" onClick={() => setConfirm('regenerate')} disabled={!!busy}><FiRefreshCw /> New token</Button>
                    </>}
                <Button variant="ghost" onClick={() => send('sms')} disabled={!!busy || !p.phone || p.status !== 'token-issued'} title={p.phone ? '' : 'No phone number on record'}><FiSmartphone /> {busy === 'sms' ? 'Sending…' : 'Send SMS'}</Button>
                <Button variant="ghost" onClick={() => send('email')} disabled={!!busy || !p.email || p.status !== 'token-issued'} title={p.email ? '' : 'No email on record'}><FiMail /> {busy === 'email' ? 'Sending…' : 'Send email'}</Button>
              </div>
            )}
          </div>

          <PlacementForm value={form} onChange={setForm} disabled={used} />

          <h4 className="pl-subhead">Delivery history</h4>
          {p.deliveries?.length ? (
            <ul className="pl-history">
              {[...p.deliveries].reverse().map((d, i) => (
                <li key={i}>
                  {d.channel === 'sms' ? <FiSmartphone /> : d.channel === 'email' ? <FiMail /> : <FiUserCheck />}
                  <span>{d.channel === 'office' ? 'Collected at the office' : `${d.channel === 'sms' ? 'SMS' : 'Email'} to ${d.to || '—'}`}{d.error ? ` — ${d.error}` : ''}</span>
                  <Pill tone={DELIVERY_TONE[d.status]}>{DELIVERY_LABEL[d.status]}</Pill>
                  <small className="ak-muted">{formatDate(d.at)} · {d.by || '—'}</small>
                </li>
              ))}
            </ul>
          ) : <p className="ak-muted">Not sent or collected yet.</p>}
        </>
      )}
      {confirm === 'regenerate' && <ConfirmDialog title="Issue a new token?" message="The current token stops working immediately, including for anyone who has already started an application with it. Use this if a token was lost or shared." confirmLabel="Issue new token" danger busy={!!busy} onConfirm={() => generate(true)} onCancel={() => setConfirm(null)} />}
      {confirm === 'delete' && <ConfirmDialog title="Remove this student?" message="They will no longer be able to apply online. Use this only for students posted here by mistake." confirmLabel="Remove" danger busy={!!busy} onConfirm={remove} onCancel={() => setConfirm(null)} />}
    </Modal>
  )
}

function AddModal({ notify, onClose, onAdded, onShowTokens }) {
  const { apiFetch } = useAdminAuth()
  const [form, setForm] = useState({ ...EMPTY })
  const [generate, setGenerate] = useState(true)
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      const r = await apiFetch('/api/admin/placements', { method: 'POST', body: JSON.stringify({ ...form, aggregate: form.aggregate === '' ? undefined : form.aggregate, generateToken: generate }) })
      onAdded()
      onClose()
      if (r.code) onShowTokens({ title: 'Student added', subtitle: r.placement.fullName, tokens: [{ ...r.placement, code: r.code }] })
      else notify('success', 'Added')
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }
  return (
    <Modal title="Add a placed student" subtitle="For a student missing from the imported list" width={760} onClose={() => !busy && onClose()}
      footer={<><Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={save} disabled={busy || !form.fullName.trim() || !form.jhsIndex.trim()}>{busy ? 'Adding…' : 'Add'}</Button></>}>
      <PlacementForm value={form} onChange={setForm} />
      <Toggle checked={generate} onChange={setGenerate} label="Generate an admission token now" />
    </Modal>
  )
}

function StudentsTab({ notify, summary, reloadSummary, onShowTokens }) {
  const { apiFetch } = useAdminAuth()
  const [q, setQ] = useState('')
  const [filters, setFilters] = useState({})
  const [page, setPage] = useState(1)
  const [data, setData] = useState(null)
  const [selected, setSelected] = useState(() => new Set())
  const [allMatching, setAllMatching] = useState(false)
  const [open, setOpen] = useState(null)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState('')
  const [confirmSend, setConfirmSend] = useState(null)

  const query = useMemo(() => {
    const params = new URLSearchParams({ page, limit: 50 })
    if (q.trim()) params.set('q', q.trim())
    Object.entries(filters).forEach(([k, v]) => v && params.set(k, v))
    return params.toString()
  }, [q, filters, page])

  const load = useCallback(() => {
    apiFetch(`/api/admin/placements?${query}`).then(setData).catch((e) => notify('error', e.message))
  }, [apiFetch, query, notify])
  useEffect(() => { const t = setTimeout(load, q ? 300 : 0); return () => clearTimeout(t) }, [load, q])

  const changed = () => { load(); reloadSummary() }
  const setFilter = (k) => (e) => { setFilters((f) => ({ ...f, [k]: e.target.value })); setPage(1); setSelected(new Set()); setAllMatching(false) }

  const rows = data?.items || []
  const pageIds = rows.map((r) => r._id)
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.has(id))
  const toggle = (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); setAllMatching(false); return n })
  const togglePage = () => setSelected((s) => { const n = new Set(s); pageIds.forEach((id) => (allOnPage ? n.delete(id) : n.add(id))); setAllMatching(false); return n })
  const count = allMatching ? data?.total || 0 : selected.size
  const target = () => (allMatching ? { all: true, filters: { ...filters, q } } : { ids: [...selected] })

  const bulk = async (label, fn) => {
    setBusy(label)
    try { await fn() } catch (err) { notify('error', err.message) } finally { setBusy(''); setConfirmSend(null) }
  }
  const generate = () => bulk('generate', async () => {
    const r = await apiFetch('/api/admin/placements/tokens/generate', { method: 'POST', body: JSON.stringify(target()) })
    notify('success', r.generated ? `${r.generated} token${r.generated === 1 ? '' : 's'} generated` : 'Everyone selected already has a token')
    changed()
  })
  const print = () => bulk('print', async () => {
    const ids = allMatching ? null : [...selected]
    if (!ids) throw new Error('Select students on this page to print their slips (up to 50 at a time)')
    const r = await apiFetch('/api/admin/placements/tokens/reveal', { method: 'POST', body: JSON.stringify({ ids }) })
    if (!r.tokens.length) throw new Error('None of the selected students has an unused token yet')
    if (!printSlips(r.tokens)) onShowTokens({ title: 'Tokens', subtitle: 'Your browser blocked the print window', tokens: r.tokens })
  })
  const send = (channels) => bulk('send', async () => {
    const r = await apiFetch('/api/admin/placements/send', { method: 'POST', body: JSON.stringify({ ...target(), channels, onlyUnsent: true }) })
    const parts = [r.sms && `${r.sms} SMS`, r.email && `${r.email} email${r.email === 1 ? '' : 's'}`].filter(Boolean)
    notify(r.failed ? 'error' : 'success', `${parts.join(' and ') || 'Nothing'} ${r.simulated ? 'recorded in the demo outbox (not actually sent)' : 'sent'}${r.alreadySent ? ` · ${r.alreadySent} already sent before` : ''}${r.noContact ? ` · ${r.noContact} with no contact details` : ''}${r.failed ? ` · ${r.failed} failed` : ''}`)
    changed()
  })

  const columns = [
    { key: 'sel', label: <input type="checkbox" aria-label="Select all on this page" checked={allOnPage} onChange={togglePage} />, className: 'pl-sel',
      render: (p) => <input type="checkbox" aria-label={`Select ${p.fullName}`} checked={allMatching || selected.has(p._id)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(p._id)} /> },
    { key: 'fullName', label: 'Student', className: 'is-primary', render: (p) => <div className="ak-thumb-cell"><div><strong>{p.fullName}</strong><span>{p.jhsIndex}{p.jhsSchool ? ` · ${p.jhsSchool}` : ''}</span></div></div> },
    { key: 'programme', label: 'Programme', render: (p) => p.programme || '—' },
    { key: 'residence', label: 'Residence', render: (p) => [p.residence, p.gender].filter(Boolean).join(' · ') || '—' },
    { key: 'aggregate', label: 'Agg.', render: (p) => p.aggregate ?? '—' },
    { key: 'status', label: 'Token', render: (p) => <Pill tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Pill> },
    { key: 'delivery', label: 'Reached via', render: (p) => <DeliveryIcons p={p} /> },
  ]

  return (
    <section className="ak-panel">
      <Toolbar>
        <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); setAllMatching(false) }} placeholder="Name, index number, phone…" />
        <select value={filters.status || ''} onChange={setFilter('status')} aria-label="Token status">
          <option value="">Any token status</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <select value={filters.programme || ''} onChange={setFilter('programme')} aria-label="Programme">
          <option value="">All programmes</option>{PROGRAMMES.map((p) => <option key={p}>{p}</option>)}
        </select>
        <select value={filters.residence || ''} onChange={setFilter('residence')} aria-label="Residence">
          <option value="">Boarding & day</option><option>Boarding</option><option>Day</option>
        </select>
        <select value={filters.contact || ''} onChange={setFilter('contact')} aria-label="Contact details">
          <option value="">Any contact</option><option value="phone">Has phone</option><option value="email">Has email</option><option value="none">No phone or email</option>
        </select>
        {summary?.years?.length > 1 && (
          <select value={filters.year || ''} onChange={setFilter('year')} aria-label="Placement year">
            <option value="">All years</option>{summary.years.map((y) => <option key={y}>{y}</option>)}
          </select>
        )}
        <Button onClick={() => setAdding(true)}><FiPlus /> Add</Button>
      </Toolbar>

      {count > 0 && (
        <div className="pl-bulk">
          <span><b>{count}</b> selected
            {!allMatching && allOnPage && data?.total > rows.length && <> · <button type="button" className="pl-link" onClick={() => setAllMatching(true)}>Select all {data.total} matching</button></>}
            {' · '}<button type="button" className="pl-link" onClick={() => { setSelected(new Set()); setAllMatching(false) }}>Clear</button>
          </span>
          <div className="ak-row-actions">
            <Button size="sm" variant="ghost" onClick={generate} disabled={!!busy}><FiKey /> {busy === 'generate' ? 'Generating…' : 'Generate tokens'}</Button>
            <Button size="sm" variant="ghost" onClick={print} disabled={!!busy || allMatching}><FiPrinter /> Print slips</Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirmSend(['sms'])} disabled={!!busy}><FiSmartphone /> Send SMS</Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirmSend(['email'])} disabled={!!busy}><FiMail /> Send email</Button>
          </div>
        </div>
      )}

      <small className="ak-muted">{data ? `${data.total} placed student${data.total === 1 ? '' : 's'}` : ''}</small>
      {!data ? <Loading /> : <DataTable columns={columns} rows={rows} onRowClick={(p) => setOpen(p._id)} empty={q || Object.values(filters).some(Boolean) ? 'No matches' : 'No placed students yet. Import the placement list to begin.'} />}
      {data?.pages > 1 && (
        <div className="ak-head">
          <span className="ak-muted">Page {page} of {data.pages}</span>
          <div className="ak-row-actions">
            <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page"><FiChevronLeft /></Button>
            <Button size="sm" variant="ghost" disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)} aria-label="Next page"><FiChevronRight /></Button>
          </div>
        </div>
      )}

      {open && <PlacementRecord id={open} notify={notify} onClose={() => setOpen(null)} onChanged={changed} onShowTokens={onShowTokens} />}
      {adding && <AddModal notify={notify} onClose={() => setAdding(false)} onAdded={changed} onShowTokens={onShowTokens} />}
      {confirmSend && (
        <ConfirmDialog
          title={`Send tokens by ${confirmSend[0] === 'sms' ? 'SMS' : 'email'}?`}
          message={`${count} selected student${count === 1 ? '' : 's'} with a token and a ${confirmSend[0] === 'sms' ? 'phone number' : 'email address'} will get their token. Students already sent one are skipped.${summary?.delivery?.find((d) => d.channel === confirmSend[0])?.demo ? ' Demo mode: messages are only recorded in the Outbox, not actually sent.' : ''}`}
          confirmLabel="Send" busy={busy === 'send'} onConfirm={() => send(confirmSend)} onCancel={() => setConfirmSend(null)} />
      )}
    </section>
  )
}

/**
 * Students posted to Achimota by the school placement system, and their
 * admission tokens. Lives as a section of the Student Data portal.
 */
export default function Placements({ notify }) {
  const { apiFetch } = useAdminAuth()
  const [tab, setTab] = useState('students')
  const [summary, setSummary] = useState(null)
  const [shown, setShown] = useState(null)

  const reloadSummary = useCallback(() => {
    apiFetch('/api/admin/placements/summary').then(setSummary).catch((e) => notify('error', e.message))
  }, [apiFetch, notify])
  useEffect(() => { reloadSummary() }, [reloadSummary])

  const demo = summary?.delivery?.filter((d) => d.demo).map((d) => (d.channel === 'sms' ? 'SMS' : 'email'))

  return (
    <div className="pl-page">
      <Stats items={[
        { label: 'Placed', value: summary?.total ?? 0 },
        { label: 'Need a token', value: summary?.awaitingToken ?? 0, tone: 'warning' },
        { label: 'Token issued', value: summary?.tokenIssued ?? 0, tone: 'accent' },
        { label: 'Applied', value: summary?.applied ?? 0, tone: 'success' },
        { label: 'Texted', value: summary?.sentSms ?? 0 },
        { label: 'Emailed', value: summary?.sentEmail ?? 0 },
        { label: 'Collected at office', value: summary?.collected ?? 0 },
      ]} />
      {demo?.length > 0 && (
        <div className="pl-demo-strip"><FiInfo aria-hidden="true" /><p>{demo.join(' and ')} delivery is in <b>demo mode</b>: messages are recorded in the Outbox, not sent. <button type="button" className="pl-link" onClick={() => setTab('outbox')}>See the outbox</button></p></div>
      )}
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'students', label: 'Placed students', icon: FiUsers, count: summary?.total },
        { id: 'import', label: 'Import list', icon: FiUploadCloud },
        { id: 'outbox', label: 'Outbox', icon: FiSend },
      ]} />
      {tab === 'students' && <StudentsTab notify={notify} summary={summary} reloadSummary={reloadSummary} onShowTokens={setShown} />}
      {tab === 'import' && <ImportTab notify={notify} delivery={summary?.delivery} onImported={reloadSummary} />}
      {tab === 'outbox' && <OutboxTab notify={notify} delivery={summary?.delivery} />}
      <TokenModal shown={shown} onClose={() => setShown(null)} />
    </div>
  )
}
