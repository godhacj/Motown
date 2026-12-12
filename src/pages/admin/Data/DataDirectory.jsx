import React, { useCallback, useEffect, useState } from 'react'
import { FiPlus, FiChevronLeft, FiChevronRight, FiKey, FiUpload, FiCheckCircle, FiCopy, FiCheck } from 'react-icons/fi'
import { useAdminPortal } from '../../../hooks/useAdminPortal'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Button, Notice, Toolbar, SearchInput, DataTable, Modal, Field, Empty, Loading, Pill } from '../../../components/admin/AdminKit'
import PasswordResetPanel from '../../../components/admin/PasswordResetPanel'
import { useNotice } from '../../../components/admin/adminUtils'
import SectionNav from '../../../components/admin/SectionNav'
import ImportAccounts from './accounts/ImportAccounts'
import '../../../styles/admin/Data/Accounts.css'
import '../../../styles/PageContent.css'

const toLocalDate = (v) => (v ? String(v).slice(0, 10) : '')

/**
 * Searchable, paged list + edit form for one Data-portal collection.
 *
 * config: {
 *   title, notch, mode,        // mode = required scope.mode
 *   endpoint,                            // /api/admin/data/students
 *   listKey,                             // 'students'
 *   filters: [{ key, label, options }],  // dropdown filters sent as query params
 *   columns,                             // DataTable columns
 *   fields: [{ name, label, type: text|textarea|select|date|number|toggle|list, options, wide, hint }],
 *   sections: [{ title, fields: [...] }] // alternative to fields
 *   canCreate, newRecord, singular, recordTitle(r), extra(record, setRecord) → node rendered under the form
 *   required: ['firstName', …]           // checked before saving a new record, marked * on the form
 *   field.createEditable                 // a readOnly field that can be filled in when adding (IDs)
 *   passwordReset: true                  // sign-in accounts: reset-password panel + "asked for a reset" filter;
 *                                        //   adding one shows its sign-in ID + temporary password once
 *   importFields: [{ key, label, required, aliases, example }]  // "Import" from a CSV (endpoint/import)
 * }
 * nav:   optional <SectionNav> props when the page has more than one section
 * other: optional (notify) => node, shown instead of the directory (another section)
 */
export default function DataDirectory({ config, nav, other }) {
  const session = useAdminPortal(config.notch, null)
  const { apiFetch } = useAdminAuth()
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(1)
  const [q, setQ] = useState('')
  const [filters, setFilters] = useState({})
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(null)
  const [original, setOriginal] = useState(null)
  const [busy, setBusy] = useState(false)
  const [resetRequests, setResetRequests] = useState(0)
  const [notice, notify, clearNotice] = useNotice()
  const [created, setCreated] = useState(null)   // { record, username, temporaryPassword } just added
  const [copied, setCopied] = useState(false)
  const [importing, setImporting] = useState(false)

  const wrongMode = session && session.portal === 'data' && session.scope?.mode !== config.mode

  const load = useCallback(() => {
    setLoading(true)
    const params = new URLSearchParams({ page, limit: 25 })
    if (q.trim()) params.set('q', q.trim())
    Object.entries(filters).forEach(([k, v]) => v && params.set(k, v))
    apiFetch(`${config.endpoint}?${params}`)
      .then((d) => { setRows(d[config.listKey] || d.items || []); setTotal(d.total ?? d.count ?? 0); setPages(d.pages || 1); setResetRequests(d.resetRequests || 0) })
      .catch((e) => notify('error', e.message))
      .finally(() => setLoading(false))
  }, [apiFetch, config.endpoint, config.listKey, page, q, filters, notify])

  useEffect(() => {
    if (!session || wrongMode || other) return
    const t = setTimeout(load, q ? 300 : 0)
    return () => clearTimeout(t)
  }, [session, wrongMode, load, q, other])

  // Flag accounts waiting for a password reset next to their name.
  const columns = config.passwordReset
    ? config.columns.map((c, i) => (i ? c : {
        ...c,
        render: (r) => (
          <>
            {c.render ? c.render(r) : r[c.key]}
            {r.passwordResetRequestedAt && <span className="dd-reset-flag"><Pill tone="danger">Password reset requested</Pill></span>}
          </>
        ),
      }))
    : config.columns

  const onPasswordReset = (rec) => {
    const flags = { mustChangePassword: !!rec?.mustChangePassword, passwordResetRequestedAt: undefined }
    setEditing((e) => ({ ...e, ...flags }))
    setOriginal((o) => ({ ...o, ...flags }))
    setRows((l) => l.map((r) => (r._id === rec?._id ? { ...r, ...flags } : r)))
    setResetRequests((n) => (editing?.passwordResetRequestedAt ? Math.max(0, n - 1) : n))
  }

  const allFields = config.sections ? config.sections.flatMap((s) => s.fields) : config.fields

  const open = (r) => {
    const form = { ...r }
    allFields.forEach((f) => {
      if (f.type === 'date') form[f.name] = toLocalDate(r[f.name])
      if (f.type === 'list') form[f.name] = (r[f.name] || []).join('\n')
    })
    setOriginal(form)
    setEditing(form)
  }

  const isLocked = (f) => f.readOnly && !(f.createEditable && editing && !editing._id)
  const required = new Set(config.required || [])

  const startNew = () => { setCreated(null); setOriginal({}); setEditing({ ...config.newRecord }) }
  const closeModal = () => { setEditing(null); setCreated(null) }

  const save = async () => {
    const isNew = !editing._id
    if (isNew) {
      const missing = allFields.filter((f) => required.has(f.name) && !String(editing[f.name] ?? '').trim())
      if (missing.length) return notify('error', `Fill in ${missing.map((f) => f.label).join(', ')}`)
    }
    const body = {}
    allFields.forEach((f) => {
      if (isLocked(f)) return
      let v = editing[f.name]
      if (!isNew && JSON.stringify(v) === JSON.stringify(original[f.name])) return
      if (f.type === 'list') v = String(v || '').split('\n').map((x) => x.trim()).filter(Boolean)
      if (f.type === 'number') v = v === '' || v == null ? null : Number(v)
      if (f.type === 'date') v = v || null
      if (f.type === 'select' && v === '') v = null
      body[f.name] = v
    })
    Object.assign(body, config.extraBody?.(editing, original) || {})
    if (!Object.keys(body).length) return notify('info', 'No changes to save')
    setBusy(true)
    try {
      const saved = isNew
        ? await apiFetch(config.endpoint, { method: 'POST', body: JSON.stringify(body) })
        : await apiFetch(`${config.endpoint}/${editing._id}`, { method: 'PATCH', body: JSON.stringify(body) })
      if (isNew && saved.temporaryPassword) {
        // A new sign-in account: show its ID and temporary password once.
        setCreated(saved)
        setCopied(false)
        notify('success', `${config.recordTitle(saved.record)} added`)
        load()
        return
      }
      notify('success', isNew ? 'Added' : 'Saved')
      setEditing(null)
      if (isNew) load(); else setRows((l) => l.map((r) => (r._id === saved._id ? saved : r)))
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  const set = (name) => (e) => setEditing((f) => ({ ...f, [name]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e }))

  const control = (f) => {
    const v = editing[f.name] ?? ''
    if (f.createEditable && !editing._id) return <input className="ak-input" value={v} onChange={set(f.name)} placeholder="Assigned automatically" />
    if (f.readOnly) return <div className="ak-input" style={{ background: 'var(--background-hover)' }}>{String(v || '—')}</div>
    switch (f.type) {
      case 'textarea': case 'list': return <textarea rows={f.type === 'list' ? 3 : 3} value={v} onChange={set(f.name)} />
      case 'select': return <select value={v} onChange={set(f.name)}><option value="">—</option>{f.options.map((o) => <option key={o}>{o}</option>)}</select>
      case 'date': return <input className="ak-input" type="date" value={v} onChange={set(f.name)} />
      case 'number': return <input className="ak-input" type="number" value={v} onChange={set(f.name)} />
      case 'toggle': return <label className="ak-toggle"><input type="checkbox" checked={!!editing[f.name]} onChange={set(f.name)} /><span className="ak-toggle__track" aria-hidden="true"><span /></span><span>{editing[f.name] ? 'Yes' : 'No'}</span></label>
      default: return <input className="ak-input" value={v} onChange={set(f.name)} />
    }
  }

  const renderFields = (fields) => (
    <div className="ak-form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
      {fields.map((f) => (
        <Field key={f.name} label={required.has(f.name) && !editing._id ? `${f.label} *` : f.label} hint={f.createEditable && !editing._id ? f.createHint || f.hint : f.hint} wide={f.wide}>
          {control(f)}
        </Field>
      ))}
    </div>
  )

  if (!session) return null

  return (
    <div className="page-container">
      <h1 className="ak-sr-only">{config.title}</h1>
      <Notice notice={notice} onClose={clearNotice} />
      {wrongMode ? <Empty text={`This page is for the "${config.mode}" data account. Your account is scoped to "${session.scope?.mode}".`} /> : other ? other(notify) : (
        <section className="ak-panel">
          <Toolbar>
            <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1) }} placeholder={config.searchPlaceholder || 'Search…'} />
            {(config.filters || []).map((f) => (
              <select key={f.key} value={filters[f.key] || ''} onChange={(e) => { setFilters((s) => ({ ...s, [f.key]: e.target.value })); setPage(1) }} aria-label={f.label}>
                <option value="">{f.label}</option>{f.options.map((o) => <option key={o}>{o}</option>)}
              </select>
            ))}
            {config.passwordReset && (resetRequests > 0 || filters.resetRequested) && (
              <Button
                variant={filters.resetRequested ? 'primary' : 'ghost'}
                aria-pressed={!!filters.resetRequested}
                onClick={() => { setFilters((s) => ({ ...s, resetRequested: s.resetRequested ? '' : '1' })); setPage(1) }}
              >
                <FiKey /> Password reset requests ({resetRequests})
              </Button>
            )}
            {config.importFields && <Button variant="ghost" onClick={() => setImporting(true)}><FiUpload /> Import</Button>}
            {config.canCreate && <Button onClick={startNew}><FiPlus /> Add{config.singular ? ` ${config.singular}` : ''}</Button>}
          </Toolbar>
          <small className="ak-muted">{total} record{total === 1 ? '' : 's'}</small>
          {loading ? <Loading /> : <DataTable columns={columns} rows={rows} onRowClick={open} empty={q ? 'No matches' : 'Nothing here yet'} />}
          {pages > 1 && (
            <div className="ak-head">
              <span className="ak-muted">Page {page} of {pages}</span>
              <div className="ak-row-actions">
                <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page"><FiChevronLeft /></Button>
                <Button size="sm" variant="ghost" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} aria-label="Next page"><FiChevronRight /></Button>
              </div>
            </div>
          )}
        </section>
      )}

      {editing && created && (
        <Modal
          title={`${config.recordTitle(created.record)} added`}
          subtitle={config.title}
          width={560}
          onClose={closeModal}
          footer={<><Button variant="ghost" onClick={startNew}><FiPlus /> Add another</Button><Button onClick={closeModal}>Done</Button></>}
        >
          <div className="acc-created" role="status">
            <p className="acc-created__head"><FiCheckCircle aria-hidden="true" /> Their account is ready.</p>
            <dl>
              <dt>Sign-in ID</dt>
              <dd><code>{created.username}</code></dd>
              <dt>Temporary password</dt>
              <dd>
                <code>{created.temporaryPassword}</code>
                <Button size="sm" variant="ghost" aria-label="Copy temporary password" onClick={async () => {
                  try { await navigator.clipboard.writeText(created.temporaryPassword); setCopied(true) } catch { /* read it out instead */ }
                }}>{copied ? <FiCheck /> : <FiCopy />} {copied ? 'Copied' : 'Copy'}</Button>
              </dd>
            </dl>
            <p className="ak-muted">Give these to them in person. The password is shown only now; when they first sign in they choose their own. If it gets lost, open their record and reset the password.</p>
          </div>
        </Modal>
      )}

      {importing && (
        <ImportAccounts
          kind={config.mode}
          endpoint={config.endpoint}
          fields={config.importFields}
          onClose={() => setImporting(false)}
          onImported={load}
        />
      )}

      {editing && !created && (
        <Modal
          title={editing._id ? config.recordTitle(editing) : `New ${config.singular || 'record'}`}
          subtitle={config.title}
          width={820}
          onClose={() => !busy && closeModal()}
          footer={<><Button variant="ghost" onClick={() => setEditing(null)} disabled={busy}>Cancel</Button><Button onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button></>}
        >
          {config.sections
            ? config.sections.map((s) => <div key={s.title}><h4 className="rk-section-title" style={{ margin: '0.25rem 0 0.5rem', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--color-text-muted)' }}>{s.title}</h4>{renderFields(s.fields)}</div>)
            : renderFields(config.fields)}
          {config.extra?.(editing, setEditing)}
          {config.passwordReset && editing._id && (
            <PasswordResetPanel
              key={editing._id}
              endpoint={`${config.endpoint}/${editing._id}/reset-password`}
              record={editing}
              name={config.recordTitle(editing)}
              onReset={onPasswordReset}
            />
          )}
        </Modal>
      )}
      {nav && <SectionNav {...nav} />}
    </div>
  )
}
