import React, { useState } from 'react'
import { FiDownload, FiCopy, FiCheck, FiPrinter, FiAlertTriangle } from 'react-icons/fi'
import { Button } from '../../../../components/admin/AdminKit'
import { downloadCsv } from './downloadCsv'

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

// One slip per person, to cut out and hand over.
function printSlips(kind, accounts) {
  const w = window.open('', '_blank', 'width=800,height=900')
  if (!w) return false
  const portal = kind === 'student' ? 'Student' : 'Teacher'
  w.document.write(`<!doctype html><title>Sign-in slips</title><style>
    body{font:14px system-ui,sans-serif;margin:16px}
    .s{border:1px dashed #888;padding:12px 14px;margin:0 0 10px;break-inside:avoid}
    .n{font-weight:700;font-size:15px}.c{font:700 17px ui-monospace,monospace;letter-spacing:.06em}
    small{color:#555}</style>
    ${accounts.map((a) => `<div class="s"><div class="n">${esc(a.name)}</div>
      <div>${portal} sign-in ID: <span class="c">${esc(a.username)}</span></div>
      <div>Temporary password: <span class="c">${esc(a.temporaryPassword)}</span></div>
      <small>Sign in at the ${portal} login page. You will be asked to choose your own password straight away.</small></div>`).join('')}
    <script>window.onload=()=>window.print()</script>`)
  w.document.close()
  return true
}

/** The new accounts' sign-in IDs and temporary passwords, shown once. */
export function SignInList({ kind, accounts }) {
  const [copied, setCopied] = useState(false)
  const rows = [['Name', 'Sign-in ID', 'Temporary password'], ...accounts.map((a) => [a.name, a.username, a.temporaryPassword])]
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(rows.map((r) => r.join('\t')).join('\n'))
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* clipboard blocked: download or print instead */ }
  }
  const stamp = new Date().toISOString().slice(0, 10)

  return (
    <section className="acc-signin" aria-label="Sign-in details">
      <p className="acc-signin__warn"><FiAlertTriangle aria-hidden="true" /> These temporary passwords are shown only now. Download or print them, hand each one over in person, then delete the file. Each person chooses their own password at first sign-in.</p>
      <div className="ak-row-actions">
        <Button onClick={() => downloadCsv(`${kind}-sign-in-list-${stamp}.csv`, rows)}><FiDownload /> Download list</Button>
        <Button variant="ghost" onClick={() => printSlips(kind, accounts)}><FiPrinter /> Print slips</Button>
        <Button variant="ghost" onClick={copy}>{copied ? <FiCheck /> : <FiCopy />} {copied ? 'Copied' : 'Copy'}</Button>
      </div>
      <div className="ak-table-wrap acc-signin__table">
        <table className="ak-table">
          <thead><tr><th>Name</th><th>Sign-in ID</th><th>Temporary password</th></tr></thead>
          <tbody>
            {accounts.map((a) => (
              <tr key={a.username}><td data-label="Name">{a.name}</td><td data-label="Sign-in ID"><code>{a.username}</code></td><td data-label="Temporary password"><code>{a.temporaryPassword}</code></td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
