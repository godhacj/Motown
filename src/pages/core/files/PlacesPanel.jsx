import React, { useEffect, useMemo, useState } from 'react'
import { FiX, FiClock, FiNavigation, FiList } from 'react-icons/fi'
import { CATEGORY_META } from './mapLocations'
import { openStatus, walkDistance, formatDistance, walkMinutes } from './mapUtils'

/**
 * Browse every place on the map: recently viewed, grouped by category (A–Z)
 * or sorted by walking distance once your location is on, with an
 * "Open now" filter. Uses the same card / bottom-sheet frame as the place
 * details (.map-detail) so it sits in the same spot on every screen.
 *
 * places:   what the map currently shows (category tag + search applied)
 * recent:   recently opened places, newest first
 * myPos:    [lat, lng] when your location is on and you're on campus
 */
export default function PlacesPanel({ places, recent, myPos, scopeLabel, onSelect, onClose, onLocate, locating }) {
  const [sort, setSort] = useState(myPos ? 'near' : 'az')
  const [openOnly, setOpenOnly] = useState(false)
  // Keep the open/closed labels current while the panel stays open.
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 60_000); return () => clearInterval(t) }, [])
  // Location arrives after asking for it: switch to nearest once.
  useEffect(() => { if (myPos) setSort((s) => (s === 'az-auto' ? 'near' : s)) }, [myPos])

  const rows = useMemo(() => places.map((p) => ({
    place: p,
    status: openStatus(p.hours),
    metres: myPos ? walkDistance(myPos, p.coords) : null,
  })), [places, myPos])

  const anyHours = rows.some((r) => r.status)
  const visible = openOnly ? rows.filter((r) => r.status?.open) : rows
  const near = sort === 'near' && myPos

  const groups = useMemo(() => {
    if (near) return [{ key: 'near', label: null, rows: [...visible].sort((a, b) => a.metres - b.metres) }]
    const by = {}
    visible.forEach((r) => { (by[r.place.category] ||= []).push(r) })
    return Object.keys(CATEGORY_META).filter((c) => by[c])
      .concat(Object.keys(by).filter((c) => !CATEGORY_META[c]))
      .map((c) => ({
        key: c,
        label: CATEGORY_META[c]?.label || 'Other',
        color: CATEGORY_META[c]?.color,
        rows: by[c].sort((a, b) => a.place.name.localeCompare(b.place.name)),
      }))
  }, [visible, near])

  const chooseNear = () => {
    if (myPos) { setSort('near'); return }
    setSort('az-auto')
    onLocate()
  }

  const row = (r) => (
    <li key={r.place.id}>
      <button type="button" className="map-places__row" onClick={() => onSelect(r.place)}>
        <span className="map-results__dot" style={{ background: CATEGORY_META[r.place.category]?.color || '#94a3b8' }} />
        <span className="map-places__text">
          <span className="map-places__name">{r.place.name}</span>
          <span className="map-places__sub">
            {near ? (CATEGORY_META[r.place.category]?.label || 'Place') : null}
            {r.status && <span className={`map-places__status${r.status.open ? ' is-open' : ''}`}>{r.status.open ? 'Open' : 'Closed'}</span>}
          </span>
        </span>
        {r.metres != null && (
          <span className="map-places__dist">{formatDistance(r.metres)}<small>{walkMinutes(r.metres)} min</small></span>
        )}
      </button>
    </li>
  )

  return (
    <div className="map-detail map-detail--open map-places" role="region" aria-label="Places">
      <div className="map-places__head">
        <div>
          <h2 className="map-places__title"><FiList aria-hidden="true" /> Places</h2>
          <p className="map-places__scope">{visible.length} {scopeLabel ? `· ${scopeLabel}` : 'on campus'}</p>
        </div>
        <button type="button" className="map-detail__close" onClick={onClose} aria-label="Close places"><FiX /></button>
      </div>

      <div className="map-places__tools">
        <div className="map-places__seg" role="radiogroup" aria-label="Sort places">
          <button type="button" role="radio" aria-checked={!near} className={!near ? 'is-on' : ''} onClick={() => setSort('az')}>A–Z</button>
          <button type="button" role="radio" aria-checked={!!near} className={near ? 'is-on' : ''} onClick={chooseNear} disabled={locating && !myPos}>
            <FiNavigation aria-hidden="true" /> {locating && !myPos && sort === 'az-auto' ? 'Locating…' : 'Nearest'}
          </button>
        </div>
        {anyHours && (
          <button type="button" className={`map-places__chip${openOnly ? ' is-on' : ''}`} aria-pressed={openOnly} onClick={() => setOpenOnly((v) => !v)}>
            <FiClock aria-hidden="true" /> Open now
          </button>
        )}
      </div>

      <div className="map-places__body">
        {recent.length > 0 && !openOnly && (
          <section>
            <h3 className="map-places__group">Recently viewed</h3>
            <div className="map-places__recent">
              {recent.map((p) => (
                <button key={p.id} type="button" onClick={() => onSelect(p)}>
                  <span className="map-results__dot" style={{ background: CATEGORY_META[p.category]?.color || '#94a3b8' }} />
                  {p.name}
                </button>
              ))}
            </div>
          </section>
        )}

        {visible.length === 0 ? (
          <p className="map-places__empty">{openOnly ? 'Nothing is open right now.' : 'No places match.'}</p>
        ) : groups.map((g) => (
          <section key={g.key}>
            {g.label && (
              <h3 className="map-places__group">
                <span className="map-results__dot" style={{ background: g.color || '#94a3b8' }} /> {g.label} <em>{g.rows.length}</em>
              </h3>
            )}
            <ul className="map-places__list">{g.rows.map(row)}</ul>
          </section>
        ))}
      </div>
    </div>
  )
}
