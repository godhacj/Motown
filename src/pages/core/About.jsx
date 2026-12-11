import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useOutletContext, Link } from 'react-router-dom'
import { Icons } from '../../assets/icons'
import { FiChevronDown, FiPhone, FiMail, FiClock, FiMapPin, FiGlobe, FiSearch, FiTarget, FiEye, FiMusic, FiHome, FiNavigation, FiX } from 'react-icons/fi'
import { FaFacebookF, FaInstagram, FaXTwitter, FaYoutube, FaLinkedinIn, FaTiktok } from 'react-icons/fa6'
import { MdOutlineSchool } from 'react-icons/md'
import SectionNav from '../../components/admin/SectionNav'
import { mediaUrl } from '../../components/admin/adminUtils'
import API from '../../config/api'
import FALLBACK from '../../data/aboutContent'
import ADMIN_BLOCK from '../../assets/Boardwalk and Fishing Pier images/sports-field.jpg'
import BADGE from '../../assets/badge.png'
import { SECTION_BY_KEY, sectionOrder, hasContent, VALUE_ICONS, webHref, paragraphs, verses, initials } from './about/aboutSections'
import '../../styles/core/About.css'

const SOCIALS = [
  ['facebook', 'Facebook', FaFacebookF], ['instagram', 'Instagram', FaInstagram], ['twitter', 'X (Twitter)', FaXTwitter],
  ['youtube', 'YouTube', FaYoutube], ['linkedin', 'LinkedIn', FaLinkedinIn], ['tiktok', 'TikTok', FaTiktok],
]
const TOP = 'top'

// Banner: the admin's upload, else (or if that file is gone) the admin block.
function HeroCover({ src }) {
  const [url, onError] = useMediaSrc(src)
  return <img className="ab-hero__cover" src={url || ADMIN_BLOCK} alt="" onError={url ? onError : undefined} />
}

// ── Pieces ────────────────────────────────────────────────────────────────
function SectionHead({ eyebrow, title, children }) {
  return (
    <div className="ab-head">
      {eyebrow && <p className="ab-eyebrow">{eyebrow}</p>}
      <h2 className="ab-title">{title}</h2>
      {children && <p className="ab-lead">{children}</p>}
    </div>
  )
}

/**
 * An uploaded image that may no longer exist. Files saved as /media/... before
 * uploads moved to Cloudinary only lived on the old server's disk, so they now
 * 404. Instead of a broken-image icon (and its alt text blown up to the
 * container's font size) the caller's fallback is shown.
 */
function useMediaSrc(src) {
  const url = src ? mediaUrl(src) : ''
  const [failed, setFailed] = useState(null)
  const ok = !!url && failed !== url
  return [ok ? url : '', () => setFailed(url)]
}

function MediaImg({ src, fallback = null, alt = '', ...rest }) {
  const [url, onError] = useMediaSrc(src)
  return url ? <img src={url} alt={alt} onError={onError} {...rest} /> : fallback
}

function Avatar({ photo, name, className = '' }) {
  const initialsEl = <span className={`ab-avatar ab-avatar--initials ${className}`} aria-hidden="true">{initials(name) || '?'}</span>
  return <MediaImg className={`ab-avatar ${className}`} src={photo} loading="lazy" fallback={initialsEl} />
}

function Welcome({ w }) {
  const paras = paragraphs(w.message || '')
  const long = (w.message || '').length > 700
  const [open, setOpen] = useState(false)
  const shown = long && !open ? paras.slice(0, 2) : paras
  return (
    <div className="ab-welcome">
      <div className="ab-welcome__photo">
        <MediaImg src={w.photo} alt={w.name || ''} loading="lazy" fallback={<span aria-hidden="true">{initials(w.name) || <MdOutlineSchool />}</span>} />
      </div>
      <div className="ab-welcome__body">
        <p className="ab-eyebrow">Welcome</p>
        <h2 className="ab-title">{w.title || 'A word from the head'}</h2>
        <div className={`ab-welcome__text${long && !open ? ' is-clipped' : ''}`}>
          {shown.map((p, i) => <p key={i}>{p}</p>)}
        </div>
        {long && <button type="button" className="ab-link-btn" onClick={() => setOpen((v) => !v)} aria-expanded={open}>{open ? 'Show less' : 'Read the full message'}</button>}
        {(w.name || w.role) && (
          <p className="ab-welcome__sign"><strong>{w.name}</strong>{w.role && <span>{w.role}</span>}</p>
        )}
      </div>
    </div>
  )
}

function Mission({ d }) {
  return (
    <>
      <SectionHead eyebrow="What we stand for" title="Mission & values" />
      {(d.mission || d.vision) && (
        <div className="ab-mv">
          {d.mission && <article className="ab-mv__card"><FiTarget aria-hidden="true" /><h3>Our mission</h3>{paragraphs(d.mission).map((p, i) => <p key={i}>{p}</p>)}</article>}
          {d.vision && <article className="ab-mv__card is-vision"><FiEye aria-hidden="true" /><h3>Our vision</h3>{paragraphs(d.vision).map((p, i) => <p key={i}>{p}</p>)}</article>}
        </div>
      )}
      {d.values?.length > 0 && (
        <ul className="ab-values">
          {d.values.map((v, i) => {
            const Icon = VALUE_ICONS[v.icon] || VALUE_ICONS.star
            return (
              <li key={i} className="ab-value">
                <span className="ab-value__icon"><Icon aria-hidden="true" /></span>
                <h3>{v.title}</h3>
                {v.text && <p>{v.text}</p>}
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}

function History({ items }) {
  return (
    <>
      <SectionHead eyebrow="Our story" title="Through the years" />
      <ol className="ab-timeline">
        {items.map((h, i) => (
          <li key={i} className="ab-milestone">
            <span className="ab-milestone__dot" aria-hidden="true" />
            <div className="ab-milestone__card">
              <span className="ab-milestone__year">{h.year}</span>
              <h3>{h.title}</h3>
              {h.text && <p>{h.text}</p>}
              <MediaImg src={h.image} loading="lazy" />
            </div>
          </li>
        ))}
      </ol>
    </>
  )
}

function Leadership({ people }) {
  return (
    <>
      <SectionHead eyebrow="The people behind the school" title="Leadership" />
      <ul className="ab-people">
        {people.map((p, i) => (
          <li key={i} className="ab-person">
            <Avatar photo={p.photo} name={p.name} />
            <strong>{p.name}</strong>
            {p.role && <span>{p.role}</span>}
          </li>
        ))}
      </ul>
    </>
  )
}

function Houses({ houses }) {
  return (
    <>
      <SectionHead eyebrow="Community" title={`Our ${houses.length} houses`} />
      <ul className="ab-houses">
        {houses.map((h, i) => (
          <li key={i} className="ab-house" style={{ '--house': h.color || '#64748b' }}>
            <span className="ab-house__crest" aria-hidden="true">{(h.name || '?')[0]}</span>
            <div>
              <strong>{h.name}</strong>
              {h.motto && <em>{h.motto}</em>}
              {h.houseMaster && <span>House master: {h.houseMaster}</span>}
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}

// preload="metadata" (not "none") so a missing file is noticed straight away
// and the player is swapped for a short note instead of a dead control.
function AnthemAudio({ src }) {
  const url = mediaUrl(src)
  const [failedUrl, setFailedUrl] = useState(null)
  if (failedUrl === url) return <p className="ab-anthem__note">The recording isn't available right now.</p>
  return (
    <audio className="ab-anthem__audio" controls preload="metadata" src={url} onError={() => setFailedUrl(url)}>
      Your browser can't play this recording.
    </audio>
  )
}

function Anthem({ d }) {
  const all = verses(d.anthem)
  const [open, setOpen] = useState(false)
  const shown = open || all.length <= 2 ? all : all.slice(0, 1)
  return (
    <div className="ab-anthem">
      <div className="ab-anthem__head">
        <span className="ab-anthem__icon"><FiMusic aria-hidden="true" /></span>
        <div>
          <p className="ab-eyebrow">Sing along</p>
          <h2 className="ab-title">{d.anthemTitle || 'School Anthem'}</h2>
        </div>
      </div>
      {d.anthemAudio && <AnthemAudio src={d.anthemAudio} />}
      <div className="ab-anthem__verses">
        {shown.map((v, i) => <p key={i} className="ab-verse">{v.map((l, j) => <span key={j}>{l}</span>)}</p>)}
      </div>
      {shown.length < all.length && <button type="button" className="ab-link-btn" onClick={() => setOpen(true)}>Show all {all.length} verses</button>}
      {d.anthemCredits && <p className="ab-anthem__credits">{d.anthemCredits}</p>}
    </div>
  )
}

function Contact({ d }) {
  const site = webHref(d.website)
  const socials = SOCIALS.map(([k, label, Icon]) => ({ label, Icon, href: webHref(d.socialMedia?.[k]) })).filter((s) => s.href)
  const tel = (p) => `tel:${p.replace(/[^\d+]/g, '')}`
  return (
    <>
      <SectionHead eyebrow="Get in touch" title="Contact & visit" />
      <div className="ab-contact">
        <div className="ab-visit">
          <h3>Visit us</h3>
          <ul className="ab-lines">
            {d.poBox && <li><FiMapPin aria-hidden="true" /><span>{d.poBox}</span></li>}
            {d.visitingHours && <li><FiClock aria-hidden="true" /><span>{d.visitingHours}</span></li>}
            {d.phone && <li><FiPhone aria-hidden="true" /><a href={tel(d.phone)}>{d.phone}</a></li>}
            {d.email && <li><FiMail aria-hidden="true" /><a href={`mailto:${d.email}`}>{d.email}</a></li>}
            {site && <li><FiGlobe aria-hidden="true" /><a href={site} target="_blank" rel="noopener noreferrer">{d.website.replace(/^https?:\/\//, '')}</a></li>}
          </ul>
          <Link className="ab-btn" to={d.mapPlace ? `/map?place=${encodeURIComponent(d.mapPlace)}` : '/map'}>
            <FiNavigation aria-hidden="true" /> See it on the campus map
          </Link>
          {socials.length > 0 && (
            <div className="ab-socials">
              {socials.map((s) => (
                <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer" aria-label={s.label} title={s.label}><s.Icon /></a>
              ))}
            </div>
          )}
        </div>
        {d.serviceContacts?.length > 0 && (
          <ul className="ab-offices">
            {d.serviceContacts.map((s, i) => (
              <li key={i} className="ab-office">
                <strong>{s.service}</strong>
                {s.phone && <a href={tel(s.phone)}><FiPhone aria-hidden="true" />{s.phone}</a>}
                {s.email && <a href={`mailto:${s.email}`}><FiMail aria-hidden="true" />{s.email}</a>}
                {s.hours && <span><FiClock aria-hidden="true" />{s.hours}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  )
}

function Faqs({ faqs }) {
  const [q, setQ] = useState('')
  const [topic, setTopic] = useState('')
  const [open, setOpen] = useState(null)
  const topics = useMemo(() => [...new Set(faqs.map((f) => f.category).filter(Boolean))], [faqs])
  const needle = q.trim().toLowerCase()
  const shown = faqs.map((f, i) => ({ ...f, i })).filter((f) =>
    (!topic || f.category === topic) && (!needle || `${f.question} ${f.answer}`.toLowerCase().includes(needle)))
  return (
    <>
      <SectionHead eyebrow="Help" title="Frequently asked questions" />
      <div className="ab-faq-tools">
        <label className="ab-search">
          <FiSearch aria-hidden="true" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search questions…" aria-label="Search questions" />
          {q && <button type="button" onClick={() => setQ('')} aria-label="Clear search"><FiX /></button>}
        </label>
        {topics.length > 1 && (
          <div className="ab-chips" role="group" aria-label="Topics">
            {['', ...topics].map((t) => (
              <button key={t || 'all'} type="button" className={`ab-chip${topic === t ? ' is-on' : ''}`} aria-pressed={topic === t} onClick={() => setTopic(t)}>{t || 'All'}</button>
            ))}
          </div>
        )}
      </div>
      {shown.length === 0 ? (
        <p className="ab-empty">No questions match{q ? ` “${q}”` : ''}. Try another word, or contact the school below.</p>
      ) : (
        <div className="ab-faqs">
          {shown.map((f) => {
            const isOpen = open === f.i || (!!needle && shown.length <= 3)
            return (
              <div key={f.i} className={`ab-faq${isOpen ? ' is-open' : ''}`}>
                <button type="button" className="ab-faq__q" onClick={() => setOpen(open === f.i ? null : f.i)} aria-expanded={isOpen}>
                  <span>{f.question}</span>
                  <FiChevronDown aria-hidden="true" />
                </button>
                <div className="ab-faq__a" hidden={!isOpen}>{paragraphs(f.answer).map((p, j) => <p key={j}>{p}</p>)}</div>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────
export default function About() {
  const { setSideMenu, setNotchText } = useOutletContext()
  const [data, setData] = useState(FALLBACK)
  const [active, setActive] = useState(TOP)
  const pageRef = useRef(null)

  useEffect(() => {
    setNotchText('About')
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
  }, [setSideMenu, setNotchText])

  // Content from Admin → Media → About; the built-in text until it's saved.
  useEffect(() => {
    let cancelled = false
    fetch(`${API}/api/school-profile`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => { if (!cancelled && json?.schoolName) setData(json) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  const d = data
  const sections = useMemo(() => sectionOrder(d.sections).filter((s) => s.visible && hasContent(s.key, d)), [d])
  const figures = sections.some((s) => s.key === 'figures')
  const body = sections.filter((s) => s.key !== 'figures')

  // ── Jump-to switcher with scroll spy ──
  const navTabs = useMemo(() => [
    { id: TOP, label: 'Overview', icon: FiHome },
    ...body.map((s) => ({ id: s.key, label: SECTION_BY_KEY[s.key].nav, icon: undefined })),
  ], [body])

  useEffect(() => {
    const root = pageRef.current
    if (!root) return
    const els = [...root.querySelectorAll('[data-section]')]
    const io = new IntersectionObserver((entries) => {
      const seen = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
      if (seen[0]) setActive(seen[0].target.dataset.section)
    }, { root, rootMargin: '-35% 0px -55% 0px' })
    els.forEach((el) => io.observe(el))
    // The last section can be too short to reach the spy band: at the very bottom, it's the one.
    const atEnd = () => { if (root.scrollTop + root.clientHeight >= root.scrollHeight - 4 && els.length) setActive(els[els.length - 1].dataset.section) }
    root.addEventListener('scroll', atEnd, { passive: true })
    return () => { io.disconnect(); root.removeEventListener('scroll', atEnd) }
  }, [body])

  const jump = useCallback((id) => {
    setActive(id)
    const el = pageRef.current?.querySelector(`[data-section="${id}"]`)
    if (id === TOP) pageRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
    else el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  const render = (key) => {
    switch (key) {
      case 'welcome':    return <Welcome w={d.welcome} />
      case 'mission':    return <Mission d={d} />
      case 'history':    return <History items={d.history} />
      case 'leadership': return <Leadership people={d.leadership} />
      case 'houses':     return <Houses houses={d.houses} />
      case 'anthem':     return <Anthem d={d} />
      case 'contact':    return <Contact d={d} />
      case 'faqs':       return <Faqs faqs={d.faqs} />
      default:           return null
    }
  }

  const eyebrow = [d.type, d.founded && `Since ${d.founded}`].filter(Boolean).join(' · ')

  return (
    <div className="about-main">
      <div className="about-page" ref={pageRef}>

        {/* ── Hero ── */}
        {/* Banner photo: the admin's upload, else the administration block. */}
        <header className="ab-hero has-cover" data-section={TOP}>
          <HeroCover src={d.coverImage} />
          <div className="ab-hero__inner">
            <span className="ab-hero__crest">
              {/* The school's badge until a crest is uploaded (or if the upload is gone). */}
              <MediaImg src={d.logo} fallback={<img src={BADGE} alt="" className="is-badge" />} />
            </span>
            {eyebrow && <p className="ab-hero__eyebrow">{eyebrow}</p>}
            <h1 className="ab-hero__name">{d.schoolName}</h1>
            {d.motto && (
              <p className="ab-hero__motto">
                <span lang="la">“{d.motto}”</span>
                {d.mottoMeaning && <small>{d.mottoMeaning}</small>}
              </p>
            )}
            {d.tagline && <p className="ab-hero__tagline">{d.tagline}</p>}
          </div>
        </header>

        <div className="ab-wrap">
          {(figures || d.intro) && (
            <section className="ab-intro">
              {figures && (
                <ul className="ab-figures">
                  {d.stats.map((s, i) => <li key={i}><strong>{s.value}</strong><span>{s.label}</span></li>)}
                </ul>
              )}
              {d.intro && <p className="ab-intro__text">{d.intro}</p>}
            </section>
          )}

          {body.map((s) => (
            <section key={s.key} className={`ab-section ab-section--${s.key}`} data-section={s.key} aria-label={SECTION_BY_KEY[s.key].nav}>
              {render(s.key)}
            </section>
          ))}

          <p className="ab-foot">{d.schoolName}{d.location ? ` · ${d.location}` : ''}</p>
        </div>
      </div>

      {body.length > 1 && (
        <SectionNav
          className="about-jump"
          tabs={navTabs}
          value={active}
          onChange={jump}
          title="Jump to"
          ariaLabel="About page sections"
        />
      )}
    </div>
  )
}
