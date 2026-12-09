import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { FiX, FiShare2, FiExternalLink, FiClock, FiPhone, FiMail, FiInfo, FiChevronDown, FiChevronLeft, FiChevronRight, FiUser } from 'react-icons/fi'
import { CATEGORY_META } from './mapLocations'
import { nearestPlaces, formatWalk, openStatus, hoursRows, walkDistance } from './mapUtils'

const WalkIcon = () => (
  <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="13" cy="4" r="2" /><path d="M7 21l3-6 3 2v4" /><path d="M10 15l1-6 3 3h3" /><path d="M11 9l-3 1-1 4" />
  </svg>
)

// A contact line becomes a call or email link when it is one.
function ContactLine({ text }) {
  const email = text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/)?.[0]
  const phone = !email && text.match(/\+?\d[\d\s-]{6,}\d/)?.[0]
  const Icon = email ? FiMail : phone ? FiPhone : FiUser
  const href = email ? `mailto:${email}` : phone ? `tel:${phone.replace(/[\s-]/g, '')}` : null
  return (
    <div className="map-detail__row">
      <Icon aria-hidden="true" />
      {href ? <a href={href}>{text}</a> : <span>{text}</span>}
    </div>
  )
}

function PhotoViewer({ photos, start, name, onClose }) {
  const [i, setI] = useState(start)
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose() }
      if (e.key === 'ArrowRight') setI((n) => Math.min(photos.length - 1, n + 1))
      if (e.key === 'ArrowLeft') setI((n) => Math.max(0, n - 1))
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [photos.length, onClose])
  // Portalled: the panel's blur and animation would otherwise trap a fixed overlay inside it.
  return createPortal(
    <div className="map-photo-viewer" role="dialog" aria-modal="true" aria-label={`Photos of ${name}`} onClick={onClose}>
      <img src={photos[i]} alt={`${name} — photo ${i + 1} of ${photos.length}`} onClick={(e) => e.stopPropagation()} />
      <button type="button" className="map-photo-viewer__close" onClick={onClose} aria-label="Close photos"><FiX /></button>
      {photos.length > 1 && (
        <>
          <button type="button" className="map-photo-viewer__nav is-prev" disabled={i === 0} onClick={(e) => { e.stopPropagation(); setI(i - 1) }} aria-label="Previous photo"><FiChevronLeft /></button>
          <button type="button" className="map-photo-viewer__nav is-next" disabled={i === photos.length - 1} onClick={(e) => { e.stopPropagation(); setI(i + 1) }} aria-label="Next photo"><FiChevronRight /></button>
          <span className="map-photo-viewer__count">{i + 1} / {photos.length}</span>
        </>
      )}
    </div>,
    document.body,
  )
}

/**
 * The selected place: photos, open now, hours, contact, how far you are,
 * walk / share / Google Maps, and the places nearest to it.
 */
export default function LocationDetail({ place, places, myPos, onClose, onSelect, onWalk, onShare }) {
  const [hoursOpen, setHoursOpen] = useState(false)
  const [viewing, setViewing] = useState(null) // photo index
  const [, tick] = useState(0)

  // Keep "Open · closes 17:00" honest while the panel stays open.
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 60000); return () => clearInterval(t) }, [])
  useEffect(() => { setHoursOpen(false); setViewing(null) }, [place.id])

  const meta = CATEGORY_META[place.category]
  const status = openStatus(place.hours)
  const rows = hoursRows(place.hours)
  const nearby = useMemo(() => nearestPlaces(place, places), [place, places])
  const photos = place.images || []

  return (
    <div className="map-detail map-detail--open" role="region" aria-label={place.name}>
      <div className="map-detail__header">
        <div className="map-detail__title-row">
          <span className="map-detail__cat-dot" style={{ background: meta?.color }} />
          <div>
            <div className="map-detail__name">{place.name}</div>
            <div className="map-detail__cat">{meta?.label}</div>
          </div>
        </div>
        <button className="map-detail__close" onClick={onClose} aria-label="Close"><FiX /></button>
      </div>

      {photos.length > 0 && (
        <div className="map-detail__photos">
          {photos.map((src, i) => (
            <button type="button" key={src} onClick={() => setViewing(i)} aria-label={`Open photo ${i + 1} of ${place.name}`}>
              <img src={src} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}

      {(status || place.hoursNote) && (
        <div className="map-detail__hours">
          <button
            type="button"
            className="map-detail__hours-head"
            onClick={() => setHoursOpen((v) => !v)}
            aria-expanded={hoursOpen}
            disabled={!rows.length && !place.hoursNote}
          >
            <FiClock aria-hidden="true" />
            {status
              ? <span className={`map-open-badge${status.open ? ' is-open' : ''}`}>{status.label}</span>
              : <span>Opening hours</span>}
            {(rows.length > 0 || place.hoursNote) && <FiChevronDown className={`map-detail__chev${hoursOpen ? ' is-up' : ''}`} aria-hidden="true" />}
          </button>
          {hoursOpen && (
            <div className="map-detail__hours-list">
              {rows.map((r) => (
                <div key={r.days} className="map-detail__hours-row"><span>{r.days}</span><span>{r.times}</span></div>
              ))}
              {place.hoursNote && <p className="map-detail__hours-note">{place.hoursNote}</p>}
              <p className="map-detail__hours-note">School time (GMT)</p>
            </div>
          )}
        </div>
      )}

      {place.description && <p className="map-detail__desc">{place.description}</p>}

      {(place.contact || myPos) && (
        <div className="map-detail__rows">
          {place.contact && <ContactLine text={place.contact} />}
          {myPos && (
            <div className="map-detail__row">
              <FiInfo aria-hidden="true" />
              <span>{formatWalk(walkDistance(myPos, place.coords))} from you</span>
            </div>
          )}
        </div>
      )}

      <div className="map-detail__actions">
        <button type="button" className="map-detail__directions" onClick={() => onWalk(place)}>
          <WalkIcon /> Walk here
        </button>
        <button type="button" className="map-detail__action" onClick={() => onShare(place)} aria-label={`Share ${place.name}`} title="Share">
          <FiShare2 />
        </button>
        <a
          className="map-detail__action"
          href={`https://www.google.com/maps/dir/?api=1&destination=${place.coords[0]},${place.coords[1]}&travelmode=walking`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Open in Google Maps"
          title="Open in Google Maps"
        >
          <FiExternalLink />
        </a>
      </div>

      {nearby.length > 0 && (
        <div className="map-detail__nearby">
          <div className="map-detail__section">Nearby</div>
          {nearby.map(({ place: p, metres }) => (
            <button type="button" key={p.id} className="map-detail__near" onClick={() => onSelect(p)}>
              <span className="map-results__dot" style={{ background: CATEGORY_META[p.category]?.color }} />
              <span className="map-detail__near-name">{p.name}</span>
              <span className="map-detail__near-dist">{formatWalk(metres)}</span>
            </button>
          ))}
        </div>
      )}

      {viewing != null && <PhotoViewer photos={photos} start={viewing} name={place.name} onClose={() => setViewing(null)} />}
    </div>
  )
}
