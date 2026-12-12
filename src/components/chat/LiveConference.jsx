/**
 * LiveConference — Chat → Live Conference.
 *
 * Teachers and admins create a conference (group voice call or video call)
 * for an audience: everyone, all students, chosen classes, all teachers / all
 * admins (management, academics and data admins only), or invite-only. Every
 * conference has a join code the host can share with anyone else.
 *
 * Everyone sees the conferences open to them, can join with a code, and in the
 * room sees who is there, raises a hand and uses the room chat. Live audio and
 * video are not built yet: the stage and the mic/camera buttons say
 * "Coming soon". Backend: routes/conferences.js, socket.js, utils/conferences.js.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { io } from 'socket.io-client'
import {
  FiVideo, FiPhone, FiPlus, FiX, FiUsers, FiClock, FiCopy, FiRefreshCw, FiLogIn,
  FiMic, FiMicOff, FiVideoOff, FiMessageSquare, FiSend, FiStopCircle, FiLock, FiGlobe,
  FiBookOpen, FiBriefcase, FiShield, FiSearch, FiCheck, FiPlay,
} from 'react-icons/fi'
import { MdOutlinePanTool } from 'react-icons/md'
import API from '../../config/api'
import { profileToken, adminToken } from '../../config/session'
import { useSocket } from '../../contexts/SocketContext.jsx'
import '../../styles/components/LiveConference.css'

const AUDIENCE = {
  everyone: { label: 'Everyone',      hint: 'All students, teachers and admins', Icon: FiGlobe },
  students: { label: 'All students',  hint: 'Every student in the school',       Icon: FiUsers },
  classes:  { label: 'Chosen classes', hint: 'Students of the classes you pick, and their class teachers', Icon: FiBookOpen },
  teachers: { label: 'All teachers',  hint: 'Every teacher',                     Icon: FiBriefcase },
  admins:   { label: 'All admins',    hint: 'Every admin office',                Icon: FiShield },
  invite:   { label: 'Invite only',   hint: 'Only people you give the join code', Icon: FiLock },
}
const MODE = {
  audio: { label: 'Group voice call', short: 'Voice call', Icon: FiPhone },
  video: { label: 'Video call',       short: 'Video call', Icon: FiVideo },
}

const audienceText = (a) => a?.type === 'classes' && a.classNames?.length
  ? (a.classNames.length <= 3 ? a.classNames.join(', ') : `${a.classNames.slice(0, 2).join(', ')} +${a.classNames.length - 2} more`)
  : AUDIENCE[a?.type]?.label || 'Invite only'

const initials = (name = '') => name.split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?'
const timeOf = (d) => new Date(d).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
const whenText = (c) => {
  if (c.status === 'scheduled' && c.startsAt) {
    const d = new Date(c.startsAt)
    const today = new Date().toDateString() === d.toDateString()
    return `${today ? 'Today' : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}, ${timeOf(d)}`
  }
  return c.startedAt ? `Started ${timeOf(c.startedAt)}` : ''
}

async function api(path, opts = {}) {
  const res = await fetch(`${API}/api/conferences${path}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error || 'Something went wrong. Try again.')
  return body
}

function useToast() {
  const [toast, setToast] = useState(null)
  const timer = useRef(null)
  const show = useCallback((text, kind = 'info') => {
    clearTimeout(timer.current)
    setToast({ text, kind, id: Date.now() })
    timer.current = setTimeout(() => setToast(null), 2800)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])
  return [toast, show]
}

function CodeChip({ code, onCopy }) {
  if (!code) return null
  return (
    <button type="button" className="lc-code" onClick={() => onCopy(code)} title="Copy the join code">
      <span className="lc-code__label">Code</span>
      <strong>{code}</strong>
      <FiCopy size={13} aria-hidden="true" />
    </button>
  )
}

/* ── One conference in the list ── */
function ConferenceCard({ c, onJoin, onStart, onEnd, onNewCode, onCopy, busy }) {
  const M = MODE[c.mode] || MODE.video
  const live = c.status === 'live'
  return (
    <article className={`lc-card${live ? ' is-live' : ''}`}>
      <div className={`lc-card__icon is-${c.mode}`}><M.Icon size={18} /></div>
      <div className="lc-card__main">
        <div className="lc-card__top">
          {live ? <span className="lc-live"><i aria-hidden="true" />Live</span> : <span className="lc-soon"><FiClock size={11} /> {whenText(c)}</span>}
          <span className="lc-card__mode">{M.short}</span>
        </div>
        <h3>{c.title}</h3>
        <p className="lc-card__meta">
          {c.isHost ? 'You’re hosting' : `Hosted by ${c.hostName || 'a teacher'}`} · {audienceText(c.audience)}
        </p>
        {c.description && <p className="lc-card__desc">{c.description}</p>}
        {live && (
          <p className="lc-card__people">
            <FiUsers size={12} /> {c.inRoom.length ? `${c.inRoom.length} in the room${c.inRoom.length <= 3 ? `: ${c.inRoom.join(', ')}` : ''}` : 'Nobody in the room yet'}
          </p>
        )}
        {c.canManage && (
          <div className="lc-card__host">
            <CodeChip code={c.joinCode} onCopy={onCopy} />
            <button type="button" className="lc-link" onClick={() => onNewCode(c)} disabled={busy}><FiRefreshCw size={12} /> New code</button>
            <button type="button" className="lc-link is-danger" onClick={() => onEnd(c)} disabled={busy}><FiStopCircle size={12} /> {live ? 'End' : 'Cancel'}</button>
          </div>
        )}
      </div>
      <div className="lc-card__actions">
        {live
          ? <button type="button" className="lc-btn" onClick={() => onJoin(c)} disabled={busy}><FiLogIn size={14} /> Join</button>
          : c.canManage
            ? <button type="button" className="lc-btn" onClick={() => onStart(c)} disabled={busy}><FiPlay size={14} /> Start now</button>
            : <span className="lc-wait">Not started</span>}
      </div>
    </article>
  )
}

/* ── New conference ── */
function CreateDialog({ options, onClose, onCreated }) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [mode, setMode] = useState('video')
  const [type, setType] = useState(options.audiences.includes('classes') ? 'classes' : 'invite')
  const [classIds, setClassIds] = useState([])
  const [classQuery, setClassQuery] = useState('')
  const [when, setWhen] = useState('now')
  const [startsAt, setStartsAt] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const byYear = useMemo(() => {
    const q = classQuery.trim().toLowerCase()
    const out = {}
    for (const c of options.classes) {
      if (q && !`${c.name} ${c.department}`.toLowerCase().includes(q)) continue
      ;(out[c.yearGroup] ||= []).push(c)
    }
    return Object.entries(out)
  }, [options.classes, classQuery])
  const toggleClass = (id) => setClassIds((ids) => ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id])
  const toggleYear = (list) => {
    const ids = list.map((c) => c._id)
    const all = ids.every((id) => classIds.includes(id))
    setClassIds((cur) => all ? cur.filter((id) => !ids.includes(id)) : [...new Set([...cur, ...ids])])
  }

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (!title.trim()) return setError('Give the conference a title')
    if (type === 'classes' && !classIds.length) return setError('Choose at least one class')
    if (when === 'later' && !startsAt) return setError('Pick a start date and time')
    setBusy(true)
    try {
      const conf = await api('', {
        method: 'POST',
        body: JSON.stringify({ title, description, mode, audience: { type, classIds }, startsAt: when === 'later' ? new Date(startsAt).toISOString() : undefined }),
      })
      onCreated(conf)
    } catch (err) { setError(err.message); setBusy(false) }
  }

  return createPortal(
    <div className="lc-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <form className="lc-dialog" role="dialog" aria-modal="true" aria-labelledby="lc-create-title" onSubmit={submit}>
        <header className="lc-dialog__head">
          <h2 id="lc-create-title">New live conference</h2>
          <button type="button" className="lc-icon-btn" onClick={onClose} aria-label="Close" disabled={busy}><FiX size={18} /></button>
        </header>
        <div className="lc-dialog__body">
          <label className="lc-field">
            <span>Title</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="e.g. Physics revision — waves" autoFocus />
          </label>
          <label className="lc-field">
            <span>What it’s about <em>(optional)</em></span>
            <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} placeholder="Anything people should know or bring" />
          </label>

          <fieldset className="lc-field">
            <legend>Type</legend>
            <div className="lc-segment">
              {Object.entries(MODE).map(([k, m]) => (
                <button key={k} type="button" className={mode === k ? 'is-on' : ''} aria-pressed={mode === k} onClick={() => setMode(k)}>
                  <m.Icon size={15} /> {m.label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="lc-field">
            <legend>Who it’s for</legend>
            <div className="lc-audiences">
              {options.audiences.map((a) => {
                const A = AUDIENCE[a]
                return (
                  <label key={a} className={`lc-audience${type === a ? ' is-on' : ''}`}>
                    <input type="radio" name="lc-audience" value={a} checked={type === a} onChange={() => setType(a)} />
                    <A.Icon size={16} aria-hidden="true" />
                    <span><strong>{A.label}</strong><small>{A.hint}</small></span>
                  </label>
                )
              })}
            </div>
            {!options.audiences.includes('teachers') && (
              <p className="lc-note">All teachers and all admins can only be chosen by management, academics or data admins. Anyone can still be invited with the join code.</p>
            )}
          </fieldset>

          {type === 'classes' && (
            <fieldset className="lc-field">
              <legend>Classes <em>{classIds.length ? `${classIds.length} chosen` : ''}</em></legend>
              <div className="lc-classsearch"><FiSearch size={14} aria-hidden="true" /><input value={classQuery} onChange={(e) => setClassQuery(e.target.value)} placeholder="Find a class" aria-label="Find a class" /></div>
              <div className="lc-classes">
                {byYear.length === 0 && <p className="lc-note">{options.classes.length ? 'No class matches.' : 'No classes have been set up yet.'}</p>}
                {byYear.map(([year, list]) => (
                  <div key={year} className="lc-year">
                    <button type="button" className="lc-year__head" onClick={() => toggleYear(list)}>
                      {year} <span>{list.every((c) => classIds.includes(c._id)) ? 'Clear' : 'All'}</span>
                    </button>
                    <div className="lc-year__chips">
                      {list.map((c) => (
                        <button key={c._id} type="button" className={`lc-chip${classIds.includes(c._id) ? ' is-on' : ''}`} aria-pressed={classIds.includes(c._id)} onClick={() => toggleClass(c._id)}>
                          {classIds.includes(c._id) && <FiCheck size={12} />}{c.name}<small>{c.size}</small>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </fieldset>
          )}

          <fieldset className="lc-field">
            <legend>When</legend>
            <div className="lc-segment">
              <button type="button" className={when === 'now' ? 'is-on' : ''} aria-pressed={when === 'now'} onClick={() => setWhen('now')}>Start now</button>
              <button type="button" className={when === 'later' ? 'is-on' : ''} aria-pressed={when === 'later'} onClick={() => setWhen('later')}>Schedule</button>
            </div>
            {when === 'later' && <input type="datetime-local" className="lc-input" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} aria-label="Start date and time" />}
          </fieldset>
          {error && <p className="lc-error" role="alert">{error}</p>}
        </div>
        <footer className="lc-dialog__foot">
          <button type="button" className="lc-btn is-ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="lc-btn" disabled={busy}>{busy ? 'Creating…' : when === 'later' ? 'Schedule' : 'Create and join'}</button>
        </footer>
      </form>
    </div>,
    document.body
  )
}

/* ── The room ── */
function Room({ conf: initial, onLeave, showToast, setHideTopbar }) {
  const [conf, setConf] = useState(initial)
  const [people, setPeople] = useState([])     // others: { socketId, name, role, host, micOn, hand }
  const [hand, setHand] = useState(false)
  const [panel, setPanel] = useState(() => (window.innerWidth > 900 ? 'chat' : null))   // 'chat' | 'people' | null
  const [chat, setChat] = useState([])
  const [draft, setDraft] = useState('')
  const [connected, setConnected] = useState(false)
  const [unread, setUnread] = useState(0)
  const socketRef = useRef(null)
  const logRef = useRef(null)
  const panelRef = useRef(panel)
  useEffect(() => { panelRef.current = panel; if (panel === 'chat') setUnread(0) }, [panel])

  useEffect(() => {
    setHideTopbar?.(true)
    return () => setHideTopbar?.(false)
  }, [setHideTopbar])

  useEffect(() => {
    const s = io(API, { auth: { token: profileToken() || adminToken() } })
    socketRef.current = s
    s.on('connect', () => s.emit('join-room', { conferenceId: initial._id }))
    s.on('room-joined', ({ roster, conference }) => { setPeople(roster); if (conference) setConf(conference); setConnected(true) })
    s.on('user-joined', (p) => setPeople((list) => [...list.filter((x) => x.socketId !== p.socketId), p]))
    s.on('user-left', ({ socketId }) => setPeople((list) => list.filter((x) => x.socketId !== socketId)))
    s.on('peer-hand-state', ({ socketId, raised }) => setPeople((list) => list.map((x) => x.socketId === socketId ? { ...x, hand: raised } : x)))
    s.on('chat-message', (m) => {
      setChat((log) => [...log, { ...m, id: `${m.time}-${Math.random()}` }])
      if (panelRef.current !== 'chat') setUnread((n) => n + 1)
    })
    s.on('signal-error', ({ message }) => { showToast(message || 'Couldn’t join', 'error'); onLeave() })
    s.on('conference-ended', ({ by }) => { showToast(by ? `${by} ended the conference` : 'The conference has ended'); onLeave(true) })
    return () => { s.emit('leave-room'); s.disconnect() }
  }, [initial._id, onLeave, showToast])

  useEffect(() => { logRef.current?.scrollTo(0, logRef.current.scrollHeight) }, [chat, panel])

  const send = (e) => {
    e?.preventDefault()
    const text = draft.trim()
    if (!text) return
    socketRef.current?.emit('chat-message', { text })
    setChat((log) => [...log, { id: `me-${Date.now()}`, from: 'You', me: true, text, time: new Date().toISOString() }])
    setDraft('')
  }
  const toggleHand = () => { socketRef.current?.emit('hand-state', { raised: !hand }); setHand((h) => !h) }
  const soon = (what) => showToast(`${what} is coming soon. For now, use the room chat.`)
  const endForAll = async () => {
    if (!window.confirm('End this conference for everyone?')) return
    try { await api(`/${conf._id}/end`, { method: 'POST' }); onLeave(true) } catch (err) { showToast(err.message, 'error') }
  }
  const copy = (code) => { navigator.clipboard?.writeText(code).catch(() => {}); showToast('Join code copied') }

  const M = MODE[conf.mode] || MODE.video
  const everyone = [{ socketId: 'me', name: 'You', me: true, host: conf.canManage, hand }, ...people]
  const hands = everyone.filter((p) => p.hand).length

  return (
    <div className="lc-room">
      <header className="lc-room__head">
        <div className={`lc-card__icon is-${conf.mode}`}><M.Icon size={16} /></div>
        <div className="lc-room__title">
          <h2>{conf.title}</h2>
          <p>{M.label} · {audienceText(conf.audience)} · {connected ? `${everyone.length} here` : 'Connecting…'}</p>
        </div>
        {conf.canManage && <CodeChip code={conf.joinCode} onCopy={copy} />}
      </header>

      <div className="lc-room__body">
        <main className="lc-stage">
          <div className="lc-soonbar" role="note">
            <M.Icon size={15} aria-hidden="true" />
            <span><strong>Live {conf.mode === 'audio' ? 'audio' : 'audio and video'} — coming soon.</strong> You can see who’s here, raise your hand and chat.</span>
          </div>
          <div className={`lc-tiles${everyone.length <= 2 ? ' is-few' : ''}`}>
            {everyone.map((p) => (
              <div key={p.socketId} className={`lc-tile${p.me ? ' is-me' : ''}${p.hand ? ' has-hand' : ''}`}>
                <div className="lc-tile__avatar">{p.me ? 'You' : initials(p.name)}</div>
                <div className="lc-tile__name">
                  <span>{p.name}</span>
                  {p.host && <em>Host</em>}
                </div>
                <span className="lc-tile__state">
                  {p.hand && <MdOutlinePanTool size={14} className="lc-hand" title="Hand raised" />}
                  <FiMicOff size={13} title="Microphone off" />
                </span>
              </div>
            ))}
          </div>
        </main>

        {panel && (
          <aside className="lc-panel">
            <div className="lc-panel__tabs" role="tablist">
              <button type="button" role="tab" aria-selected={panel === 'chat'} className={panel === 'chat' ? 'is-on' : ''} onClick={() => setPanel('chat')}>Chat</button>
              <button type="button" role="tab" aria-selected={panel === 'people'} className={panel === 'people' ? 'is-on' : ''} onClick={() => setPanel('people')}>People <span>{everyone.length}</span></button>
              <button type="button" className="lc-icon-btn" onClick={() => setPanel(null)} aria-label="Close panel"><FiX size={16} /></button>
            </div>
            {panel === 'chat' ? (
              <>
                <div className="lc-chat" ref={logRef}>
                  {chat.length === 0 && <p className="lc-note">Messages here are seen by everyone in the room and aren’t saved.</p>}
                  {chat.map((m) => (
                    <div key={m.id} className={`lc-msg${m.me ? ' is-me' : ''}`}>
                      <span className="lc-msg__from">{m.from} <time>{timeOf(m.time)}</time></span>
                      <p>{m.text}</p>
                    </div>
                  ))}
                </div>
                <form className="lc-chat__form" onSubmit={send}>
                  <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Message everyone" maxLength={1000} aria-label="Message everyone" />
                  <button type="submit" className="lc-icon-btn is-accent" aria-label="Send" disabled={!draft.trim()}><FiSend size={16} /></button>
                </form>
              </>
            ) : (
              <ul className="lc-people">
                {[...everyone].sort((a, b) => Number(b.hand) - Number(a.hand) || Number(b.host) - Number(a.host)).map((p) => (
                  <li key={p.socketId}>
                    <span className="lc-people__avatar">{p.me ? 'You' : initials(p.name)}</span>
                    <span className="lc-people__name">{p.name}{p.host && <em>Host</em>}<small>{p.me ? '' : p.role}</small></span>
                    {p.hand && <MdOutlinePanTool size={15} className="lc-hand" title="Hand raised" />}
                  </li>
                ))}
              </ul>
            )}
          </aside>
        )}
      </div>

      <footer className="lc-toolbar">
        <button type="button" className="lc-tool is-soon" onClick={() => soon('Your microphone')} title="Microphone — coming soon">
          <FiMic size={18} /><span>Mic</span><i>Soon</i>
        </button>
        {conf.mode === 'video' && (
          <button type="button" className="lc-tool is-soon" onClick={() => soon('Your camera')} title="Camera — coming soon">
            <FiVideoOff size={18} /><span>Camera</span><i>Soon</i>
          </button>
        )}
        <button type="button" className={`lc-tool${hand ? ' is-on' : ''}`} onClick={toggleHand} aria-pressed={hand} title={hand ? 'Lower hand' : 'Raise hand'}>
          <MdOutlinePanTool size={18} /><span>{hand ? 'Lower hand' : 'Raise hand'}</span>{hands > 0 && !hand && <b>{hands}</b>}
        </button>
        <button type="button" className={`lc-tool${panel === 'chat' ? ' is-on' : ''}`} onClick={() => setPanel((p) => p === 'chat' ? null : 'chat')} title="Room chat">
          <FiMessageSquare size={18} /><span>Chat</span>{unread > 0 && <b>{unread}</b>}
        </button>
        <button type="button" className={`lc-tool${panel === 'people' ? ' is-on' : ''}`} onClick={() => setPanel((p) => p === 'people' ? null : 'people')} title="People">
          <FiUsers size={18} /><span>People</span>
        </button>
        <span className="lc-toolbar__gap" />
        {conf.canManage && (
          <button type="button" className="lc-tool is-danger" onClick={endForAll} title="End for everyone"><FiStopCircle size={18} /><span>End for all</span></button>
        )}
        <button type="button" className="lc-tool is-leave" onClick={() => onLeave()} title="Leave"><FiX size={18} /><span>Leave</span></button>
      </footer>
    </div>
  )
}

/* ── Page ── */
export default function LiveConference({ setHideTopbar }) {
  const signedIn = !!(profileToken() || adminToken())
  const { socket } = useSocket() || {}
  const [options, setOptions] = useState({ canCreate: false, audiences: [], classes: [] })
  const [list, setList] = useState([])
  const [loading, setLoading] = useState(true)
  const [code, setCode] = useState('')
  const [joining, setJoining] = useState(false)
  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState(null)   // just-scheduled conference, to show its code
  const [room, setRoom] = useState(null)
  const [busy, setBusy] = useState(false)
  const [toast, showToast] = useToast()

  const load = useCallback(() => {
    if (!signedIn) { setLoading(false); return }
    api('').then(setList).catch(() => {}).finally(() => setLoading(false))
  }, [signedIn])

  useEffect(() => {
    if (!signedIn) return
    load()
    api('/options').then(setOptions).catch(() => {})
  }, [signedIn, load])

  // Live updates (students/teachers), plus a refresh when coming back to the tab.
  useEffect(() => {
    if (!socket) return
    socket.on('conferences-changed', load)
    return () => socket.off('conferences-changed', load)
  }, [socket, load])
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVis)
    const t = setInterval(load, 30000)
    return () => { document.removeEventListener('visibilitychange', onVis); clearInterval(t) }
  }, [load])

  const copy = useCallback((c) => { navigator.clipboard?.writeText(c).catch(() => {}); showToast('Join code copied') }, [showToast])
  const leave = useCallback((ended) => { setRoom(null); if (ended !== undefined) load() }, [load])

  const joinWithCode = async (e) => {
    e.preventDefault()
    if (!code.trim()) return
    setJoining(true)
    try {
      const c = await api('/join', { method: 'POST', body: JSON.stringify({ code }) })
      setCode('')
      load()
      if (c.status === 'live') setRoom(c)
      else showToast(`Added “${c.title}”. You can join when the host starts it.`)
    } catch (err) { showToast(err.message, 'error') } finally { setJoining(false) }
  }

  const act = async (fn, okText) => {
    setBusy(true)
    try { const r = await fn(); if (okText) showToast(okText); load(); return r } catch (err) { showToast(err.message, 'error') } finally { setBusy(false) }
  }
  const start = (c) => act(() => api(`/${c._id}/start`, { method: 'POST' })).then((r) => r && setRoom(r))
  const end = (c) => window.confirm(`${c.status === 'live' ? 'End' : 'Cancel'} “${c.title}” for everyone?`) && act(() => api(`/${c._id}/end`, { method: 'POST' }), c.status === 'live' ? 'Conference ended' : 'Conference cancelled')
  const newCode = (c) => window.confirm('Make a new join code? The old one will stop working.') && act(() => api(`/${c._id}/code`, { method: 'POST' }), 'New join code ready')

  const onCreated = (c) => {
    setCreating(false)
    load()
    if (c.status === 'live') setRoom(c)
    else setCreated(c)
  }

  if (room) return <Room conf={room} onLeave={leave} showToast={showToast} setHideTopbar={setHideTopbar} />

  const live = list.filter((c) => c.status === 'live')
  const upcoming = list.filter((c) => c.status === 'scheduled').sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt))
  const cardProps = { onJoin: setRoom, onStart: start, onEnd: end, onNewCode: newCode, onCopy: copy, busy }

  return (
    <div className="lc-page">
      <section className="lc-hero">
        <div className="lc-hero__text">
          <h2>Live conferences</h2>
          <p>{options.canCreate
            ? 'Start a group voice or video call for a class, the whole school or people you invite with a code.'
            : 'Conferences your teachers set up for you show here. Got a join code? Enter it to join.'}</p>
        </div>
        {signedIn && (
          <div className="lc-hero__actions">
            <form className="lc-join" onSubmit={joinWithCode}>
              <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Join code, e.g. K7QM-4XR2" maxLength={12} aria-label="Join code" autoCapitalize="characters" spellCheck={false} />
              <button type="submit" className="lc-btn is-ghost" disabled={joining || !code.trim()}><FiLogIn size={14} /> {joining ? 'Joining…' : 'Join'}</button>
            </form>
            {options.canCreate && (
              <button type="button" className="lc-btn" onClick={() => setCreating(true)}><FiPlus size={15} /> New conference</button>
            )}
          </div>
        )}
      </section>

      {created && (
        <div className="lc-created" role="status">
          <FiCheck size={16} />
          <span><strong>“{created.title}” is scheduled</strong> for {whenText(created)}. Share the join code with anyone else you want there.</span>
          <CodeChip code={created.joinCode} onCopy={copy} />
          <button type="button" className="lc-icon-btn" onClick={() => setCreated(null)} aria-label="Dismiss"><FiX size={15} /></button>
        </div>
      )}

      {!signedIn ? (
        <div className="lc-empty"><FiVideo size={28} /><h3>Sign in to join live conferences</h3><p>Students, teachers and admins can join the conferences meant for them.</p></div>
      ) : loading ? (
        <div className="lc-list" aria-busy="true">{[0, 1].map((k) => <div key={k} className="lc-card lc-skel" />)}</div>
      ) : !live.length && !upcoming.length ? (
        <div className="lc-empty">
          <FiVideo size={28} />
          <h3>No conferences right now</h3>
          <p>{options.canCreate ? 'Create one, or join someone else’s with their code.' : 'When a teacher starts one for you, it shows up here.'}</p>
        </div>
      ) : (
        <>
          {live.length > 0 && (
            <section className="lc-section">
              <h3 className="lc-section__title"><span className="lc-live"><i aria-hidden="true" />Live now</span> <small>{live.length}</small></h3>
              <div className="lc-list">{live.map((c) => <ConferenceCard key={c._id} c={c} {...cardProps} />)}</div>
            </section>
          )}
          {upcoming.length > 0 && (
            <section className="lc-section">
              <h3 className="lc-section__title">Coming up <small>{upcoming.length}</small></h3>
              <div className="lc-list">{upcoming.map((c) => <ConferenceCard key={c._id} c={c} {...cardProps} />)}</div>
            </section>
          )}
        </>
      )}

      {creating && <CreateDialog options={options} onClose={() => setCreating(false)} onCreated={onCreated} />}
      {toast && createPortal(<div key={toast.id} className={`lc-toast is-${toast.kind}`} role="status">{toast.text}</div>, document.body)}
    </div>
  )
}
