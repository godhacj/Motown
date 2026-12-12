import React, { useState } from 'react'
import { FiLock, FiArrowLeft, FiAlertCircle, FiUser, FiLoader, FiCheckCircle, FiEye, FiEyeOff } from 'react-icons/fi'
import API from '../config/api'
import ZesMark from './ZesMark'

const MIN = 8

function Spinner() {
  return <span className="sl-spinner" aria-hidden="true"><FiLoader /></span>
}

/**
 * "Forgot password?" for students and teachers. There is no live SMS/email
 * yet, so the request goes to the school office, which resets it in person.
 * role: 'student' | 'teacher'
 */
export function ForgotPassword({ role, idLabel, placeholder, iconClass, buttonClass = 'sl-btn--primary', onBack }) {
  const [id, setId] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  const submit = async (e) => {
    e.preventDefault()
    if (!id.trim()) return
    setLoading(true); setError('')
    try {
      const res = await fetch(`${API}/api/password/forgot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role, id: id.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data.error || 'Could not send your request. Please try again.'); return }
      setDone(data.message)
    } catch {
      setError('Could not connect to server. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="sl-shell">
      <ZesMark className="sl-credit" />
      <div className="sl-card">
        <button className="sl-back" onClick={onBack}><FiArrowLeft size={16} /> Back to login</button>
        <div className={`sl-icon-wrap ${iconClass}`}><FiLock size={28} /></div>
        <h1 className="sl-title">Forgot your password?</h1>
        <p className="sl-subtitle">
          Enter your {idLabel}. The school office will give you a temporary password, and you&apos;ll choose a new one the first time you sign in with it.
        </p>

        {error && <div className="sl-alert" role="alert"><FiAlertCircle size={15} /><span>{error}</span></div>}

        {done ? (
          <div className="sl-success" role="status"><FiCheckCircle size={18} /> <span>{done}</span></div>
        ) : (
          <form onSubmit={submit} className="sl-form" noValidate>
            <div className="sl-field">
              <label htmlFor="forgotId">{idLabel}</label>
              <div className="sl-input-wrap">
                <FiUser className="sl-input-icon" />
                <input id="forgotId" type="text" placeholder={placeholder} value={id}
                  onChange={(e) => setId(e.target.value)} disabled={loading} autoFocus autoComplete="username" />
              </div>
            </div>
            <button type="submit" className={`sl-btn ${buttonClass}`} disabled={loading || !id.trim()}>
              {loading ? <><Spinner /> Sending…</> : 'Ask the office to reset it'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}

/**
 * Shown after signing in with a temporary password. The server gave no
 * session, only a short-lived ticket; once the new password is saved,
 * onDone(newPassword) signs in with it.
 */
export function ChooseNewPassword({ ticket, username, iconClass, buttonClass = 'sl-btn--primary', onDone, onCancel }) {
  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (pw.length < MIN) { setError(`Use at least ${MIN} characters`); return }
    if (pw !== confirm) { setError('The two passwords don’t match'); return }
    setLoading(true)
    try {
      const res = await fetch(`${API}/api/password/set`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticket, newPassword: pw }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data.error || 'Could not save your new password.'); setLoading(false); return }
      await onDone(pw)
    } catch {
      setError('Could not connect to server. Please try again.')
      setLoading(false)
    }
  }

  return (
    <div className="sl-shell">
      <ZesMark className="sl-credit" />
      <div className="sl-card">
        <button className="sl-back" onClick={onCancel}><FiArrowLeft size={16} /> Back to login</button>
        <div className={`sl-icon-wrap ${iconClass}`}><FiLock size={28} /></div>
        <h1 className="sl-title">Choose a new password</h1>
        <p className="sl-subtitle">
          {username ? <><strong>{username}</strong>: your</> : 'Your'} password was reset by the school office. Pick a new one only you know to continue.
        </p>

        {error && <div className="sl-alert" role="alert"><FiAlertCircle size={15} /><span>{error}</span></div>}

        <form onSubmit={submit} className="sl-form" noValidate>
          <input type="text" name="username" value={username || ''} autoComplete="username" readOnly hidden />
          <div className="sl-field">
            <label htmlFor="newPw">New password</label>
            <div className="sl-input-wrap">
              <FiLock className="sl-input-icon" />
              <input id="newPw" type={show ? 'text' : 'password'} placeholder={`At least ${MIN} characters`} value={pw}
                onChange={(e) => setPw(e.target.value)} disabled={loading} autoFocus autoComplete="new-password" />
              <button type="button" className="sl-pw-toggle" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'}>
                {show ? <FiEyeOff size={16} /> : <FiEye size={16} />}
              </button>
            </div>
          </div>
          <div className="sl-field">
            <label htmlFor="confirmPw">Confirm new password</label>
            <div className="sl-input-wrap">
              <FiLock className="sl-input-icon" />
              <input id="confirmPw" type={show ? 'text' : 'password'} value={confirm}
                onChange={(e) => setConfirm(e.target.value)} disabled={loading} autoComplete="new-password" />
            </div>
          </div>
          <button type="submit" className={`sl-btn ${buttonClass}`} disabled={loading}>
            {loading ? <><Spinner /> Saving…</> : 'Save and sign in'}
          </button>
        </form>
      </div>
    </div>
  )
}
