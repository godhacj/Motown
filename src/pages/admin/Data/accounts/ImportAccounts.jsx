import React, { useMemo, useRef, useState } from 'react'
import { FiUploadCloud, FiDownload, FiAlertTriangle, FiCheckCircle } from 'react-icons/fi'
import { useAdminAuth } from '../../../../contexts/AdminAuthContext'
import { Button, Field, Modal } from '../../../../components/admin/AdminKit'
import { parseCsv } from '../placements/csv'
import { SignInList } from './SignInList'
import { downloadCsv } from './downloadCsv'
import '../../../../styles/admin/Data/Accounts.css'

const CHUNK = 50
const clean = (h) => String(h).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

// Columns are matched by header name (or an alias), and can be re-mapped by hand.
function guessMapping(headers, fields) {
  const map = {}
  fields.forEach((f) => {
    const names = [f.key, f.label, ...(f.aliases || [])].map(clean)
    const i = headers.findIndex((h) => names.includes(clean(h)))
    if (i >= 0) map[f.key] = i
  })
  return map
}

/**
 * Add many accounts at once from a spreadsheet saved as CSV (or rows pasted
 * from Excel). Every row gets a sign-in ID and a temporary password, listed
 * once at the end to download or print and hand out.
 *
 * kind: 'student' | 'teacher'   endpoint: …/students   fields: [{ key, label, required, aliases, example }]
 */
export default function ImportAccounts({ kind, endpoint, fields, onClose, onImported }) {
  const { apiFetch } = useAdminAuth()
  const fileRef = useRef(null)
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState('')
  const [mapping, setMapping] = useState(null)
  const [fileError, setFileError] = useState('')
  const [progress, setProgress] = useState(null) // { done, total }
  const [result, setResult] = useState(null)     // { created, errors, failed }

  const plural = `${kind}s`
  const table = useMemo(() => parseCsv(text), [text])
  const headers = table[0] || []
  const dataRows = table.slice(1)
  const map = mapping || guessMapping(headers, fields)
  const used = fields.filter((f) => map[f.key] !== undefined && map[f.key] !== '')
  const rows = useMemo(() => dataRows.map((r, i) => ({
    _row: i + 2, // the header is row 1 in the spreadsheet
    ...Object.fromEntries(used.map((f) => [f.key, r[map[f.key]] ?? ''])),
  })), [dataRows, used, map])
  const missingCols = fields.filter((f) => f.required && !used.includes(f))
  const blankRows = rows.filter((r) => fields.some((f) => f.required && used.includes(f) && !String(r[f.key] || '').trim())).length
  const busy = !!progress

  const load = (value, name = '') => { setText(value); setFileName(name); setMapping(null); setResult(null); setFileError('') }

  const onFile = (e) => {
    const f = e.target.files?.[0]
    if (!f) return
    e.target.value = ''
    if (/\.xlsx?$/i.test(f.name)) { setFileError('Excel files need saving as CSV first: File → Save As → CSV (comma delimited).'); return }
    const reader = new FileReader()
    reader.onload = () => load(String(reader.result), f.name)
    reader.readAsText(f)
  }

  const template = () => downloadCsv(`${kind}-import-template.csv`, [fields.map((f) => f.label), fields.map((f) => f.example || '')])

  // Sent in batches so a long list shows progress and no request runs too long.
  const submit = async () => {
    const created = []
    const errors = []
    let failed = ''
    setProgress({ done: 0, total: rows.length })
    for (let i = 0; i < rows.length; i += CHUNK) {
      try {
        const r = await apiFetch(`${endpoint}/import`, { method: 'POST', body: JSON.stringify({ rows: rows.slice(i, i + CHUNK) }) })
        created.push(...r.created)
        errors.push(...r.errors)
      } catch (err) {
        failed = `Stopped at row ${rows[i]._row}: ${err.message}. Rows from there on were not added; remove the rows already added before importing again.`
        break
      }
      setProgress({ done: Math.min(i + CHUNK, rows.length), total: rows.length })
    }
    setProgress(null)
    setResult({ created, errors, failed })
    if (created.length) onImported?.()
  }

  const close = () => {
    if (busy) return
    if (result?.created.length && !window.confirm('Close the sign-in list? The temporary passwords can’t be shown again (you can still reset any password later).')) return
    onClose()
  }

  return (
    <Modal
      title={`Import ${plural}`}
      subtitle="From a spreadsheet saved as CSV"
      width={900}
      onClose={close}
      footer={result
        ? <Button onClick={close}>Done</Button>
        : <>
            <Button variant="ghost" onClick={close} disabled={busy}>Cancel</Button>
            <Button onClick={submit} disabled={busy || missingCols.length > 0 || !rows.length}>
              {busy ? `Adding ${progress.done} of ${progress.total}…` : `Add ${rows.length} ${rows.length === 1 ? kind : plural}`}
            </Button>
          </>}
    >
      {result ? (
        <div className="acc-result">
          <p className="acc-result__sum"><FiCheckCircle aria-hidden="true" /> <b>{result.created.length}</b> {result.created.length === 1 ? kind : plural} added
            {result.errors.length > 0 && <> · <b>{result.errors.length}</b> row{result.errors.length === 1 ? '' : 's'} not added</>}</p>
          {result.failed && <p className="acc-warn" role="alert"><FiAlertTriangle aria-hidden="true" /> {result.failed}</p>}
          {result.errors.length > 0 && (
            <div className="acc-errors">
              <p className="acc-warn"><FiAlertTriangle aria-hidden="true" /> Fix these rows in the spreadsheet and import just them again:</p>
              <ul>{result.errors.map((e) => <li key={e.row}><b>Row {e.row}</b>{e.name ? ` (${e.name})` : ''}: {e.error}</li>)}</ul>
            </div>
          )}
          {result.created.length > 0 && <SignInList kind={kind} accounts={result.created} />}
        </div>
      ) : (
        <>
          <div className="acc-intro">
            <p className="ak-muted">
              One row per {kind}, with a header row. Columns are matched by name; only {fields.filter((f) => f.required).map((f) => f.label).join(', ')} are required.
              Leave the {kind === 'student' ? 'Student ID' : 'Staff ID'} column out, or blank, to have IDs assigned.
            </p>
            <Button variant="ghost" onClick={template}><FiDownload /> Template</Button>
          </div>

          <div className="acc-drop" onClick={() => fileRef.current?.click()} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && fileRef.current?.click()} role="button" tabIndex={0}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) onFile({ target: { files: [f], value: '' } }) }}>
            <FiUploadCloud aria-hidden="true" />
            <strong>{fileName || 'Choose a CSV file or drop it here'}</strong>
            <span>{table.length ? `${dataRows.length} row${dataRows.length === 1 ? '' : 's'} · ${headers.length} columns` : 'In Excel: File → Save As → CSV. Or paste the rows below.'}</span>
            <input ref={fileRef} type="file" accept=".csv,text/csv,.txt" hidden onChange={onFile} />
          </div>
          {fileError && <p className="acc-warn" role="alert"><FiAlertTriangle aria-hidden="true" /> {fileError}</p>}

          <Field label="…or paste the rows (with the header row)">
            <textarea rows={3} value={text} onChange={(e) => load(e.target.value)} placeholder={`${fields.slice(0, 4).map((f) => f.label).join(',')}\n${fields.slice(0, 4).map((f) => f.example || '').join(',')}`} />
          </Field>

          {headers.length > 0 && (
            <>
              <h4 className="acc-subhead">Match the columns</h4>
              <div className="acc-mapping">
                {fields.map((f) => (
                  <Field key={f.key} label={`${f.label}${f.required ? ' *' : ''}`}>
                    <select value={map[f.key] ?? ''} onChange={(e) => setMapping({ ...map, [f.key]: e.target.value === '' ? '' : Number(e.target.value) })}>
                      <option value="">— not in this file —</option>
                      {headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                    </select>
                  </Field>
                ))}
              </div>

              <h4 className="acc-subhead">Preview <span className="ak-muted">({rows.length > 6 ? `first 6 of ${rows.length}` : `${rows.length} row${rows.length === 1 ? '' : 's'}`})</span></h4>
              <div className="ak-table-wrap">
                <table className="ak-table acc-preview">
                  <thead><tr><th>Row</th>{used.map((f) => <th key={f.key}>{f.label}</th>)}</tr></thead>
                  <tbody>
                    {rows.slice(0, 6).map((r) => (
                      <tr key={r._row}><td data-label="Row">{r._row}</td>{used.map((f) => <td key={f.key} data-label={f.label}>{r[f.key] || <span className="ak-muted">—</span>}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {missingCols.length > 0 && <p className="acc-warn"><FiAlertTriangle aria-hidden="true" /> Choose a column for {missingCols.map((f) => f.label).join(' and ')}.</p>}
              {!missingCols.length && blankRows > 0 && <p className="acc-warn"><FiAlertTriangle aria-hidden="true" /> {blankRows} row{blankRows === 1 ? ' is' : 's are'} missing a required value and will be listed as not added.</p>}
            </>
          )}
        </>
      )}
    </Modal>
  )
}
