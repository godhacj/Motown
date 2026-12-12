import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { useOutletContext, useLocation, useNavigate } from 'react-router-dom'
import {
  FiBell, FiPlus, FiX, FiMapPin, FiAlertCircle, FiInfo, FiCheckCircle,
  FiUsers, FiLink, FiCheck, FiChevronRight, FiRefreshCw, FiClock, FiEdit2, FiTrash2, FiSend,
} from 'react-icons/fi'
import { Icons } from '../../assets/icons'
import PostPortal from '../../components/PostPortal'
import '../../styles/advanced/Announcement.css'
import API from '../../config/api'
import { ANNOUNCEMENT_PLACEHOLDERS } from '../../data/announcementPlaceholders'
import { useSocket } from '../../contexts/SocketContext'
import { sanitizeHtml, htmlToText } from '../../components/syllabus/sanitize'

const PRIORITY_META = {
  urgent: { label: 'Urgent', Icon: FiAlertCircle },
  high:   { label: 'High',   Icon: FiAlertCircle },
  medium: { label: 'Medium', Icon: FiInfo        },
  low:    { label: 'Low',    Icon: FiCheckCircle },
}
const PRIORITIES = ['urgent', 'high', 'medium', 'low']

const AUDIENCE_LABELS = {
  all:      'Everyone',
  students: 'Students',
  teachers: 'Teachers',
  parents:  'Parents',
}
const AUDIENCES = ['all', 'students', 'teachers', 'parents']

// Built-in placeholders (shared with Admin → Media → Announcements)
const FALLBACK = ANNOUNCEMENT_PLACEHOLDERS

// Database announcement → the shape the cards render.
function normaliseAnnouncement(a) {
  const image = (a.attachments || []).find((x) => x?.type === 'image' && x.url)?.url || null
  return {
    ...a,
    _id: String(a._id),
    pinned: a.pinned ?? !!a.isPinned,
    author: a.author || a.authorName || null,
    image: a.image ?? (image?.startsWith('/media/') ? `${API}${image}` : image),
    createdAt: a.publishedAt || a.createdAt,
    audience: Array.isArray(a.audience) ? (a.audience.includes('all') || !a.audience.length ? 'all' : a.audience[0]) : (a.audience || 'all'),
  }
}

/* ── Who's looking ── */
function readProfile() {
  try { return JSON.parse(localStorage.getItem('signedInProfile') || 'null') } catch { return null }
}
// Same key SocketContext writes when the page is opened; read it first so the
// page can show what arrived since the previous visit.
const SEEN_KEY = (uid) => `announcementsSeenAt:${uid}`
const READ_KEY = (uid) => `announcementsRead:${uid}`
const WEEK_MS  = 7 * 24 * 3600 * 1000
function readSeenAt(uid) {
  if (!uid) return Infinity
  try { return Number(localStorage.getItem(SEEN_KEY(uid))) || Date.now() - WEEK_MS } catch { return Date.now() - WEEK_MS }
}
function readReadIds(uid) {
  if (!uid) return new Set()
  try { return new Set(JSON.parse(localStorage.getItem(READ_KEY(uid)) || '[]')) } catch { return new Set() }
}

/* ── Dates ── */
const DAY_MS = 24 * 3600 * 1000
const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime() }
function fullDate(iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}
function relativeTime(iso) {
  if (!iso) return ''
  const t = new Date(iso).getTime()
  const diff = Date.now() - t
  if (diff < 60e3) return 'Just now'
  if (diff < 3600e3) return `${Math.floor(diff / 60e3)}m ago`
  if (diff < DAY_MS && startOfDay(t) === startOfDay(Date.now())) return `${Math.floor(diff / 3600e3)}h ago`
  if (startOfDay(Date.now()) - startOfDay(t) === DAY_MS) return 'Yesterday'
  if (diff < 7 * DAY_MS) return new Date(t).toLocaleDateString('en-GB', { weekday: 'long' })
  const sameYear = new Date(t).getFullYear() === new Date().getFullYear()
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })
}
function groupLabel(iso) {
  const t = new Date(iso || 0).getTime()
  const days = Math.round((startOfDay(Date.now()) - startOfDay(t)) / DAY_MS)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return 'This week'
  return new Date(t).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
}
// Staff accounts (teacher, head of department, HOD assistant) post and pin.
const STAFF_ROLES = new Set(['teacher', 'hod', 'hod_assistant'])
// Who sees what on this page: staff see everything; teachers-only notices are
// hidden from students and visitors.
const visibleFor = (isStaff) => (a) => isStaff || a.audience !== 'teachers'

// Announcement body as safe HTML. Plain-text ones (the placeholders, JSON
// posts) keep their line breaks.
function contentHtml(content) {
  const raw = String(content || '')
  return /<[a-z][\s\S]*>/i.test(raw) ? sanitizeHtml(raw) : sanitizeHtml(raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>'))
}

const initials = (name) => (name || '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || 'A'

/* ─────────────────────────────────────────
   ANNOUNCEMENT CARD
───────────────────────────────────────── */
function AnnouncementCard({ item, unread, onOpen }) {
  const meta = PRIORITY_META[item.priority] || PRIORITY_META.medium
  const { Icon: PIcon } = meta
  // Separate list items so they don't run together in the one-paragraph excerpt.
  const excerpt = useMemo(() => htmlToText(String(item.content || '').replace(/<\/li>\s*<li/gi, '</li> · <li'), 260), [item.content])

  return (
    <article
      className={`ann-card ann-card--${item.priority || 'medium'}${item.pinned ? ' ann-card--pinned' : ''}${unread ? ' ann-card--unread' : ''}`}
    >
      <button type="button" className="ann-card__hit" onClick={() => onOpen(item)} aria-label={`Open announcement: ${item.title}`} />
      <div className="ann-card__body">
        <div className="ann-card__head">
          <span className="ann-avatar" aria-hidden="true">{initials(item.author)}</span>
          <div className="ann-card__byline">
            <span className="ann-card__author">{item.author || 'School office'}</span>
            <time className="ann-card__time" dateTime={item.createdAt} title={fullDate(item.createdAt)}>{relativeTime(item.createdAt)}</time>
          </div>
          <div className="ann-card__tags">
            {unread && <span className="ann-tag ann-tag--new">New</span>}
            {item.pinned && <span className="ann-tag ann-tag--pin"><FiMapPin size={10} /> Pinned</span>}
            <span className={`ann-tag ann-tag--${item.priority || 'medium'}`}><PIcon size={10} />{meta.label}</span>
          </div>
        </div>

        <h3 className="ann-card__title">{item.title}</h3>
        {excerpt && <p className="ann-card__excerpt">{excerpt}</p>}

        <div className="ann-card__foot">
          <span className="ann-card__audience"><FiUsers size={11} />{AUDIENCE_LABELS[item.audience] || item.audience}</span>
          <span className="ann-card__more">Read more <FiChevronRight size={13} /></span>
        </div>
      </div>
      {item.image && (
        <div className="ann-card__thumb">
          <img src={item.image} alt="" loading="lazy" />
        </div>
      )}
    </article>
  )
}

/* ─────────────────────────────────────────
   DETAIL (one announcement, full text)
───────────────────────────────────────── */
function AnnouncementDetail({ item, onClose }) {
  const meta = PRIORITY_META[item.priority] || PRIORITY_META.medium
  const { Icon: PIcon } = meta
  const html = useMemo(() => contentHtml(item.content), [item.content])
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    const h = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', h)
    return () => document.removeEventListener('keydown', h)
  }, [onClose])

  const copyLink = () => {
    const url = `${window.location.origin}/announcement#${item._id}`
    navigator.clipboard?.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800) }).catch(() => {})
  }

  return (
    <div className="ann-modal-backdrop" onClick={onClose}>
      <div className={`ann-detail ann-detail--${item.priority || 'medium'}`} role="dialog" aria-modal="true" aria-labelledby="ann-detail-title" onClick={e => e.stopPropagation()}>
        <div className="ann-detail__bar">
          <span className={`ann-tag ann-tag--${item.priority || 'medium'}`}><PIcon size={10} />{meta.label}</span>
          {item.pinned && <span className="ann-tag ann-tag--pin"><FiMapPin size={10} /> Pinned</span>}
          <span className="ann-detail__spacer" />
          <button type="button" className="ann-icon-btn" onClick={copyLink} title="Copy link">
            {copied ? <FiCheck size={16} /> : <FiLink size={16} />}
          </button>
          <button type="button" className="ann-icon-btn" onClick={onClose} aria-label="Close"><FiX size={18} /></button>
        </div>
        <div className="ann-detail__scroll">
          {item.image && <img className="ann-detail__img" src={item.image} alt="" />}
          <h2 id="ann-detail-title" className="ann-detail__title">{item.title}</h2>
          <div className="ann-detail__meta">
            <span className="ann-avatar ann-avatar--sm" aria-hidden="true">{initials(item.author)}</span>
            <span>{item.author || 'School office'}</span>
            <span aria-hidden="true">·</span>
            <time dateTime={item.createdAt}>{fullDate(item.createdAt)}</time>
            <span aria-hidden="true">·</span>
            <span className="ann-card__audience"><FiUsers size={11} />{AUDIENCE_LABELS[item.audience] || item.audience}</span>
          </div>
          <div className="ann-detail__content" dangerouslySetInnerHTML={{ __html: html }} />
          {copied && <p className="ak-sr-only" role="status">Link copied</p>}
        </div>
      </div>
    </div>
  )
}

/* ─────────────────────────────────────────
   MY SUBMISSIONS (staff: what's waiting for the Media team)
───────────────────────────────────────── */
function MySubmissions({ items, onEdit, onWithdraw, student }) {
  if (!items.length) return null
  const label = student ? 'Your requests' : 'Your submissions'
  return (
    <section className="ann-mine" aria-label={label}>
      <h2 className="ann-mine__title"><FiSend size={13} /> {label} <span className="ann-section__count">{items.length}</span></h2>
      <p className="ann-mine__hint">{student
        ? 'The Media team reads every request. Once they approve it, it is published here for everyone it’s meant for.'
        : 'Announcements are checked by the Media team before everyone sees them.'}</p>
      <ul className="ann-mine__list">
        {items.map(i => {
          const st = i.submission?.state
          return (
            <li key={i._id} className={`ann-mine__item ann-mine__item--${st}`}>
              <div className="ann-mine__main">
                <span className={`ann-state ann-state--${st}`}>
                  {st === 'rejected' ? <><FiAlertCircle size={11} /> Changes requested</> : <><FiClock size={11} /> Waiting for approval</>}
                </span>
                <strong className="ann-mine__name">{i.title}</strong>
                <span className="ann-mine__meta">Sent {relativeTime(i.submission?.submittedAt).toLowerCase()}</span>
                {st === 'rejected' && i.submission?.reviewNote && (
                  <p className="ann-mine__note"><b>{i.submission.reviewedBy || 'Media team'}:</b> {i.submission.reviewNote}</p>
                )}
              </div>
              <div className="ann-mine__actions">
                {st === 'rejected' && (
                  <button type="button" className="ann-hero__btn" onClick={() => onEdit(i)}><FiEdit2 size={13} /> Edit &amp; resend</button>
                )}
                <button type="button" className="ann-hero__btn ann-hero__btn--quiet" onClick={() => onWithdraw(i)} title="Withdraw"><FiTrash2 size={13} /><span className="ann-mine__label">Withdraw</span></button>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/* ─────────────────────────────────────────
   EXTRA FIELDS for PostPortal (announcement-specific)
───────────────────────────────────────── */
// Students ask for low or medium priority, for everyone or students only
// (the backend enforces the same; Media can raise the priority later).
const STUDENT_AUDIENCES = ['all', 'students']

function AnnExtraFields({ priority, audience, onChange, student }) {
  return (
    <>
      <div className="ann-field ann-field--inline">
        <label className="ann-field__label">Priority</label>
        <select className="ann-field__select" value={priority} onChange={e => onChange('priority', e.target.value)}>
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          {!student && <option value="high">High</option>}
          {!student && <option value="urgent">Urgent</option>}
        </select>
      </div>
      <div className="ann-field ann-field--inline">
        <label className="ann-field__label">Audience</label>
        <select className="ann-field__select" value={audience} onChange={e => onChange('audience', e.target.value)}>
          {(student ? STUDENT_AUDIENCES : AUDIENCES).map(a => <option key={a} value={a}>{AUDIENCE_LABELS[a]}</option>)}
        </select>
      </div>
    </>
  )
}

/* ─────────────────────────────────────────
   PAGE
───────────────────────────────────────── */
export default function Announcement() {
  const { setSideMenu, setNotchText, setSearchConfig } = useOutletContext()
  const location = useLocation()
  const navigate = useNavigate()

  const profile = useMemo(readProfile, [])
  const uid     = profile?.id || null
  const isStaff = STAFF_ROLES.has(profile?.role)
  const isStudent = !!profile && profile.role === 'student'
  const canSubmit = isStaff || isStudent   // both go through the Media team

  const [items,      setItems]      = useState([])
  const [loading,    setLoading]    = useState(true)
  const [demo,       setDemo]       = useState(false)
  const [priority,   setPriority]   = useState('all')
  const [audience,   setAudience]   = useState('all')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [query,      setQuery]      = useState('')
  const [composing,  setComposing]  = useState(false)   // true (new) or the submission being edited
  const [mine,       setMine]       = useState([])
  const [annFields,  setAnnFields]  = useState({ priority: 'medium', audience: 'all' })
  const [toast,      setToast]      = useState(null)
  // When this person last opened the page (before this visit marks it read).
  const [lastVisit]  = useState(() => readSeenAt(uid))
  const [readIds,    setReadIds]    = useState(() => readReadIds(uid))

  useEffect(() => {
    setNotchText('Announcements')
    setSearchConfig({
      visible: true,
      placeholder: 'Search announcements…',
      Icon: Icons.bell,
      handler: (q) => setQuery(q.trim().toLowerCase()),
    })
    setSideMenu([
      { title: 'Home',     to: '/',         icon: Icons.home     },
      { title: 'Gallery',  to: '/gallery',  icon: Icons.gallery  },
      { title: 'Library',  to: '/library',  icon: Icons.library  },
      { title: 'Page',     to: '/page',     icon: Icons.page     },
      { title: 'Map',      to: '/map',      icon: Icons.map      },
      { title: 'Shop',     to: '/pta-shop', icon: Icons.shopping },
      { title: 'About',    to: '/about',    icon: Icons.about    },
      { title: 'Settings', to: '/settings', icon: Icons.settings },
    ])
  }, [setSideMenu, setNotchText, setSearchConfig])

  const { socket, markAnnouncementsSeen } = useSocket() || {}
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    fetch(`${API}/api/announcements`)
      .then(r => r.ok ? r.json() : Promise.reject())
      // No real announcements yet → built-in placeholders (same rule as the admin page)
      .then(data => {
        if (cancelled) return
        const real = Array.isArray(data) && data.length
        setDemo(!real)
        setItems((real ? data.map(normaliseAnnouncement) : FALLBACK).filter(visibleFor(isStaff)))
      })
      .catch(() => { if (!cancelled) { setDemo(true); setItems(FALLBACK.filter(visibleFor(isStaff))) } })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [reloadKey, isStaff])

  // Staff and students: their own submissions still with the Media team.
  const loadMine = useCallback(() => {
    if (!canSubmit) return
    fetch(`${API}/api/announcements/mine`)
      .then(r => (r.ok ? r.json() : []))
      .then(list => setMine((Array.isArray(list) ? list : []).filter(i => ['pending', 'rejected'].includes(i.submission?.state))))
      .catch(() => {})
  }, [canSubmit])
  useEffect(() => { loadMine() }, [loadMine, reloadKey])

  // Opening the page clears the sidebar badge; new ones show up live while it's open.
  useEffect(() => { markAnnouncementsSeen?.() }, [markAnnouncementsSeen, reloadKey])
  useEffect(() => {
    if (!socket) return
    const onNew = () => setReloadKey(k => k + 1)
    // Media answered one of ours: refresh, and say what happened
    const onReview = (r) => {
      setReloadKey(k => k + 1)
      setToast({
        text: r?.decision === 'approved' ? `“${r.title}” was approved and published` : `Changes requested on “${r?.title || 'your announcement'}”`,
        kind: r?.decision === 'approved' ? 'ok' : 'error',
        id: Date.now(),
      })
    }
    socket.on('announcement', onNew)
    socket.on('announcement-review', onReview)
    return () => { socket.off('announcement', onNew); socket.off('announcement-review', onReview) }
  }, [socket])

  const showToast = useCallback((text, kind = 'ok') => {
    setToast({ text, kind, id: Date.now() })
  }, [])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 3200)
    return () => clearTimeout(t)
  }, [toast])

  /* ── Read state (per person, kept on this device) ── */
  const isUnread = useCallback((i) => (
    !!uid && new Date(i.createdAt).getTime() > lastVisit && !readIds.has(i._id)
  ), [uid, lastVisit, readIds])

  const saveRead = useCallback((next) => {
    setReadIds(next)
    if (uid) { try { localStorage.setItem(READ_KEY(uid), JSON.stringify([...next].slice(-300))) } catch { /* private mode */ } }
  }, [uid])

  /* ── Detail: /announcement#<id> ── */
  const openId = location.hash ? decodeURIComponent(location.hash.slice(1)) : ''
  const openItem = useMemo(() => items.find(i => i._id === openId) || null, [items, openId])

  const openDetail = useCallback((item) => {
    navigate({ hash: item._id }, { replace: false })
  }, [navigate])
  const closeDetail = useCallback(() => {
    navigate({ hash: '' }, { replace: true })
  }, [navigate])

  useEffect(() => {
    if (openItem && !readIds.has(openItem._id) && isUnread(openItem)) {
      saveRead(new Set([...readIds, openItem._id]))
    }
  }, [openItem, readIds, isUnread, saveRead])

  /* ── Submit via PostPortal: new, or a resend after changes were requested ── */
  const editing = composing && typeof composing === 'object' ? composing : null
  const handleCompose = useCallback(async (payload) => {
    let req
    if (editing) {
      req = fetch(`${API}/api/announcements/${editing._id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: payload.title, content: payload.body, priority: annFields.priority, audience: [annFields.audience] }),
      })
    } else {
      const body = new FormData()
      body.append('title',    payload.title)
      body.append('content',  payload.body)
      body.append('priority', annFields.priority)
      body.append('audience', annFields.audience)
      body.append('visibility', payload.visibility)
      if (payload.media?.length) {
        payload.media.forEach(f => body.append('media', f))
      }
      req = fetch(`${API}/api/announcements`, { method: 'POST', body })
    }

    try {
      const res = await req
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        showToast(err.error || err.message || 'Couldn’t send the announcement.', 'error')
        return
      }
      const saved = await res.json()
      setComposing(false)
      if (saved.isPublished) {
        // Media and management publish straight away.
        const created = normaliseAnnouncement(saved)
        setItems(prev => [created, ...(demo ? [] : prev.filter(i => i._id !== created._id))])
        setDemo(false)
        showToast('Announcement posted')
      } else {
        showToast(editing ? 'Sent back to the Media team for approval' : isStudent ? 'Request sent to the Media team' : 'Sent to the Media team for approval')
        loadMine()
      }
    } catch {
      showToast('You appear to be offline. Nothing was sent.', 'error')
    }
  }, [annFields, demo, editing, isStudent, showToast, loadMine])

  const startEdit = useCallback((item) => {
    const aud = Array.isArray(item.audience) ? (item.audience.includes('all') || !item.audience.length ? 'all' : item.audience[0]) : (item.audience || 'all')
    setAnnFields({ priority: item.priority || 'medium', audience: aud })
    setComposing(item)
  }, [])
  const startNew = useCallback(() => {
    setAnnFields({ priority: 'medium', audience: isStudent ? 'students' : 'all' })
    setComposing(true)
  }, [isStudent])

  const withdraw = useCallback(async (item) => {
    if (!window.confirm(`Withdraw “${item.title}”? The Media team won't see it any more.`)) return
    try {
      const res = await fetch(`${API}/api/announcements/${item._id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error)
      setMine(prev => prev.filter(i => i._id !== item._id))
      showToast('Withdrawn')
    } catch (e) {
      showToast(e.message || 'Couldn’t withdraw it. Try again.', 'error')
    }
  }, [showToast])

  const handleAnnFieldChange = (key, val) => setAnnFields(p => ({ ...p, [key]: val }))

  /* ── Filters ── */
  const counts = useMemo(() => {
    const c = { all: items.length }
    for (const p of PRIORITIES) c[p] = items.filter(i => (i.priority || 'medium') === p).length
    return c
  }, [items])
  const unreadCount = useMemo(() => items.filter(isUnread).length, [items, isUnread])

  const filtered = useMemo(() => items
    .filter(i => priority === 'all' || (i.priority || 'medium') === priority)
    .filter(i => audience === 'all' || i.audience === audience)
    .filter(i => !unreadOnly || isUnread(i))
    .filter(i => !query || `${i.title} ${htmlToText(i.content, 2000)} ${i.author || ''}`.toLowerCase().includes(query))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
  [items, priority, audience, unreadOnly, isUnread, query])

  const pinned = useMemo(() => filtered.filter(i => i.pinned), [filtered])
  const groups = useMemo(() => {
    const out = []
    for (const i of filtered.filter(x => !x.pinned)) {
      const label = groupLabel(i.createdAt)
      const last = out[out.length - 1]
      if (last?.label === label) last.items.push(i)
      else out.push({ label, items: [i] })
    }
    return out
  }, [filtered])

  const anyFilter = priority !== 'all' || audience !== 'all' || unreadOnly || !!query
  const clearFilters = () => { setPriority('all'); setAudience('all'); setUnreadOnly(false) }
  const markAllRead = () => saveRead(new Set([...readIds, ...items.filter(isUnread).map(i => i._id)]))

  const card = (item) => (
    <AnnouncementCard key={item._id} item={item} unread={isUnread(item)} onOpen={openDetail} />
  )

  const latest = items.reduce((m, i) => Math.max(m, new Date(i.createdAt).getTime() || 0), 0)

  return (
    <div className="ann-main">
      <div className="ann-scroll">
        <h1 className="ak-sr-only">Announcements</h1>

        {/* ── Summary ── */}
        <header className="ann-hero">
          <div className="ann-hero__icon"><FiBell size={20} /></div>
          <div className="ann-hero__text">
            <p className="ann-hero__title">
              {loading ? 'Loading…'
                : !uid ? `${items.length} announcement${items.length === 1 ? '' : 's'}`
                : unreadCount ? `${unreadCount} new since your last visit`
                : 'You’re all caught up'}
            </p>
            <p className="ann-hero__sub">
              {loading ? ' '
                : demo ? 'Sample notices — real announcements will appear here.'
                : latest ? `Latest ${relativeTime(new Date(latest).toISOString()).toLowerCase()}`
                : ''}
            </p>
          </div>
          {uid && unreadCount > 0 && (
            <button type="button" className="ann-hero__btn" onClick={markAllRead}><FiCheck size={14} /> Mark all read</button>
          )}
        </header>

        {/* ── Filters ── */}
        <div className="ann-toolbar">
          <div className="ann-filters" role="tablist" aria-label="Priority">
            {['all', ...PRIORITIES].map(p => (
              <button
                key={p}
                type="button"
                role="tab"
                aria-selected={priority === p}
                className={`ann-filter-btn ann-filter-btn--${p}${priority === p ? ' ann-filter-btn--active' : ''}`}
                onClick={() => setPriority(p)}
              >
                {p !== 'all' && <span className="ann-filter-btn__dot" />}
                {p === 'all' ? 'All' : PRIORITY_META[p].label}
                <span className="ann-filter-btn__count">{counts[p]}</span>
              </button>
            ))}
          </div>
          <div className="ann-toolbar__side">
            <label className="ann-select">
              <FiUsers size={13} />
              <span className="ak-sr-only">Audience</span>
              <select value={audience} onChange={e => setAudience(e.target.value)}>
                <option value="all">Any audience</option>
                {AUDIENCES.filter(a => a !== 'all' && (isStaff || a !== 'teachers')).map(a => <option key={a} value={a}>{AUDIENCE_LABELS[a]}</option>)}
              </select>
            </label>
            {uid && (
              <button type="button" className={`ann-toggle${unreadOnly ? ' ann-toggle--on' : ''}`} aria-pressed={unreadOnly} onClick={() => setUnreadOnly(v => !v)}>
                Unread{unreadCount > 0 && <span className="ann-toggle__count">{unreadCount}</span>}
              </button>
            )}
          </div>
        </div>

        {/* ── Content ── */}
        <div className="ann-body">
          {canSubmit && <MySubmissions items={mine} onEdit={startEdit} onWithdraw={withdraw} student={isStudent} />}
          {loading ? (
            <div className="ann-list" aria-busy="true">
              {[0, 1, 2].map(k => <div key={k} className="ann-skel"><span /><span /><span /></div>)}
            </div>
          ) : filtered.length === 0 ? (
            <div className="ann-empty">
              <FiBell size={36} />
              <p>{query ? `Nothing matches “${query}”` : unreadOnly ? 'No unread announcements' : 'No announcements here'}</p>
              {anyFilter && (
                <button type="button" className="ann-hero__btn" onClick={clearFilters}><FiRefreshCw size={13} /> Clear filters</button>
              )}
            </div>
          ) : (
            <>
              {pinned.length > 0 && (
                <section className="ann-section ann-section--pinned">
                  <h2 className="ann-section__title"><FiMapPin size={13} /> Pinned <span className="ann-section__count">{pinned.length}</span></h2>
                  <div className="ann-list">{pinned.map(card)}</div>
                </section>
              )}
              {groups.map(g => (
                <section key={g.label} className="ann-section">
                  <h2 className="ann-section__title">{g.label} <span className="ann-section__count">{g.items.length}</span></h2>
                  <div className="ann-list">{g.items.map(card)}</div>
                </section>
              ))}
            </>
          )}
        </div>
      </div>

      {/* ── Compose (staff), or ask for one (students) ── */}
      {canSubmit && (
        <button className="ann-fab" onClick={startNew} aria-label={isStudent ? 'Request an announcement' : 'New announcement'}>
          {isStudent ? <FiSend size={18} /> : <FiPlus size={20} />}
          <span className="ann-fab__label">{isStudent ? 'Request an announcement' : 'New announcement'}</span>
        </button>
      )}

      {composing && (
        <PostPortal
          key={editing?._id || 'new'}
          mode="announcement"
          title={editing ? (isStudent ? 'Edit your request' : 'Edit announcement') : (isStudent ? 'Request an announcement' : 'New Announcement')}
          submitLabel={editing ? 'Resend for approval' : isStudent ? 'Send request' : 'Submit for approval'}
          initial={editing ? { title: editing.title, body: contentHtml(editing.content) } : undefined}
          note={
            editing?.submission?.reviewNote ? (
              <p className="ann-compose-note ann-compose-note--warn"><b>Changes requested by {editing.submission.reviewedBy || 'the Media team'}:</b> {editing.submission.reviewNote}</p>
            ) : isStudent ? (
              <p className="ann-compose-note"><FiClock size={13} /> Club meetings, events, lost and found, things the school should know. The Media team reads every request and may ask you to change it before it’s published under your name.</p>
            ) : (
              <p className="ann-compose-note"><FiClock size={13} /> The Media team checks every announcement before it goes out.</p>
            )
          }
          onClose={() => setComposing(false)}
          onSubmit={handleCompose}
          extraFields={
            <AnnExtraFields
              priority={annFields.priority}
              audience={annFields.audience}
              onChange={handleAnnFieldChange}
              student={isStudent}
            />
          }
        />
      )}

      {openItem && (
        <AnnouncementDetail item={openItem} onClose={closeDetail} />
      )}

      {toast && (
        <div key={toast.id} className={`ann-toast ann-toast--${toast.kind}`} role="status">{toast.text}</div>
      )}
    </div>
  )
}
