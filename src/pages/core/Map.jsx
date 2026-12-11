import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react'
import { MapContainer, TileLayer, Marker, Tooltip, Circle, CircleMarker, Polyline, ScaleControl, useMap, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import { useOutletContext, useSearchParams } from 'react-router-dom'
import { FiNavigation, FiHome, FiPlus, FiMinus, FiLayers, FiGrid, FiList, FiMap, FiGlobe, FiCheck } from 'react-icons/fi'
import { Icons } from '../../assets/icons'
import { LOCATIONS as FALLBACK_LOCATIONS, SCHOOL_CENTER, SCHOOL_BOUNDS, CATEGORY_META } from './files/mapLocations'
import API from '../../config/api'
import { mediaUrl } from '../../components/admin/adminUtils'
import SectionNav from '../../components/admin/SectionNav'
import MapToolDock from './files/MapToolDock'
import LocationDetail from './files/LocationDetail'
import RoutePanel from './files/RoutePanel'
import PlacesPanel from './files/PlacesPanel'
import { ME, useLiveLocation, insideBounds, distanceM, formatDistance, walkingRoute, openStatus } from './files/mapUtils'
import { useSettings } from '../../contexts/SettingsContext.jsx'

// DB rows → the shape the map components use. locationId is the stable public key.
const normaliseLocation = (l) => ({
  id: l.locationId || l._id,
  name: l.name,
  coords: l.coords,
  category: l.category,
  description: l.description,
  images: (l.images || []).map(mediaUrl).filter(Boolean),
  hours: l.hours || [],
  hoursNote: l.hoursNote || '',
  contact: l.contact || '',
})
import 'leaflet/dist/leaflet.css'
import '../../styles/core/Map.css'

// ── Fix Leaflet default icon path broken by bundlers ──────────────────────
delete L.Icon.Default.prototype._getIconUrl
L.Icon.Default.mergeOptions({
  iconRetinaUrl: new URL('leaflet/dist/images/marker-icon-2x.png', import.meta.url).href,
  iconUrl:       new URL('leaflet/dist/images/marker-icon.png',    import.meta.url).href,
  shadowUrl:     new URL('leaflet/dist/images/marker-shadow.png',  import.meta.url).href,
})

// ── Build a circular SVG marker per category colour ───────────────────────
function makeIcon(color, isActive = false) {
  const size = isActive ? 36 : 28
  const ring = isActive ? 3 : 2
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <circle cx="${size/2}" cy="${size/2}" r="${size/2 - ring}" fill="${color}" stroke="white" stroke-width="${ring}"/>
    </svg>`
  return L.divIcon({
    html: svg,
    className: '',
    iconSize:   [size, size],
    iconAnchor: [size/2, size/2],
    popupAnchor:[0, -(size/2 + 4)],
  })
}

// ── Imperative map controls (must live inside MapContainer) ───────────────
// flyTo: { coords, zoom } fly there · { coords, pan: true } glide (following
// you) · { bounds, padding } fit a route on screen
function MapController({ flyTo, onReady }) {
  const map = useMap()
  useEffect(() => { onReady(map) }, [map, onReady])
  useEffect(() => {
    if (!flyTo) return
    if (flyTo.bounds) map.flyToBounds(flyTo.bounds, { ...flyTo.padding, maxZoom: 19, duration: 1 })
    else if (flyTo.pan) map.panTo(flyTo.coords, { animate: true, duration: 0.6 })
    else map.flyTo(flyTo.coords, flyTo.zoom ?? 19, { duration: 1.2 })
  }, [flyTo, map])
  return null
}

// Zoom level (for name labels) and "you moved the map" (stops following).
function MapEvents({ onZoom, onUserMove }) {
  const map = useMapEvents({
    zoomend: () => onZoom(map.getZoom()),
    dragstart: onUserMove,
  })
  return null
}

// ── Tile layers ───────────────────────────────────────────────────────────
// Street is the default (clearest for finding your way); the choice is
// remembered on this device. In dark themes the street tiles are darkened
// with a CSS filter (Map.css, .map-canvas--street).
const TILE_LAYERS = {
  street: {
    label: 'Street',
    hint: 'Paths, roads and buildings',
    icon: FiMap,
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    subdomains: ['a','b','c'],
    attribution: '© OpenStreetMap contributors',
    maxZoom: 19,
  },
  satellite: {
    label: 'Satellite',
    hint: 'Aerial photos',
    icon: FiGlobe,
    url: 'https://{s}.google.com/vt/lyrs=s,h&x={x}&y={y}&z={z}',
    subdomains: ['mt0','mt1','mt2','mt3'],
    attribution: '© Google Maps',
    maxZoom: 21,
  },
}
const LAYER_KEY = 'mapLayer'
const readLayer = () => { try { const v = localStorage.getItem(LAYER_KEY); return TILE_LAYERS[v] ? v : 'street' } catch { return 'street' } }

// Recently opened places, newest first (this device only).
const RECENT_KEY = 'mapRecentPlaces'
const RECENT_MAX = 6
const readRecent = () => { try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [] } catch { return [] } }

// Place names stay on the map from this zoom in.
const LABEL_ZOOM = 18

// ── Markers, with a name tooltip (a permanent label when zoomed in) ───────
function MarkerLayer({ locations, onSelect, icons, labelled }) {
  return locations.map(loc => (
    <Marker
      key={loc.id}
      position={loc.coords}
      icon={icons[loc.id] || icons._default}
      eventHandlers={{ click: () => onSelect(loc) }}
      keyboard
      title={loc.name}
    >
      <Tooltip
        key={labelled ? 'label' : 'hover'}
        direction={labelled ? 'bottom' : 'top'}
        offset={labelled ? [0, 12] : [0, -14]}
        opacity={labelled ? 1 : 0.92}
        permanent={labelled}
        className={`map-tooltip${labelled ? ' map-tooltip--label' : ''}`}
      >
        {loc.name}
      </Tooltip>
    </Marker>
  ))
}

// ── "You are here": blue dot with a pulse, inside its accuracy ring ───────
const meIcon = L.divIcon({
  html: '<span class="map-me"><span class="map-me__pulse"></span></span>',
  className: '',
  iconSize: [20, 20],
  iconAnchor: [10, 10],
})

function LiveDot({ pos, accuracy }) {
  return (
    <>
      {accuracy > 8 && (
        <Circle center={pos} radius={accuracy} interactive={false}
          pathOptions={{ color: '#2563eb', weight: 1, opacity: 0.35, fillColor: '#2563eb', fillOpacity: 0.1 }} />
      )}
      <Marker position={pos} icon={meIcon} interactive={false} keyboard={false} zIndexOffset={1000} />
    </>
  )
}

// ── Walking route: white casing under a blue line, dashed when estimated ──
function RouteLine({ coords, routed, showStart }) {
  return (
    <>
      <Polyline positions={coords} interactive={false}
        pathOptions={{ color: '#ffffff', weight: 9, opacity: 0.9, lineCap: 'round', lineJoin: 'round' }} />
      <Polyline positions={coords} interactive={false}
        pathOptions={{ color: '#2563eb', weight: 5, opacity: 1, lineCap: 'round', lineJoin: 'round', dashArray: routed ? null : '1 10' }} />
      {showStart && (
        <CircleMarker center={coords[0]} radius={7} interactive={false}
          pathOptions={{ color: '#ffffff', weight: 3, fillColor: '#16a34a', fillOpacity: 1 }} />
      )}
    </>
  )
}

// Room left for the panels when a route is fitted on screen.
const fitPadding = () => (window.innerWidth <= 600
  ? { paddingTopLeft: [30, 90], paddingBottomRight: [30, Math.round(window.innerHeight * 0.42)] }
  : { paddingTopLeft: [Math.min(400, window.innerWidth * 0.4), 110], paddingBottomRight: [90, 90] })

// ── Location tags: one switcher tab per category ──────────────────────────
// SectionNav takes an icon component per tab; each category gets a dot in
// its map colour.
const dotIcon = (color) => function CategoryDot({ size = 15 }) {
  const d = Math.round(size * 0.66)
  return <span className="map-tag-dot" style={{ width: d, height: d, background: color }} aria-hidden="true" />
}
const ALL_TAG = 'all'
const CATEGORY_ICONS = Object.fromEntries(Object.entries(CATEGORY_META).map(([cat, meta]) => [cat, dotIcon(meta.color)]))

// ── Main component ────────────────────────────────────────────────────────
export default function Map() {
  const { setSideMenu, setSearchConfig, setNotchText, setNotchIcon } = useOutletContext()
  const [searchParams, setSearchParams] = useSearchParams()

  const [selectedId,  setSelectedId]  = useState(null)
  const [query,       setQuery]       = useState('')
  const [activeLayer, setActiveLayer] = useState(readLayer)
  const [placesOpen,  setPlacesOpen]  = useState(false)  // browse-all list
  const [recentIds,   setRecentIds]   = useState(readRecent)
  const [layerOpen,   setLayerOpen]   = useState(false)
  const [filterCat,   setFilterCat]   = useState(null)   // null = all
  const [flyTo,       setFlyTo]       = useState(null)
  const [locations,   setLocations]   = useState(FALLBACK_LOCATIONS)
  const [apiDone,     setApiDone]     = useState(false)
  const [zoom,        setZoom]        = useState(17)
  const [follow,      setFollow]      = useState(false)  // keep the map on you as you walk
  const [toast,       setToast]       = useState(null)
  const [route,       setRoute]       = useState(null)   // { from, to }: place id, ME or ''
  const [routeResult, setRouteResult] = useState(null)   // { coords, metres, minutes, routed, pair }
  const [meAnchor,    setMeAnchor]    = useState(null)   // where "where I am" routes start

  // Live locations managed from Admin → Media → Map; static file if the API is down/empty.
  useEffect(() => {
    let cancelled = false
    fetch(`${API}/api/map-locations`)
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(data => {
        if (cancelled || !Array.isArray(data) || !data.length) return
        setLocations(data.filter(l => Array.isArray(l.coords) && l.coords.length === 2).map(normaliseLocation))
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setApiDone(true) })
    return () => { cancelled = true }
  }, [])
  const { settings } = useSettings()
  const live          = useLiveLocation()
  const mapRef        = useRef(null)
  const clearInputRef = useRef(null)
  const toastTimer    = useRef(null)

  const onMapReady = useCallback((map) => { mapRef.current = map }, [])

  const chooseLayer = (key) => {
    setActiveLayer(key)
    setLayerOpen(false)
    try { localStorage.setItem(LAYER_KEY, key) } catch { /* private mode */ }
  }

  const byId = useMemo(() => Object.fromEntries(locations.map(l => [l.id, l])), [locations])
  const selected = selectedId ? byId[selectedId] || null : null

  const say = useCallback((text) => {
    clearTimeout(toastTimer.current)
    setToast({ text, id: Date.now() })
    toastTimer.current = setTimeout(() => setToast(null), 3800)
  }, [])
  useEffect(() => () => clearTimeout(toastTimer.current), [])

  // ── Topbar wiring ──────────────────────────────────────────────────────
  useEffect(() => {
    setNotchText('Map')
    setNotchIcon(<Icons.map />)
    setSearchConfig({
      visible: true,
      placeholder: 'Search locations…',
      handler: (q) => setQuery(q),
      clearInputRef,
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

  // ── Filtered locations ─────────────────────────────────────────────────
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return locations.filter(loc => {
      const matchCat = !filterCat || loc.category === filterCat
      const matchQ   = !q || loc.name.toLowerCase().includes(q)
        || loc.description?.toLowerCase().includes(q)
        || CATEGORY_META[loc.category]?.label.toLowerCase().includes(q)
      return matchCat && matchQ
    })
  }, [query, filterCat, locations])

  // The open place and a route's ends stay on the map whatever the filter.
  const pinned = useMemo(() => new Set([selectedId, route?.from, route?.to].filter(Boolean)), [selectedId, route])
  const shown = useMemo(() => {
    const ids = new Set(filtered.map(l => l.id))
    return [...filtered, ...locations.filter(l => !ids.has(l.id) && pinned.has(l.id))]
  }, [filtered, locations, pinned])

  // ── Per-marker icons (rebuild when the highlighted places change) ─────
  const icons = useMemo(() => {
    const map = { _default: makeIcon('#94a3b8') }
    locations.forEach(loc => {
      const color = CATEGORY_META[loc.category]?.color ?? '#94a3b8'
      map[loc.id] = makeIcon(color, pinned.has(loc.id))
    })
    return map
  }, [pinned, locations])

  // ── Selection ↔ ?place= in the address bar (shareable links) ──────────
  const setPlaceParam = useCallback((id) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      if (id) next.set('place', id); else next.delete('place')
      return next
    }, { replace: true })
  }, [setSearchParams])

  const selectLocation = useCallback((loc) => {
    setSelectedId(loc.id)
    setPlacesOpen(false)
    setRecentIds(prev => {
      const next = [loc.id, ...prev.filter(id => id !== loc.id)].slice(0, RECENT_MAX)
      try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)) } catch { /* private mode */ }
      return next
    })
    setFlyTo({ coords: loc.coords, zoom: 19 })
    setFollow(false)
    setRoute(null)
    setPlaceParam(loc.id)
  }, [setPlaceParam])

  const clearSelection = useCallback(() => {
    setSelectedId(null)
    setPlaceParam(null)
  }, [setPlaceParam])

  // Opened from a shared link: select that place once it is known.
  const wantedPlace = useRef(searchParams.get('place'))
  useEffect(() => {
    const want = wantedPlace.current
    if (!want) return
    const loc = locations.find(l => l.id === want)
    if (loc) { wantedPlace.current = null; selectLocation(loc) }
    else if (apiDone) { wantedPlace.current = null; setPlaceParam(null); say('That place is no longer on the map') }
  }, [locations, apiDone, selectLocation, setPlaceParam, say])

  // ── Live location ─────────────────────────────────────────────────────
  const liveOnCampus = !!live.pos && insideBounds(live.pos, SCHOOL_BOUNDS, 300)
  const firstFix = useRef(true)

  useEffect(() => {
    if (live.status === 'off') firstFix.current = true
    if (live.status === 'denied') { setFollow(false); say('Location is blocked — allow it for this site in your browser to see where you are') }
    if (live.status === 'unavailable') { setFollow(false); say("Couldn't find your location") }
  }, [live.status, say])

  useEffect(() => {
    if (!live.pos) return
    if (firstFix.current) {
      firstFix.current = false
      if (!insideBounds(live.pos, SCHOOL_BOUNDS, 300)) {
        setFollow(false)
        say(`You're about ${formatDistance(distanceM(live.pos, SCHOOL_CENTER))} from campus`)
        return
      }
      if (follow) setFlyTo({ coords: live.pos, zoom: Math.max(mapRef.current?.getZoom() ?? 18, 18) })
      return
    }
    if (follow && insideBounds(live.pos, SCHOOL_BOUNDS, 300)) setFlyTo({ coords: live.pos, pan: true })
  }, [live.pos, follow, say])

  const tracking = live.status === 'on' || live.status === 'locating'
  const onLocate = () => {
    if (!tracking) { live.start(); setFollow(true); return }
    if (!follow) {
      if (live.pos && !liveOnCampus) { say(`You're about ${formatDistance(distanceM(live.pos, SCHOOL_CENTER))} from campus`); return }
      setFollow(true)
      return
    }
    live.stop()
    setFollow(false)
    if (route?.from === ME) setRoute(r => ({ ...r, from: '' }))
    say('Stopped showing your location')
  }
  const locateLabel = !tracking ? 'Show my location' : follow ? 'Stop showing my location' : 'Centre on my location'

  // ── Walking route ─────────────────────────────────────────────────────
  // "Where I am" re-routes only once you've moved 30 m, not on every GPS tick.
  useEffect(() => {
    if (route?.from !== ME || !liveOnCampus) return
    setMeAnchor(a => (!a || distanceM(a, live.pos) > 30 ? live.pos : a))
  }, [route?.from, live.pos, liveOnCampus])

  const fromCoords = route?.from === ME ? (liveOnCampus ? meAnchor : null) : byId[route?.from]?.coords
  const toCoords   = byId[route?.to]?.coords
  const pair       = route ? `${route.from}>${route.to}` : ''
  const fromKey    = fromCoords ? fromCoords.join(',') : ''
  const toKey      = toCoords ? toCoords.join(',') : ''

  useEffect(() => {
    if (!fromKey || !toKey || route?.from === route?.to) return
    const ctrl = new AbortController()
    const thisPair = pair
    walkingRoute(fromCoords, toCoords, { signal: ctrl.signal })
      .then(r => setRouteResult({ ...r, pair: thisPair }))
      .catch(() => { /* superseded */ })
    return () => ctrl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-route when the ends move, not on every render
  }, [fromKey, toKey])

  const result = routeResult?.pair === pair && fromKey && toKey ? routeResult : null

  // Fit each new route on screen once.
  const fittedPair = useRef('')
  useEffect(() => {
    if (!result || fittedPair.current === result.pair) return
    fittedPair.current = result.pair
    setFlyTo({ bounds: L.latLngBounds(result.coords), padding: fitPadding() })
  }, [result])

  const startWalk = useCallback((place) => {
    let from = ''
    if (liveOnCampus) from = ME
    else if (live.status === 'off' || live.status === 'locating') { from = ME; live.start() }
    setFollow(false)
    setPlacesOpen(false)
    setRoute({ from, to: place.id })
    if (!from) say('Choose where you\'re walking from')
  }, [liveOnCampus, live, say])

  const changeRoute = (which, value) => {
    if (value === ME && !tracking) live.start()
    setRoute(r => ({ ...r, [which]: value }))
  }
  const swapRoute = () => setRoute(r => ({ from: r.to, to: r.from }))
  const closeRoute = useCallback(() => { setRoute(null); fittedPair.current = '' }, [])

  const meNote = route?.from !== ME ? null
    : live.status === 'denied' ? 'Location is blocked in your browser — choose a starting place.'
    : live.status === 'unavailable' ? "Couldn't find you — choose a starting place."
    : live.pos && !liveOnCampus ? "You're off campus — choose a starting place."
    : null

  // ── Share a place ─────────────────────────────────────────────────────
  const sharePlace = useCallback(async (place) => {
    const url = `${window.location.origin}/map?place=${encodeURIComponent(place.id)}`
    // Phones get the share sheet; computers copy the link.
    if (navigator.share && window.matchMedia?.('(pointer: coarse)').matches) {
      try { await navigator.share({ title: place.name, text: `${place.name} on the campus map`, url }); return }
      catch (err) { if (err?.name === 'AbortError') return }
    }
    try {
      await navigator.clipboard.writeText(url)
      say('Link copied — it opens the map on this place')
    } catch {
      window.prompt('Copy this link:', url)
    }
  }, [say])

  // Escape closes the route, then the place.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.target.closest?.('.sn-wrapper, input, select, textarea')) return
      if (placesOpen) setPlacesOpen(false)
      else if (route) closeRoute()
      else if (selectedId) clearSelection()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [route, selectedId, placesOpen, closeRoute, clearSelection])

  // ── Map controls ──────────────────────────────────────────────────────
  const zoomIn  = () => mapRef.current?.zoomIn()
  const zoomOut = () => mapRef.current?.zoomOut()
  const goHome  = () => { setFollow(false); setFlyTo({ coords: SCHOOL_CENTER, zoom: 17 }) }
  const stopFollowing = useCallback(() => setFollow(false), [])

  // The list takes the same spot as the place card and the route panel.
  const togglePlaces = () => {
    if (!placesOpen) { clearSelection(); if (route) closeRoute() }
    setPlacesOpen(!placesOpen)
  }
  const recentPlaces = useMemo(() => recentIds.map(id => byId[id]).filter(Boolean), [recentIds, byId])

  const tileLayer = TILE_LAYERS[activeLayer]

  // Location tags for the bottom switcher, with how many places each has.
  const tagTabs = useMemo(() => {
    const counts = {}
    locations.forEach(l => { counts[l.category] = (counts[l.category] || 0) + 1 })
    return [
      { id: ALL_TAG, label: `All locations (${locations.length})`, icon: FiGrid },
      ...Object.entries(CATEGORY_META)
        .filter(([cat]) => counts[cat])
        .map(([cat, meta]) => ({ id: cat, label: `${meta.label} (${counts[cat]})`, icon: CATEGORY_ICONS[cat] })),
    ]
  }, [locations])

  return (
    <div className="map-shell">

      {/* ── Map canvas (full screen behind everything) ── */}
      <MapContainer
        center={SCHOOL_CENTER}
        zoom={17}
        minZoom={15}
        maxZoom={21}
        maxBounds={SCHOOL_BOUNDS}
        maxBoundsViscosity={0.85}
        zoomControl={false}
        className={`map-canvas map-canvas--${activeLayer}${zoom >= LABEL_ZOOM ? ' map-canvas--labelled' : ''}`}
        scrollWheelZoom
      >
        <TileLayer
          key={activeLayer}
          url={tileLayer.url}
          subdomains={tileLayer.subdomains}
          attribution={tileLayer.attribution}
          maxZoom={21}
          maxNativeZoom={tileLayer.maxZoom /* past this the last tiles are scaled up, not blank */}
        />
        <ScaleControl position="bottomleft" imperial={false} maxWidth={110} />

        <MapController flyTo={flyTo} onReady={onMapReady} />
        <MapEvents onZoom={setZoom} onUserMove={stopFollowing} />

        {result && <RouteLine coords={result.coords} routed={result.routed} showStart={route?.from !== ME} />}

        <MarkerLayer
          locations={shown}
          onSelect={selectLocation}
          icons={icons}
          labelled={zoom >= LABEL_ZOOM}
        />

        {live.pos && liveOnCampus && <LiveDot pos={live.pos} accuracy={live.accuracy} />}
      </MapContainer>

      {/* ── Search results (top-left, below topbar) ── */}
      <div className="map-search-panel">

        {/* Search results dropdown */}
        {query && (
          <div className="map-results">
            {filtered.length === 0 ? (
              <div className="map-results__empty">No locations found</div>
            ) : (
              filtered.map(loc => (
                <button
                  key={loc.id}
                  className="map-results__item"
                  onClick={() => {
                    selectLocation(loc)
                    setQuery('')
                    clearInputRef.current?.()
                  }}
                >
                  <span
                    className="map-results__dot"
                    style={{ background: CATEGORY_META[loc.category]?.color }}
                  />
                  <span className="map-results__name">{loc.name}</span>
                  <span className="map-results__cat">
                    {openStatus(loc.hours) && (
                      <span className={`map-results__open${openStatus(loc.hours).open ? ' is-open' : ''}`}>{openStatus(loc.hours).open ? 'Open' : 'Closed'}</span>
                    )}
                    {CATEGORY_META[loc.category]?.label}
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {/* ── Map tools: tap the handle to tuck them away, drag it to move ── */}
      <MapToolDock
        leftHanded={settings.handedness === 'left'}
        onCollapse={() => setLayerOpen(false)}
        popover={layerOpen && (
          <div className="map-layer-picker" role="menu" aria-label="Map style">
            {Object.entries(TILE_LAYERS).map(([key, layer]) => (
              <button
                key={key}
                type="button"
                role="menuitemradio"
                aria-checked={activeLayer === key}
                className={`map-layer-btn${activeLayer === key ? ' map-layer-btn--active' : ''}`}
                onClick={() => chooseLayer(key)}
              >
                <layer.icon className="map-layer-btn__icon" aria-hidden="true" />
                <span className="map-layer-btn__text"><strong>{layer.label}</strong><small>{layer.hint}</small></span>
                {activeLayer === key && <FiCheck className="map-layer-btn__check" aria-hidden="true" />}
              </button>
            ))}
          </div>
        )}
      >
        <button className="map-ctrl-btn" onClick={zoomIn}  aria-label="Zoom in">  <FiPlus /> </button>
        <button className="map-ctrl-btn" onClick={zoomOut} aria-label="Zoom out"> <FiMinus /></button>
        <div className="map-ctrl-divider" />
        <button className="map-ctrl-btn" onClick={goHome}  aria-label="Back to school"> <FiHome /> </button>
        <button
          className={`map-ctrl-btn${follow && tracking ? ' map-ctrl-btn--active' : tracking ? ' map-ctrl-btn--on' : ''}${live.status === 'locating' ? ' map-ctrl-btn--locating' : ''}`}
          onClick={onLocate}
          aria-label={locateLabel}
          title={locateLabel}
          aria-pressed={tracking}
        >
          <FiNavigation />
        </button>
        <div className="map-ctrl-divider" />
        <button
          className={`map-ctrl-btn${placesOpen ? ' map-ctrl-btn--active' : ''}`}
          onClick={togglePlaces}
          aria-label="Browse places"
          title="Browse places"
          aria-expanded={placesOpen}
        >
          <FiList />
        </button>
        <button
          className={`map-ctrl-btn${layerOpen ? ' map-ctrl-btn--active' : ''}`}
          onClick={() => setLayerOpen(v => !v)}
          aria-label="Map style"
          title={`Map style: ${tileLayer.label}`}
          aria-expanded={layerOpen}
        >
          <FiLayers />
        </button>
      </MapToolDock>

      {/* ── Places list, walking route, or the open place ── */}
      {placesOpen ? (
        <PlacesPanel
          places={filtered}
          recent={query || filterCat ? [] : recentPlaces}
          myPos={liveOnCampus ? live.pos : null}
          scopeLabel={[filterCat && CATEGORY_META[filterCat]?.label, query && `“${query}”`].filter(Boolean).join(' · ')}
          locating={live.status === 'locating'}
          onLocate={() => { if (!tracking) live.start() }}
          onSelect={selectLocation}
          onClose={() => setPlacesOpen(false)}
        />
      ) : route ? (
        <RoutePanel
          from={route.from}
          to={route.to}
          places={locations}
          result={result}
          loading={!result && !!fromKey && !!toKey && route.from !== route.to}
          locating={route.from === ME && !meNote && !fromKey}
          meNote={meNote}
          onChange={changeRoute}
          onSwap={swapRoute}
          onClose={closeRoute}
        />
      ) : selected && (
        <LocationDetail
          place={selected}
          places={locations}
          myPos={liveOnCampus ? live.pos : null}
          onClose={clearSelection}
          onSelect={selectLocation}
          onWalk={startWalk}
          onShare={sharePlace}
        />
      )}

      {/* ── Location count badge ── */}
      {!query && (
        <button type="button" className={`map-count-badge${placesOpen ? ' is-on' : ''}`} onClick={togglePlaces} aria-expanded={placesOpen}>
          <FiList aria-hidden="true" /> {filtered.length === locations.length ? `${locations.length} places` : `${filtered.length} of ${locations.length} places`}
        </button>
      )}

      {/* ── Short messages (link copied, off campus…) ── */}
      {toast && <div key={toast.id} className="map-toast" role="status">{toast.text}</div>}

      {/* ── Location tags: switch between categories (bottom) ── */}
      <SectionNav
        className="map-tags"
        tabs={tagTabs}
        value={filterCat || ALL_TAG}
        onChange={(id) => setFilterCat(id === ALL_TAG ? null : id)}
        title="Show locations"
        ariaLabel="Location tags"
      />
    </div>
  )
}
