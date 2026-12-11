import React, { useState } from 'react'
import { FiKey, FiCopy, FiCheck, FiAlertTriangle } from 'react-icons/fi'
import { useAdminAuth } from '../../contexts/AdminAuthContext'
import { Button, Pill } from './AdminKit'
import '../../styles/admin/PasswordResetPanel.css'

const fmtDate = (d) => new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/**
 * Sign-in help for one account, shown inside its record. Resetting gives a
 * temporary password, shown here once, to hand over in person; the person
 * then chooses their own at the next sign-in. Every reset is audit-logged.
 *
 * endpoint: POST URL that resets this account
 * onReset(updatedRecord): called with the record the server returns
 */
export default function PasswordResetPanel({ endpoint, record, name, onReset }) {
  const { apiFetch } = useAdminAuth()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [temp, setTemp] = useState(null) // { username, temporaryPassword }
  const [copied, setCopied] = useState(false)

  const reset = async () => {
    setBusy(true); setError('')
    try {
      const r = await apiFetch(endpoint, { method: 'POST' })
      setTemp({ username: r.username, temporaryPassword: r.temporaryPassword })
      setConfirming(false)
      onReset?.(r.record || r.user)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(temp.temporaryPassword)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* clipboard blocked: the password is on screen to read out */ }
  }

  let status
  if (record.mustChangePassword) status = <Pill tone="warning">Temporary password issued</Pill>
  else if (record.passwordResetRequestedAt) status = <Pill tone="danger">Reset requested {fmtDate(record.passwordResetRequestedAt)}</Pill>
  else status = <Pill tone="success">Own password</Pill>

  return (
    <section className="pw-reset" aria-label="Sign-in and password">
      <div className="pw-reset__head">
        <h4 className="pw-reset__title"><FiKey aria-hidden="true" /> Sign-in &amp; password</h4>
        {status}
      </div>

      {temp ? (
        <div className="pw-reset__result" role="status">
          <p>
            Temporary password for <strong>{name}</strong>
            {temp.username && <> (sign-in ID <code>{temp.username}</code>)</>}:
          </p>
          <div className="pw-reset__code">
            <code>{temp.temporaryPassword}</code>
            <Button size="sm" variant="ghost" onClick={copy} aria-label="Copy temporary password">{copied ? <FiCheck /> : <FiCopy />} {copied ? 'Copied' : 'Copy'}</Button>
          </div>
          <p className="ak-muted">
            Give it to them in person after checking their ID. It is shown only now. When they sign in with it they must choose a new password straight away.
          </p>
        </div>
      ) : confirming ? (
        <div className="pw-reset__confirm">
          <p><FiAlertTriangle aria-hidden="true" /> Reset {name}&apos;s password? Their current password stops working and they are signed out on every device.</p>
          <div className="ak-row-actions">
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)} disabled={busy}>Cancel</Button>
            <Button size="sm" variant="danger" onClick={reset} disabled={busy}>{busy ? 'Resetting…' : 'Reset password'}</Button>
          </div>
        </div>
      ) : (
        <div className="pw-reset__row">
          <p className="ak-muted">
            {record.mustChangePassword
              ? 'They haven’t signed in with their temporary password yet. Reset again if it was lost.'
              : 'Forgotten password? Check their ID, then give them a temporary one.'}
          </p>
          <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}><FiKey /> Reset password</Button>
        </div>
      )}
      {error && <p className="pw-reset__error" role="alert">{error}</p>}
    </section>
  )
}
