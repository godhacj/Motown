import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { useOutletContext, useLocation, useNavigate } from 'react-router-dom'
import {
  FiBell, FiPlus, FiX, FiMapPin, FiAlertCircle, FiInfo, FiCheckCircle,
  FiUsers, FiLink, FiCheck, FiChevronRight, FiRefreshCw,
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

const initials = (name) => (name || '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || 'A'

/* ─────────────────────────────────────────
   ANNOUNCEMENT CARD
───────────────────────────────────────── */
function AnnouncementCard({ item, unread, canPin, onOpen, onTogglePin }) {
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
          {canPin && (
            <button
              type="button"
              className={`ann-pin-btn${item.pinned ? ' ann-pin-btn--on' : ''}`}
              onClick={() => onTogglePin(item._id)}
              title={item.pinned ? 'Unpin' : 'Pin to the top'}
              aria-pressed={!!item.pinned}
            >
              <FiMapPin size={12} />{item.pinned ? 'Unpin' : 'Pin'}
            </button>
          )}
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
function AnnouncementDetail({ item, canPin, onClose, onTogglePin }) {
  const meta = PRIORITY_META[item.priority] || PRIORITY_META.medium
  const { Icon: PIcon } = meta
  const html = useMemo(() => {
    const raw = String(item.content || '')
    // Plain-text announcements (the placeholders, JSON posts) keep their line breaks.
    return /<[a-z][\s\S]*>/i.test(raw) ? sanitizeHtml(raw) : sanitizeHtml(raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>'))
  }, [item.content])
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
          {canPin && (
            <button type="button" className={`ann-icon-btn${item.pinned ? ' ann-icon-btn--on' : ''}`} onClick={() => onTogglePin(item._id)} title={item.pinned ? 'Unpin' : 'Pin to the top'}>
              <FiMapPin size={16} />
            </button>
          )}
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
   EXTRA FIELDS for PostPortal (announcement-specific)
───────────────────────────────────────── */
function AnnExtraFields({ priority, audience, onChange }) {
  return (
    <>
      <div className="ann-field ann-field--inline">
        <label className="ann-field__label">Priority</label>
        <select className="ann-field__select" value={priority} onChange={e => onChange('priority', e.target.value)}>
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
          <option value="urgent">Urgent</option>
        </select>
      </div>
      <div className="ann-field ann-field--inline">
        <label className="ann-field__label">Audience</label>
        <select className="ann-field__select" value={audience} onChange={e => onChange('audience', e.target.value)}>
          {AUDIENCES.map(a => <option key={a} value={a}>{AUDIENCE_LABELS[a]}</option>)}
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

  const [items,      setItems]      = useState([])
  const [loading,    setLoading]    = useState(true)
  const [demo,       setDemo]       = useState(false)
  const [priority,   setPriority]   = useState('all')
  const [audience,   setAudience]   = useState('all')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [query,      setQuery]      = useState('')
  const [composing,  setComposing]  = useState(false)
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

  // Opening the page clears the sidebar badge; new ones show up live while it's open.
  useEffect(() => { markAnnouncementsSeen?.() }, [markAnnouncementsSeen, reloadKey])
  useEffect(() => {
    if (!socket) return
    const onNew = () => setReloadKey(k => k + 1)
    socket.on('announcement', onNew)
    return () => socket.off('announcement', onNew)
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

  /* ── Toggle pin (staff) ── */
  const handleTogglePin = useCallback(async (id) => {
    const flip = (list) => list.map(i => i._id === id ? { ...i, pinned: !i.pinned } : i)
    setItems(flip)
    if (demo) return
    try {
      const res = await fetch(`${API}/api/announcements/${id}/pin`, { method: 'PATCH' })
      if (!res.ok) throw new Error()
    } catch {
      setItems(flip) // put it back
      showToast('Couldn’t change the pin. Try again.', 'error')
    }
  }, [demo, showToast])

  /* ── Submit new announcement via PostPortal ── */
  const handleCompose = useCallback(async (payload) => {
    const body = new FormData()
    body.append('title',    payload.title)
    body.append('content',  payload.body)
    body.append('priority', annFields.priority)
    body.append('audience', annFields.audience)
    body.append('visibility', payload.visibility)
    if (payload.media?.length) {
      payload.media.forEach(f => body.append('media', f))
    }

    try {
      const res = await fetch(`${API}/api/announcements`, { method: 'POST', body })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        showToast(err.error || err.message || 'Couldn’t post the announcement.', 'error')
        return
      }
      const created = normaliseAnnouncement(await res.json())
      setItems(prev => [created, ...(demo ? [] : prev.filter(i => i._id !== created._id))])
      setDemo(false)
      setComposing(false)
      showToast('Announcement posted')
    } catch {
      showToast('You appear to be offline. Nothing was posted.', 'error')
    }
  }, [annFields, demo, showToast])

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
    <AnnouncementCard key={item._id} item={item} unread={isUnread(item)} canPin={isStaff}
      onOpen={openDetail} onTogglePin={handleTogglePin} />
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

      {/* ── Compose (staff) ── */}
      {isStaff && (
        <button className="ann-fab" onClick={() => setComposing(true)} aria-label="New announcement">
          <FiPlus size={20} />
          <span className="ann-fab__label">New announcement</span>
        </button>
      )}

      {composing && (
        <PostPortal
          mode="announcement"
          title="New Announcement"
          submitLabel="Post Announcement"
          onClose={() => setComposing(false)}
          onSubmit={handleCompose}
          extraFields={
            <AnnExtraFields
              priority={annFields.priority}
              audience={annFields.audience}
              onChange={handleAnnFieldChange}
            />
          }
        />
      )}

      {openItem && (
        <AnnouncementDetail item={openItem} canPin={isStaff} onClose={closeDetail} onTogglePin={handleTogglePin} />
      )}

      {toast && (
        <div key={toast.id} className={`ann-toast ann-toast--${toast.kind}`} role="status">{toast.text}</div>
      )}
    </div>
  )
}
