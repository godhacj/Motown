import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react'
import { MapContainer, TileLayer, Marker, Popup, Tooltip, useMap } from 'react-leaflet'
import L from 'leaflet'
import { useOutletContext } from 'react-router-dom'
import { FiX, FiNavigation, FiHome, FiPlus, FiMinus, FiLayers, FiGrid } from 'react-icons/fi'
import { Icons } from '../../assets/icons'
import { LOCATIONS as FALLBACK_LOCATIONS, SCHOOL_CENTER, SCHOOL_BOUNDS, CATEGORY_META } from './files/mapLocations'
import API from '../../config/api'
import SectionNav from '../../components/admin/SectionNav'
import MapToolDock from './files/MapToolDock'
import { useSettings } from '../../contexts/SettingsContext.jsx'

// DB rows → the shape the map components use. locationId is the stable public key.
const normaliseLocation = (l) => ({
  id: l.locationId || l._id,
  name: l.name,
  coords: l.coords,
  category: l.category,
  description: l.description,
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
function MapController({ flyTo, onReady }) {
  const map = useMap()
  useEffect(() => { onReady(map) }, [map, onReady])
  useEffect(() => {
    if (!flyTo) return
    map.flyTo(flyTo.coords, flyTo.zoom ?? 19, { duration: 1.2 })
  }, [flyTo, map])
  return null
}

// ── Tile layers ───────────────────────────────────────────────────────────
const TILE_LAYERS = {
  satellite: {
    label: 'Satellite',
    url: 'https://{s}.google.com/vt/lyrs=s,h&x={x}&y={y}&z={z}',
    subdomains: ['mt0','mt1','mt2','mt3'],
    attribution: '© Google Maps',
    maxZoom: 21,
  },
  street: {
    label: 'Street',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    subdomains: ['a','b','c'],
    attribution: '© OpenStreetMap contributors',
    maxZoom: 19,
  },
}

// ── Active marker syncs popup without re-mounting the whole tree ──────────
function MarkerLayer({ locations, activeId, onSelect, icons }) {
  return locations.map(loc => (
    <Marker
      key={loc.id}
      position={loc.coords}
      icon={icons[loc.id] || icons._default}
      eventHandlers={{ click: () => onSelect(loc) }}
    >
      <Tooltip
        direction="top"
        offset={[0, -14]}
        opacity={0.92}
        className="map-tooltip"
      >
        {loc.name}
      </Tooltip>
    </Marker>
  ))
}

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

  const [selected,    setSelected]    = useState(null)
  const [query,       setQuery]       = useState('')
  const [activeLayer, setActiveLayer] = useState('satellite')
  const [layerOpen,   setLayerOpen]   = useState(false)
  const [filterCat,   setFilterCat]   = useState(null)   // null = all
  const [flyTo,       setFlyTo]       = useState(null)
  const [panelOpen,   setPanelOpen]   = useState(false)  // mobile: detail panel
  const [locations,   setLocations]   = useState(FALLBACK_LOCATIONS)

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
    return () => { cancelled = true }
  }, [])
  const { settings } = useSettings()
  const mapRef        = useRef(null)
  const clearInputRef = useRef(null)

  const onMapReady = useCallback((map) => { mapRef.current = map }, [])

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
      return matchCat && matchQ
    })
  }, [query, filterCat, locations])

  // ── Per-marker icons (rebuild when active selection changes) ──────────
  const icons = useMemo(() => {
    const map = { _default: makeIcon('#94a3b8') }
    locations.forEach(loc => {
      const color = CATEGORY_META[loc.category]?.color ?? '#94a3b8'
      map[loc.id] = makeIcon(color, selected?.id === loc.id)
    })
    return map
  }, [selected, locations])

  // ── Select a location ─────────────────────────────────────────────────
  const selectLocation = useCallback((loc) => {
    setSelected(loc)
    setFlyTo({ coords: loc.coords, zoom: 19 })
    setPanelOpen(true)
  }, [])

  const clearSelection = () => {
    setSelected(null)
    setPanelOpen(false)
  }

  // ── Map controls ──────────────────────────────────────────────────────
  const zoomIn  = () => mapRef.current?.zoomIn()
  const zoomOut = () => mapRef.current?.zoomOut()
  const goHome  = () => setFlyTo({ coords: SCHOOL_CENTER, zoom: 17 })
  const locate  = () => {
    navigator.geolocation?.getCurrentPosition(
      ({ coords }) => setFlyTo({ coords: [coords.latitude, coords.longitude], zoom: 18 }),
      () => {}
    )
  }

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
        className="map-canvas"
        scrollWheelZoom
      >
        <TileLayer
          key={activeLayer}
          url={tileLayer.url}
          subdomains={tileLayer.subdomains}
          attribution={tileLayer.attribution}
          maxZoom={tileLayer.maxZoom}
        />

        <MapController flyTo={flyTo} onReady={onMapReady} />

        <MarkerLayer
          locations={filtered}
          activeId={selected?.id}
          onSelect={selectLocation}
          icons={icons}
        />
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
                  <span className="map-results__cat">{CATEGORY_META[loc.category]?.label}</span>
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
                onClick={() => { setActiveLayer(key); setLayerOpen(false) }}
              >
                {layer.label}
              </button>
            ))}
          </div>
        )}
      >
        <button className="map-ctrl-btn" onClick={zoomIn}  aria-label="Zoom in">  <FiPlus /> </button>
        <button className="map-ctrl-btn" onClick={zoomOut} aria-label="Zoom out"> <FiMinus /></button>
        <div className="map-ctrl-divider" />
        <button className="map-ctrl-btn" onClick={goHome}  aria-label="Back to school"> <FiHome /> </button>
        <button className="map-ctrl-btn" onClick={locate}  aria-label="My location">   <FiNavigation /></button>
        <div className="map-ctrl-divider" />
        <button
          className={`map-ctrl-btn${layerOpen ? ' map-ctrl-btn--active' : ''}`}
          onClick={() => setLayerOpen(v => !v)}
          aria-label="Switch tile layer"
          aria-expanded={layerOpen}
        >
          <FiLayers />
        </button>
      </MapToolDock>

      {/* ── Location detail panel ── */}
      {selected && (
        <div className={`map-detail${panelOpen ? ' map-detail--open' : ''}`}>
          <div className="map-detail__header">
            <div className="map-detail__title-row">
              <span
                className="map-detail__cat-dot"
                style={{ background: CATEGORY_META[selected.category]?.color }}
              />
              <div>
                <div className="map-detail__name">{selected.name}</div>
                <div className="map-detail__cat">{CATEGORY_META[selected.category]?.label}</div>
              </div>
            </div>
            <button className="map-detail__close" onClick={clearSelection} aria-label="Close">
              <FiX />
            </button>
          </div>

          <p className="map-detail__desc">{selected.description}</p>

          <div className="map-detail__coords">
            <span>{selected.coords[0].toFixed(6)}, {selected.coords[1].toFixed(6)}</span>
          </div>

          <a
            className="map-detail__directions"
            href={`https://www.google.com/maps/dir/?api=1&destination=${selected.coords[0]},${selected.coords[1]}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Get directions
          </a>
        </div>
      )}

      {/* ── Location count badge ── */}
      {!query && (
        <div className="map-count-badge">
          {filtered.length} / {locations.length} locations
        </div>
      )}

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
