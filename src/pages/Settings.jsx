import { createContext, useContext, useEffect, useId, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import {
  FiSun, FiMoon, FiDroplet, FiFeather, FiCloud, FiMonitor,
  FiChevronDown, FiCheck, FiLock, FiAlertCircle, FiSmartphone, FiEye,
  FiBell, FiMessageSquare, FiBook, FiImage, FiCompass, FiCloudOff, FiLoader, FiRotateCcw, FiLogOut,
} from 'react-icons/fi'
import { Icons } from '../assets/icons'
import API from '../config/api'
import useCurrentSession from '../hooks/useCurrentSession'
import { useSettings } from '../contexts/SettingsContext.jsx'
import { storeRenewedToken } from '../config/session'
import { playChime } from '../config/chime'
import '../styles/Settings.css'
import ZesMark from '../components/ZesMark'

/* Settings page.
 *
 * Every control reads and writes through useSettings(): signed in, each change
 * is saved to the account (and so follows you to any device); as a guest it
 * stays on this device. The topbar search filters rows by label, hint and
 * keywords. */

const SearchContext = createContext('')
const RowContext = createContext(null)

const norm = (s) => String(s || '').toLowerCase()

// ── Building blocks ───────────────────────────────────────────────────────

function Section({ title, icon: Icon, children, defaultOpen = false }) {
  const query = useContext(SearchContext)
  const [open, setOpen] = useState(defaultOpen)
  const isOpen = open || !!query   // searching opens every section with a match
  const bodyId = useId()
  return (
    <section className="sett-section">
      <button
        type="button"
        className="sett-section__header"
        onClick={() => setOpen(v => !v)}
        aria-expanded={isOpen}
        aria-controls={bodyId}
      >
        <span className="sett-section__title-group">
          {Icon && <Icon className="sett-section__icon" />}
          <span className="sett-section__title">{title}</span>
        </span>
        <FiChevronDown className={`sett-chevron${isOpen ? ' sett-chevron--open' : ''}`} />
      </button>
      <div id={bodyId} className={`sett-section__body${isOpen ? ' sett-section__body--open' : ''}`}>
        {children}
      </div>
    </section>
  )
}

/** One setting. `wide` puts the control under the label on phones (segmented
 *  controls with many options); `stacked` always does. */
function Row({ label, hint, keywords = '', wide, stacked, children }) {
  const query = useContext(SearchContext)
  const labelId = useId()
  const hidden = !!query && !norm(`${label} ${hint} ${keywords}`).includes(query)
  const cls = `sett-row${wide ? ' sett-row--wide' : ''}${stacked ? ' sett-row--stacked' : ''}`
  return (
    <div className={cls} hidden={hidden}>
      <div className="sett-row__label-group">
        <span className="sett-row__label" id={labelId}>{label}</span>
        {hint && <span className="sett-row__hint">{hint}</span>}
      </div>
      <RowContext.Provider value={labelId}>
        <div className="sett-row__control">{children}</div>
      </RowContext.Provider>
    </div>
  )
}

function Toggle({ checked, onChange, disabled }) {
  const labelId = useContext(RowContext)
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!!checked}
      aria-labelledby={labelId}
      disabled={disabled}
      className={`sett-toggle${checked ? ' sett-toggle--on' : ''}${disabled ? ' sett-toggle--disabled' : ''}`}
      onClick={() => !disabled && onChange(!checked)}
    >
      <span className="sett-toggle__thumb" />
    </button>
  )
}

function Select({ value, onChange, options }) {
  const labelId = useContext(RowContext)
  return (
    <div className="sett-select-wrap">
      <select
        className="sett-select"
        aria-labelledby={labelId}
        value={String(value)}
        onChange={e => {
          const picked = options.find(o => String(o.value) === e.target.value)
          onChange(picked ? picked.value : e.target.value)
        }}
      >
        {options.map(o => <option key={o.value} value={String(o.value)}>{o.label}</option>)}
      </select>
      <FiChevronDown className="sett-select-arrow" />
    </div>
  )
}

function SegmentedControl({ value, onChange, options }) {
  const labelId = useContext(RowContext)
  return (
    <div className="sett-seg" role="radiogroup" aria-labelledby={labelId}>
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className={`sett-seg__btn${value === o.value ? ' sett-seg__btn--active' : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.icon && <o.icon />}
          {o.label}
        </button>
      ))}
    </div>
  )
}

const STATUS = {
  device:  { icon: FiSmartphone, text: 'Saved on this device' },
  loading: { icon: FiLoader,     text: 'Loading your settings…' },
  saving:  { icon: FiLoader,     text: 'Saving…' },
  synced:  { icon: FiCheck,      text: 'Saved to your account' },
  offline: { icon: FiCloudOff,   text: 'Offline — will save when you reconnect' },
}

function SyncStatus({ status }) {
  const s = STATUS[status] || STATUS.device
  return (
    <span className={`sett-sync sett-sync--${status}`} role="status" aria-live="polite">
      <s.icon size={13} /> {s.text}
    </span>
  )
}

// ── Account: password + other devices ─────────────────────────────────────

// One endpoint per role — each keeps its own auth shape (URL param vs bearer
// token), so this just picks the right request.
function changePasswordRequest(session, currentPassword, newPassword) {
  const body = JSON.stringify({ currentPassword, newPassword })
  if (session.role === 'admin') {
    return fetch(`${API}/api/admin/password`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.token}` },
      body,
    })
  }
  const path = session.role === 'teacher'
    ? `/api/teachers/${session.id}/password`
    : `/api/students/${session.id}/password`
  return fetch(`${API}${path}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body })
}

function ChangePasswordForm({ session }) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword]         = useState('')
  const [confirm, setConfirm]                 = useState('')
  const [saving, setSaving]                   = useState(false)
  const [error, setError]                     = useState('')
  const [done, setDone]                       = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (!currentPassword) { setError('Enter your current password'); return }
    if (newPassword.length < 8) { setError('New password must be at least 8 characters'); return }
    if (newPassword !== confirm) { setError('New passwords do not match'); return }

    setSaving(true)
    try {
      const res = await changePasswordRequest(session, currentPassword, newPassword)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data.error || 'Could not update password'); return }
      // Other sessions are now signed out; keep this one with the new token.
      storeRenewedToken(data.token)
      setDone(true)
      setCurrentPassword(''); setNewPassword(''); setConfirm('')
      setTimeout(() => setDone(false), 3000)
    } catch {
      setError('Could not connect to server. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="sett-pw-form" onSubmit={submit}>
      <div className="sett-pw-field">
        <label htmlFor="sett-pw-current">Current password</label>
        <input id="sett-pw-current" type="password" className="sett-input" value={currentPassword}
          onChange={e => setCurrentPassword(e.target.value)} autoComplete="current-password" />
      </div>
      <div className="sett-pw-field">
        <label htmlFor="sett-pw-new">New password</label>
        <input id="sett-pw-new" type="password" className="sett-input" value={newPassword}
          onChange={e => setNewPassword(e.target.value)} placeholder="At least 8 characters" autoComplete="new-password" />
      </div>
      <div className="sett-pw-field">
        <label htmlFor="sett-pw-confirm">Confirm new password</label>
        <input id="sett-pw-confirm" type="password" className="sett-input" value={confirm}
          onChange={e => setConfirm(e.target.value)} autoComplete="new-password" />
      </div>

      {error && <span className="sett-pw-error"><FiAlertCircle size={13} /> {error}</span>}
      {done && <span className="sett-pw-success"><FiCheck size={13} /> Password updated</span>}

      <button type="submit" className="sett-pw-submit" disabled={saving}>
        {saving ? 'Saving…' : 'Update password'}
      </button>
    </form>
  )
}

function SignOutOthers() {
  const [state, setState] = useState('idle') // idle | confirm | busy | done | error
  const run = async () => {
    setState('busy')
    try {
      const res = await fetch(`${API}/api/settings/sign-out-others`, { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.token) throw new Error()
      storeRenewedToken(data.token)
      setState('done')
      setTimeout(() => setState('idle'), 4000)
    } catch {
      setState('error')
    }
  }
  if (state === 'confirm') {
    return (
      <div className="sett-inline-actions">
        <button type="button" className="sett-btn" onClick={() => setState('idle')}>Cancel</button>
        <button type="button" className="sett-btn sett-btn--danger" onClick={run}>Sign them out</button>
      </div>
    )
  }
  return (
    <div className="sett-inline-actions">
      {state === 'done' && <span className="sett-pw-success"><FiCheck size={13} /> Done</span>}
      {state === 'error' && <span className="sett-pw-error"><FiAlertCircle size={13} /> Try again</span>}
      <button type="button" className="sett-btn" disabled={state === 'busy'} onClick={() => setState('confirm')}>
        <FiLogOut size={14} /> {state === 'busy' ? 'Signing out…' : 'Sign out'}
      </button>
    </div>
  )
}

// ── Options ───────────────────────────────────────────────────────────────

const THEMES = [
  { value: 'system', label: 'Auto', icon: FiMonitor },
  { value: 'light',  label: 'Light',  icon: FiSun },
  { value: 'dark',   label: 'Dark',   icon: FiMoon },
  { value: 'ocean',  label: 'Ocean',  icon: FiDroplet },
  { value: 'forest', label: 'Forest', icon: FiFeather },
  { value: 'sunset', label: 'Sunset', icon: FiCloud },
]
const FONT_SCALES = [
  { value: 'small', label: 'Small' }, { value: 'medium', label: 'Default' },
  { value: 'large', label: 'Large' }, { value: 'xlarge', label: 'Largest' },
]
const STUDENT_START = [
  { value: 'status', label: 'Status' }, { value: 'profile', label: 'Profile' },
  { value: 'records', label: 'Records' }, { value: 'house', label: 'House' }, { value: 'transcript', label: 'Transcript' },
]
const TEACHER_START = [
  { value: 'last', label: 'Where I left off' }, { value: 'assessment', label: 'Assessment' },
  { value: 'schedule', label: 'Schedule' }, { value: 'lesson-notes', label: 'Lesson notes' },
  { value: 'syllabus', label: 'Syllabus' }, { value: 'media', label: 'Media' },
  { value: 'profile', label: 'Profile' },
]

const notificationsSupported = () => typeof window !== 'undefined' && 'Notification' in window

// ── Page ──────────────────────────────────────────────────────────────────

export default function Settings() {
  const { setSideMenu, setSearchConfig, setNotchText, setNotchIcon } = useOutletContext()
  const session = useCurrentSession()
  const { settings: s, update, reset, status, error, isAccount, accountKind } = useSettings()
  const [query, setQuery] = useState('')
  const [notifyNote, setNotifyNote] = useState('')
  const [confirmReset, setConfirmReset] = useState(false)

  useEffect(() => {
    setNotchText('Settings')
    setNotchIcon(<Icons.settings />)
    setSearchConfig({
      visible: true,
      placeholder: 'Search settings…',
      handler: (v) => setQuery(norm(v).trim()),
    })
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
  }, [setSideMenu, setSearchConfig, setNotchText, setNotchIcon])

  // Background notifications need the browser's permission first.
  const setBackgroundNotifications = async (on) => {
    setNotifyNote('')
    if (!on) { update('backgroundNotifications', false); return }
    if (!notificationsSupported()) { setNotifyNote('This browser does not support notifications.'); return }
    let permission = Notification.permission
    if (permission === 'default') {
      try { permission = await Notification.requestPermission() } catch { permission = 'denied' }
    }
    if (permission === 'granted') update('backgroundNotifications', true)
    else setNotifyNote('Notifications are blocked for this site. Allow them in your browser settings, then try again.')
  }

  const isStudent = accountKind === 'student'
  const isTeacher = accountKind === 'teacher'
  const libraryTabs = useMemo(() => [
    { value: 'browse', label: 'Browse' },
    { value: 'digital', label: 'Digital' },
    { value: 'saved', label: 'Saved' },
    ...(isStudent ? [{ value: 'loans', label: 'My loans' }] : []),
  ], [isStudent])

  const doReset = async () => { setConfirmReset(false); await reset() }

  return (
    <SearchContext.Provider value={query}>
    <div className={`settings-main${query ? ' settings-main--searching' : ''}`}>
      <div className="settings-page">

        <h1 className="ak-sr-only">Settings</h1>
        <div className="sett-header">
          <SyncStatus status={status} />
        </div>
        {error && <p className="sett-banner sett-banner--error"><FiAlertCircle size={14} /> {error}</p>}

        {/* ═══════════════ APPEARANCE & LAYOUT ═══════════════ */}
        <Section title="Appearance & layout" icon={FiSun} defaultOpen>
          <Row label="Theme" hint="Auto follows your device's light or dark mode" keywords="dark light colour color mode" wide>
            <SegmentedControl value={s.theme} onChange={v => update('theme', v)} options={THEMES} />
          </Row>
          <Row label="Compact top bar on phones" hint="Fold the top bar into the notch on small screens to leave more room for the page" keywords="topbar header mobile notch">
            <Toggle checked={s.compactTopbar} onChange={v => update('compactTopbar', v)} />
          </Row>
          <Row label="Tab names in the notch" hint="On phones, show the name of the current tab beside its icon" keywords="labels notch tabs mobile">
            <Toggle checked={s.notchLabels} onChange={v => update('notchLabels', v)} />
          </Row>
          <Row label="Left-handed controls" hint="Move floating buttons and the section menu to the left side" keywords="hand handedness left right buttons thumb" wide>
            <SegmentedControl value={s.handedness} onChange={v => update('handedness', v)}
              options={[{ value: 'right', label: 'Right hand' }, { value: 'left', label: 'Left hand' }]} />
          </Row>
          <Row label="Badge sounds" hint="Play a note when you press a key on the home page badge" keywords="sound audio piano badge keys music">
            <Toggle checked={s.badgeSounds} onChange={v => update('badgeSounds', v)} />
          </Row>
        </Section>

        {/* ═══════════════ ACCESSIBILITY ═══════════════ */}
        <Section title="Accessibility" icon={FiEye}>
          <Row label="Text size" hint="Adjusts the size of text across the app" keywords="font large small zoom read" wide>
            <SegmentedControl value={s.fontScale} onChange={v => update('fontScale', v)} options={FONT_SCALES} />
          </Row>
          <Row label="High contrast" hint="Stronger borders and text for easier reading" keywords="contrast vision">
            <Toggle checked={s.highContrast} onChange={v => update('highContrast', v)} />
          </Row>
          <Row label="Reduce motion" hint="Turn off most animations and transitions" keywords="animation motion vestibular">
            <Toggle checked={s.reducedMotion} onChange={v => update('reducedMotion', v)} />
          </Row>
          <Row label="Visible focus outlines" hint="Show a clear outline around the item you're on when using a keyboard" keywords="keyboard focus outline tab">
            <Toggle checked={s.focusIndicators} onChange={v => update('focusIndicators', v)} />
          </Row>
        </Section>

        {/* ═══════════════ START PAGES ═══════════════ */}
        {(isStudent || isTeacher) && (
          <Section title="Start page" icon={FiCompass}>
            {isStudent && (
              <Row label="Open my portal on" hint="The section you land on when you open the student portal" keywords="start home default section portal">
                <Select value={s.studentStartSection} onChange={v => update('studentStartSection', v)} options={STUDENT_START} />
              </Row>
            )}
            {isTeacher && (
              <Row label="Open my portal on" hint="The section you land on when you open the teacher portal" keywords="start home default section portal">
                <Select value={s.teacherStartSection} onChange={v => update('teacherStartSection', v)} options={TEACHER_START} />
              </Row>
            )}
          </Section>
        )}

        {/* ═══════════════ NOTIFICATIONS ═══════════════ */}
        <Section title="Notifications" icon={FiBell}>
          <Row label="New message alerts" hint="Show a pop-up when a message arrives while you're on another page" keywords="chat message popup toast">
            <Toggle checked={s.messageAlerts} onChange={v => update('messageAlerts', v)} />
          </Row>
          <Row label="Announcement alerts" hint="Tell me when a new announcement is posted for me" keywords="announcement notice notification bell">
            <Toggle checked={s.announcementAlerts !== false} onChange={v => update('announcementAlerts', v)} />
          </Row>
          <Row label="Alert sound" hint="Play a short chime with each alert" keywords="sound audio chime">
            <div className="sett-inline-actions">
              <button type="button" className="sett-btn sett-btn--ghost" onClick={playChime}>Test</button>
              <Toggle checked={s.alertSound} onChange={v => update('alertSound', v)} />
            </div>
          </Row>
          <Row
            label="Notify me in the background"
            hint={notifyNote || 'Use your device\'s notifications when Motown is open in another tab or minimised'}
            keywords="push browser notification background"
          >
            <Toggle checked={s.backgroundNotifications} onChange={setBackgroundNotifications} disabled={!notificationsSupported()} />
          </Row>
        </Section>

        {/* ═══════════════ CHAT & PRIVACY ═══════════════ */}
        {isAccount && (
          <Section title="Chat & privacy" icon={FiMessageSquare}>
            <Row
              label="Enter key sends"
              hint={s.enterToSend ? 'Enter sends · Shift+Enter starts a new line' : 'Enter starts a new line · Ctrl+Enter sends'}
              keywords="keyboard enter send chat message"
            >
              <Toggle checked={s.enterToSend} onChange={v => update('enterToSend', v)} />
            </Row>
            {(isStudent || isTeacher) && (
              <Row label="Who can message me directly" hint="Group chats are not affected" keywords="privacy direct message dm block students staff" wide>
                <SegmentedControl value={s.allowMessagesFrom} onChange={v => update('allowMessagesFrom', v)}
                  options={[{ value: 'everyone', label: 'Everyone' }, { value: 'staff', label: 'Staff only' }]} />
              </Row>
            )}
          </Section>
        )}

        {/* ═══════════════ LIBRARY ═══════════════ */}
        <Section title="Library" icon={FiBook}>
          <Row label="Open the library on" hint="The tab shown when you open the library" keywords="start default tab books">
            <Select value={s.libraryDefaultTab} onChange={v => update('libraryDefaultTab', v)} options={libraryTabs} />
          </Row>
          <Row label="Show available books only" hint="Hide books that are all borrowed right now" keywords="filter available borrow">
            <Toggle checked={s.libraryAvailableOnly} onChange={v => update('libraryAvailableOnly', v)} />
          </Row>
          <Row label="Sort books by" keywords="order sort title author newest">
            <Select value={s.librarySort} onChange={v => update('librarySort', v)}
              options={[{ value: 'title', label: 'Title' }, { value: 'author', label: 'Author' }, { value: 'newest', label: 'Newest first' }]} />
          </Row>
          {isStudent && (
            <Row label="Due-date reminder" hint="Mark a loan as due soon this many days before it's due" keywords="due loan return reminder overdue">
              <Select value={s.libraryDueReminderDays} onChange={v => update('libraryDueReminderDays', v)}
                options={[1, 2, 3, 5, 7].map(n => ({ value: n, label: `${n} day${n === 1 ? '' : 's'} before` }))} />
            </Row>
          )}
        </Section>

        {/* ═══════════════ GALLERY & DATA ═══════════════ */}
        <Section title="Gallery & data usage" icon={FiImage}>
          <Row label="Gallery columns" hint="Auto picks a layout to suit your screen" keywords="grid layout photos" wide>
            <SegmentedControl value={s.galleryColumns} onChange={v => update('galleryColumns', v)}
              options={[{ value: 'auto', label: 'Auto' }, { value: '1', label: '1' }, { value: '2', label: '2' }, { value: '3', label: '3' }]} />
          </Row>
          <Row label="Gallery animations" hint="Fade and zoom effects when browsing photos" keywords="animation motion photos">
            <Toggle checked={s.galleryAnimations} onChange={v => update('galleryAnimations', v)} />
          </Row>
          <Row label="Data saver" hint="Load smaller images in the gallery and on pages, and skip gallery animations" keywords="mobile data bandwidth images quality">
            <Toggle checked={s.dataSaver} onChange={v => update('dataSaver', v)} />
          </Row>
        </Section>

        {/* ═══════════════ ACCOUNT & SECURITY ═══════════════ */}
        {session && (
          <Section title="Account & security" icon={FiLock} defaultOpen={false}>
            <Row label={session.role === 'admin' ? 'Username' : 'ID'} hint="Assigned when your account was created" keywords="account username id">
              <span className="sett-readonly-value">{session.id || session.displayName}</span>
            </Row>
            <Row label="Role" keywords="account">
              <span className="sett-readonly-value sett-readonly-value--capitalize">{session.role}</span>
            </Row>
            <Row label="Where your settings are kept" keywords="sync account device save"
              hint={isAccount ? 'Saved to your account, so they follow you to any device you sign in on' : 'Saved on this device only'}>
              <span className="sett-readonly-value sett-readonly-value--capitalize">{isAccount ? 'Account' : 'This device'}</span>
            </Row>
            <Row label="Password" hint="Change the password you sign in with" keywords="password security change" stacked>
              <ChangePasswordForm session={session} />
            </Row>
            {isAccount && (
              <Row label="Sign out other devices" hint="Signs you out everywhere except here — use it if you signed in on a shared or lost device" keywords="security sessions devices logout sign out">
                <SignOutOthers />
              </Row>
            )}
          </Section>
        )}

        {/* ── Reset ── */}
        <div className="sett-danger-zone" hidden={!!query && !'reset defaults restore'.includes(query)}>
          <div className="sett-danger-zone__text">
            <strong>Reset all settings</strong>
            <span>
              Restore every setting above to its default{isAccount ? ' on all your devices' : ''}. Your account and saved content are unaffected.
            </span>
          </div>
          {confirmReset ? (
            <div className="sett-inline-actions">
              <button className="sett-btn" onClick={() => setConfirmReset(false)} type="button">Cancel</button>
              <button className="sett-danger-zone__btn" onClick={doReset} type="button">Reset</button>
            </div>
          ) : (
            <button className="sett-danger-zone__btn" onClick={() => setConfirmReset(true)} type="button">
              <FiRotateCcw size={14} /> Reset to defaults
            </button>
          )}
        </div>

        <p className="sett-empty" hidden={!query}>No settings match “{query}”.</p>

        <footer className="sett-credit" hidden={!!query}>
          <ZesMark label="Motown · designed and built by" />
        </footer>

      </div>
    </div>
    </SearchContext.Provider>
  )
}
