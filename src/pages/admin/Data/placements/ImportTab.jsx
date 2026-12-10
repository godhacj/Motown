import React, { useMemo, useRef, useState } from 'react'
import { FiUploadCloud, FiDownload, FiAlertTriangle, FiCheckCircle } from 'react-icons/fi'
import { useAdminAuth } from '../../../../contexts/AdminAuthContext'
import { Button, Field, Toggle, Pill } from '../../../../components/admin/AdminKit'
import { parseCsv, guessMapping, rowsFromMapping, FIELDS, TEMPLATE_CSV } from './csv'

/**
 * Import the list of students posted by the school placement system.
 * Accepts a CSV file (Excel → Save As → CSV) or text pasted from a sheet.
 * Columns are matched by header name and can be re-mapped by hand.
 */
export default function ImportTab({ notify, onImported, delivery }) {
  const { apiFetch } = useAdminAuth()
  const fileRef = useRef(null)
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState('')
  const [mapping, setMapping] = useState(null)
  const [year, setYear] = useState(new Date().getFullYear())
  const [generate, setGenerate] = useState(true)
  const [sendSms, setSendSms] = useState(false)
  const [sendEmail, setSendEmail] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)

  const table = useMemo(() => parseCsv(text), [text])
  const headers = table[0] || []
  const dataRows = table.slice(1)
  const map = mapping || guessMapping(headers)
  const rows = useMemo(() => rowsFromMapping(dataRows, map), [dataRows, map])
  const missing = FIELDS.filter((f) => f.required && (map[f.key] === undefined || map[f.key] === ''))
  const demo = (ch) => delivery?.find((d) => d.channel === ch)?.demo

  const load = (value, name = '') => { setText(value); setFileName(name); setMapping(null); setResult(null) }

  const onFile = (e) => {
    const f = e.target.files?.[0]
    if (!f) return
    if (/\.xlsx?$/i.test(f.name)) { notify('error', 'Excel files must be saved as CSV first (File → Save As → CSV).'); e.target.value = ''; return }
    const reader = new FileReader()
    reader.onload = () => load(String(reader.result), f.name)
    reader.readAsText(f)
    e.target.value = ''
  }

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob([TEMPLATE_CSV], { type: 'text/csv' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: 'placement-list-template.csv' })
    a.click()
    URL.revokeObjectURL(url)
  }

  const submit = async () => {
    setBusy(true)
    try {
      const send = [sendSms && 'sms', sendEmail && 'email'].filter(Boolean)
      const r = await apiFetch('/api/admin/placements/import', {
        method: 'POST',
        body: JSON.stringify({ rows, placementYear: Number(year), generateTokens: generate, send: generate ? send : [] }),
      })
      setResult(r)
      notify(r.errors.length ? 'info' : 'success', `Imported: ${r.created} added, ${r.updated} updated${r.generated ? `, ${r.generated} tokens generated` : ''}`)
      onImported?.()
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  return (
    <section className="ak-panel pl-import">
      <div className="ak-head">
        <div>
          <h3>Import placement list</h3>
          <p className="ak-muted">Upload the list of students posted to Achimota by the school placement system. Re-importing the same list updates details and never creates duplicates; students who have already applied are left alone.</p>
        </div>
        <Button variant="ghost" onClick={downloadTemplate}><FiDownload /> Template</Button>
      </div>

      <div className="pl-drop" onClick={() => fileRef.current?.click()} onKeyDown={(e) => e.key === 'Enter' && fileRef.current?.click()} role="button" tabIndex={0}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) onFile({ target: { files: [f], value: '' } }) }}>
        <FiUploadCloud aria-hidden="true" />
        <strong>{fileName || 'Choose a CSV file or drop it here'}</strong>
        <span>{table.length ? `${dataRows.length} rows · ${headers.length} columns` : 'Or paste rows copied from Excel below'}</span>
        <input ref={fileRef} type="file" accept=".csv,text/csv,.txt" hidden onChange={onFile} />
      </div>

      <Field label="…or paste the list (with its header row)">
        <textarea rows={4} value={text} onChange={(e) => load(e.target.value)} placeholder={'Index Number,Name,Gender,Programme,Residential Status,Phone\n001020304526,MENSAH Kwame,Male,General Science,Boarding,0241234567'} />
      </Field>

      {headers.length > 0 && (
        <>
          <h4 className="pl-subhead">Match the columns</h4>
          <div className="pl-mapping">
            {FIELDS.map((f) => (
              <Field key={f.key} label={`${f.label}${f.required ? ' *' : ''}`}>
                <select value={map[f.key] ?? ''} onChange={(e) => setMapping({ ...map, [f.key]: e.target.value === '' ? '' : Number(e.target.value) })}>
                  <option value="">— not in this file —</option>
                  {headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                </select>
              </Field>
            ))}
          </div>

          <h4 className="pl-subhead">Preview <span className="ak-muted">({rows.length > 8 ? `first 8 of ${rows.length}` : `${rows.length} row${rows.length === 1 ? '' : 's'}`})</span></h4>
          <div className="ak-table-wrap">
            <table className="ak-table pl-preview">
              <thead><tr>{FIELDS.filter((f) => map[f.key] !== undefined && map[f.key] !== '').map((f) => <th key={f.key}>{f.label}</th>)}</tr></thead>
              <tbody>
                {rows.slice(0, 8).map((r, i) => (
                  <tr key={i}>{FIELDS.filter((f) => map[f.key] !== undefined && map[f.key] !== '').map((f) => <td key={f.key} data-label={f.label}>{r[f.key] || <span className="ak-muted">—</span>}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pl-options">
            <Field label="Placement year"><input className="ak-input" type="number" min="2000" max="2100" value={year} onChange={(e) => setYear(e.target.value)} /></Field>
            <Toggle checked={generate} onChange={setGenerate} label="Generate admission tokens for new students" />
            <Toggle checked={generate && sendSms} onChange={(v) => setSendSms(v)} label={`Text tokens to students with a phone number${demo('sms') ? ' (demo)' : ''}`} />
            <Toggle checked={generate && sendEmail} onChange={(v) => setSendEmail(v)} label={`Email tokens to students with an email address${demo('email') ? ' (demo)' : ''}`} />
          </div>

          {missing.length > 0 && <p className="pl-warn"><FiAlertTriangle /> Choose a column for {missing.map((f) => f.label).join(' and ')}.</p>}
          <div className="ak-row-actions">
            <Button onClick={submit} disabled={busy || missing.length > 0 || !rows.length}>{busy ? 'Importing…' : `Import ${rows.length} student${rows.length === 1 ? '' : 's'}`}</Button>
          </div>
        </>
      )}

      {result && (
        <div className="pl-result">
          <p><FiCheckCircle /> {result.received} rows read · <b>{result.created}</b> added · <b>{result.updated}</b> updated · <b>{result.generated}</b> tokens generated
            {result.skipped ? <> · {result.skipped} skipped (already applied)</> : null}
            {(result.sent?.sms || result.sent?.email) ? <> · {result.sent.sms} SMS, {result.sent.email} email {demo('sms') || demo('email') ? <Pill tone="warning">demo</Pill> : null}</> : null}
          </p>
          {result.errors.length > 0 && (
            <>
              <p className="pl-warn"><FiAlertTriangle /> {result.errors.length} row{result.errors.length === 1 ? ' was' : 's were'} not imported:</p>
              <ul className="pl-errors">{result.errors.slice(0, 50).map((e) => <li key={e.row}>Row {e.row + 1}: {e.error}</li>)}</ul>
            </>
          )}
        </div>
      )}
    </section>
  )
}
