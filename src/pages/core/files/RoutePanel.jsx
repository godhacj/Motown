import { FiX, FiRepeat, FiNavigation } from 'react-icons/fi'
import { CATEGORY_META } from './mapLocations'
import { formatDistance, ME } from './mapUtils'

/**
 * Walking route between two places (or from where you are).
 *
 * from / to:  a place id, ME, or '' (not chosen yet)
 * result:     { metres, minutes, routed } | null
 * meNote:     why "where I am" can't be used right now (off campus, no
 *             permission…), or null
 */
export default function RoutePanel({ from, to, places, result, loading, meNote, locating, onChange, onSwap, onClose }) {
  const sorted = [...places].sort((a, b) => a.name.localeCompare(b.name))
  const groups = Object.entries(CATEGORY_META)
    .map(([cat, meta]) => ({ cat, label: meta.label, items: sorted.filter((p) => p.category === cat) }))
    .filter((g) => g.items.length)
  const other = sorted.filter((p) => !CATEGORY_META[p.category])

  const select = (which, value) => (
    <select
      value={value}
      onChange={(e) => onChange(which, e.target.value)}
      aria-label={which === 'from' ? 'Walk from' : 'Walk to'}
    >
      <option value="" disabled>{which === 'from' ? 'Choose a starting point…' : 'Choose where to go…'}</option>
      {which === 'from' && <option value={ME}>Where I am (live location)</option>}
      {groups.map((g) => (
        <optgroup key={g.cat} label={g.label}>
          {g.items.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </optgroup>
      ))}
      {other.length > 0 && <optgroup label="Other">{other.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>}
    </select>
  )

  const waiting = from === ME && locating
  const same = from && from === to

  return (
    <div className="map-detail map-detail--open map-route" role="region" aria-label="Walking route">
      <div className="map-detail__header">
        <div className="map-detail__name">Walking route</div>
        <button className="map-detail__close" onClick={onClose} aria-label="Close route"><FiX /></button>
      </div>

      <div className="map-route__fields">
        <div className="map-route__stops" aria-hidden="true">
          <span className="map-route__stop is-from" />
          <span className="map-route__line" />
          <span className="map-route__stop is-to" />
        </div>
        <div className="map-route__selects">
          {select('from', from)}
          {select('to', to)}
        </div>
        <button type="button" className="map-detail__action map-route__swap" onClick={onSwap} disabled={from === ME || !from || !to} aria-label="Swap start and destination" title="Swap">
          <FiRepeat />
        </button>
      </div>

      {meNote && <p className="map-route__note is-warn">{meNote}</p>}

      <div className="map-route__result" aria-live="polite">
        {same ? (
          <span className="map-route__hint">You're already there.</span>
        ) : waiting ? (
          <span className="map-route__hint"><FiNavigation className="map-spin" aria-hidden="true" /> Finding where you are…</span>
        ) : loading ? (
          <span className="map-route__hint">Working out the route…</span>
        ) : result ? (
          <>
            <div className="map-route__time"><strong>{result.minutes} min</strong> <span>{formatDistance(result.metres)}</span></div>
            <p className="map-route__note">{result.routed ? 'Along the paths on OpenStreetMap.' : 'Straight-line estimate — follow the campus paths.'}</p>
          </>
        ) : (
          <span className="map-route__hint">Choose where you're walking from and to.</span>
        )}
      </div>
    </div>
  )
}
