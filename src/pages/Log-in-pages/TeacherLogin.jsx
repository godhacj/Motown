import React, { useState, useEffect, useRef } from 'react'
import { useNavigate, useOutletContext } from 'react-router-dom'
import {
  FiUser, FiLock, FiEye, FiEyeOff,
  FiAlertCircle, FiLoader, FiCheck,
  FiBookOpen, FiShield,
} from 'react-icons/fi'
import { Icons } from '../../assets/icons'
import '../../styles/Login.css'
import API from '../../config/api'
import { consumeExpiredNotice } from '../../config/session'
import { ForgotPassword, ChooseNewPassword } from '../../components/PasswordRecovery'
import ZesMark from '../../components/ZesMark'


function Spinner() {
  return (
    <span className="sl-spinner" aria-hidden="true">
      <FiLoader />
    </span>
  )
}

export default function TeacherLogin() {
  const navigate = useNavigate()
  const { setSideMenu, setSearchConfig, setNotchText } = useOutletContext()

  const [employeeId,   setEmployeeId]   = useState('')
  const [password,     setPassword]     = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading,      setLoading]      = useState(false)
  const [error,        setError]        = useState(() => (consumeExpiredNotice() ? 'Your session has expired. Please sign in again.' : ''))
  const [fieldErrors,  setFieldErrors]  = useState({})
  const [view,         setView]         = useState('login')   // 'login' | 'forgot'
  const [change,       setChange]       = useState(null)      // { ticket, username } after an office reset

  const idRef = useRef(null)

  useEffect(() => {
    setNotchText('Teacher Login')
    setSideMenu([
      { title: 'Home',     to: '/',         icon: Icons.home },
      { title: 'Gallery',  to: '/gallery',  icon: Icons.gallery },
      { title: 'Library',  to: '/library',  icon: Icons.library },
      { title: 'Shop',     to: '/pta-shop', icon: Icons.shopping },
      { title: 'Map',      to: '/map',      icon: Icons.map },
      { title: 'Page',     to: '/page',     icon: Icons.page },
      { title: 'About',    to: '/about',    icon: Icons.about },
      { title: 'Settings', to: '/settings', icon: Icons.settings },
    ])
    setSearchConfig({ visible: false })
    idRef.current?.focus()
  }, [setNotchText, setSideMenu, setSearchConfig])

  function validate() {
    const errs = {}
    if (!employeeId.trim()) {
      errs.employeeId = 'Employee ID is required'
    }
    if (!password) {
      errs.password = 'Password is required'
    } else if (password.length < 6) {
      errs.password = 'Password must be at least 6 characters'
    }
    return errs
  }

  const handleLogin = async (e) => {
    e.preventDefault()
    setError('')
    const errs = validate()
    if (Object.keys(errs).length) { setFieldErrors(errs); return }
    setFieldErrors({})
    await signIn(employeeId.trim(), password)
  }

  // Also used right after choosing a new password following an office reset.
  const signIn = async (username, pw) => {
    setLoading(true)

    const saveAndGo = (profile) => {
      localStorage.setItem('signedInProfile', JSON.stringify(profile))
      window.dispatchEvent(new Event('profileChanged'))
      navigate('/teacher')
    }

    try {
      const res = await fetch(`${API}/api/teachers/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password: pw }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || 'Invalid Employee ID or password. Please try again.')
        setLoading(false)
        return
      }
      if (data.mustChangePassword) {
        setChange({ ticket: data.changeTicket, username: data.username })
        setPassword('')
        setLoading(false)
        return
      }
      saveAndGo({
        token:          data.token,
        role:           data.role,
        name:           data.name,
        username:       data.username,
        id:             data.teacherId,
        teacherId:      data.teacherId,
        staffId:        data.staffId,
        email:          data.email,
        phone:          data.phone,
        photo:          data.photo ? (data.photo.startsWith('/media/') ? `${API}${data.photo}` : data.photo) : null,
        gender:         data.gender,
        nationality:    data.nationality,
        address:        data.address,
        qualification:  data.qualification,
        position:       data.position,
        yearsOfService: data.yearsOfService,
        status:         data.status,
        department:     data.department,
        yearGroup:      data.yearGroup,
        classTeacherOf: data.classTeacherOf,
        subject:        data.subject,
      })
    } catch {
      setError('Could not connect to server. Please try again.')
      setLoading(false)
    }
  }

  // ── Forgot view ───────────────────────────────────────────
  if (change) {
    return (
      <ChooseNewPassword
        ticket={change.ticket}
        username={change.username}
        iconClass="sl-icon--teacher"
        buttonClass="sl-btn--teacher"
        onDone={(pw) => { const u = change.username; setChange(null); return signIn(u, pw) }}
        onCancel={() => setChange(null)}
      />
    )
  }

  if (view === 'forgot') {
    return (
      <ForgotPassword role="teacher" idLabel="Employee ID" placeholder="e.g. ACH-T-001"
        iconClass="sl-icon--teacher" buttonClass="sl-btn--teacher" onBack={() => setView('login')} />
    )
  }

  // ── Main login view ───────────────────────────────────────
  return (
    <div className="sl-shell">
      <ZesMark className="sl-credit" />
      <div className="sl-card">

        <div className="sl-icon-wrap sl-icon--teacher">
          <FiUser size={28} />
        </div>
        <h1 className="sl-title">Teacher Portal</h1>
        <p className="sl-subtitle">Sign in with your Employee ID and password</p>

        {error && (
          <div className="sl-alert" role="alert">
            <FiAlertCircle size={15} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleLogin} className="sl-form" noValidate>

          {/* Employee ID */}
          <div className={`sl-field${fieldErrors.employeeId ? ' sl-field--error' : ''}`}>
            <label htmlFor="employeeId">Employee ID</label>
            <div className="sl-input-wrap">
              <FiUser className="sl-input-icon" />
              <input
                ref={idRef}
                id="employeeId"
                type="text"
                placeholder="e.g. ACH-T-001"
                value={employeeId}
                onChange={e => { setEmployeeId(e.target.value); setFieldErrors(p => ({ ...p, employeeId: '' })) }}
                disabled={loading}
                autoComplete="username"
                aria-describedby={fieldErrors.employeeId ? 'err-id' : undefined}
              />
            </div>
            {fieldErrors.employeeId && (
              <span id="err-id" className="sl-field-err">
                <FiAlertCircle size={12} /> {fieldErrors.employeeId}
              </span>
            )}
          </div>

          {/* Password */}
          <div className={`sl-field${fieldErrors.password ? ' sl-field--error' : ''}`}>
            <div className="sl-label-row">
              <label htmlFor="password">Password</label>
              <button type="button" className="sl-link" onClick={() => setView('forgot')}>
                Forgot password?
              </button>
            </div>
            <div className="sl-input-wrap">
              <FiLock className="sl-input-icon" />
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                placeholder="Enter your password"
                value={password}
                onChange={e => { setPassword(e.target.value); setFieldErrors(p => ({ ...p, password: '' })) }}
                disabled={loading}
                autoComplete="current-password"
                aria-describedby={fieldErrors.password ? 'err-pw' : undefined}
              />
              <button
                type="button"
                className="sl-pw-toggle"
                onClick={() => setShowPassword(v => !v)}
                disabled={loading}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <FiEyeOff size={16} /> : <FiEye size={16} />}
              </button>
            </div>
            {fieldErrors.password && (
              <span id="err-pw" className="sl-field-err">
                <FiAlertCircle size={12} /> {fieldErrors.password}
              </span>
            )}
          </div>

          <button type="submit" className="sl-btn sl-btn--teacher" disabled={loading}>
            {loading ? <><Spinner /> Signing in…</> : 'Sign In'}
          </button>

        </form>

        <div className="sl-footer">
          <p>Need access? <a href="mailto:it@achimota.edu.gh" className="sl-link">Contact IT Support</a></p>
        </div>

        <div className="sl-switch-roles">
          <span>Switch to</span>
          <button className="sl-role-chip sl-role-chip--student" onClick={() => navigate('/login/student')}>
            <FiBookOpen size={12} /> Student
          </button>
          <button className="sl-role-chip sl-role-chip--admin" onClick={() => navigate('/login/admin')}>
            <FiShield size={12} /> Admin
          </button>
        </div>

      </div>
    </div>
  )
}
