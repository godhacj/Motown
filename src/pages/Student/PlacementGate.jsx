import React, { useState } from 'react'
import { FiKey, FiLock, FiAlertCircle, FiLoader, FiMapPin, FiMessageSquare } from 'react-icons/fi'
import API from '../../config/api'
import { saveTicket } from './admissionTicket'

// XXXXX-XXXXX as the applicant types; drops characters a token never has.
function formatToken(v) {
  const raw = v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10)
  return raw.length > 5 ? `${raw.slice(0, 5)}-${raw.slice(5)}` : raw
}

/**
 * First screen of the online application. A placed student enters their JHS
 * index number, their name as on the placement list, and the admission
 * token the school gave them. On success onVerified({ ticket, placement }).
 */
export default function PlacementGate({ onVerified, initialError = '' }) {
  const [jhsIndex, setJhsIndex] = useState('')
  const [name, setName] = useState('')
  const [token, setToken] = useState('')
  const [error, setError] = useState(initialError)
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    if (!jhsIndex.trim() || !name.trim() || token.replace('-', '').length !== 10) {
      setError('Enter your index number, your name and the full 10-character token.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const res = await fetch(`${API}/api/admissions/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jhsIndex, name, token }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data.error || 'Could not verify your token. Please try again.'); return }
      saveTicket(data.ticket)
      onVerified(data)
    } catch {
      setError('Could not connect to the server. Check your internet connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ps-gate">
      <form className="ps-stage ps-gate__card" onSubmit={submit} noValidate>
        <div className="ps-gate__icon" aria-hidden="true"><FiKey /></div>
        <h2 className="ps-stage-title">Start your application</h2>
        <p className="ps-stage-sub">
          Online admission is open to students placed in Achimota School by the school placement system.
          Enter the admission token the school gave you to begin.
        </p>

        {error && <div className="ps-stage-err" role="alert"><FiAlertCircle size={14} /> {error}</div>}

        <div className="ps-field">
          <label className="ps-label" htmlFor="gate-index">JHS index number</label>
          <input id="gate-index" className="ps-input" inputMode="numeric" autoComplete="off" value={jhsIndex}
            onChange={(e) => setJhsIndex(e.target.value)} placeholder="e.g. 001020304526" />
        </div>
        <div className="ps-field">
          <label className="ps-label" htmlFor="gate-name">Your surname</label>
          <input id="gate-name" className="ps-input" autoComplete="family-name" value={name}
            onChange={(e) => setName(e.target.value)} placeholder="As it appears on your placement" />
          <span className="ps-field-hint">Your surname, or your full name, exactly as on the placement list.</span>
        </div>
        <div className="ps-field">
          <label className="ps-label" htmlFor="gate-token">Admission token</label>
          <input id="gate-token" className="ps-input ps-gate__token" autoComplete="one-time-code" spellCheck={false}
            value={token} onChange={(e) => setToken(formatToken(e.target.value))} placeholder="ABCDE-23456" />
        </div>

        <button type="submit" className="ps-btn ps-btn--primary ps-btn--lg ps-gate__submit" disabled={busy}>
          {busy ? <><FiLoader className="ps-spin" /> Checking…</> : <><FiLock /> Verify and continue</>}
        </button>

        <div className="ps-gate__help">
          <h3>Don&apos;t have a token?</h3>
          <p><FiMessageSquare aria-hidden="true" /> If the placement system has your phone number or email, the school sends your token there. Check your SMS and email inbox.</p>
          <p><FiMapPin aria-hidden="true" /> Otherwise, collect it in person from the Admissions Office at Achimota School. Bring your placement form and a means of identification.</p>
        </div>
      </form>
    </div>
  )
}
