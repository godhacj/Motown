import { useCallback, useEffect, useRef, useState } from 'react'

// ── Distances ─────────────────────────────────────────────────────────────
const R = 6371000 // earth radius, m
const rad = (d) => (d * Math.PI) / 180

/** Great-circle distance in metres between two [lat, lng] points. */
export function distanceM([lat1, lng1], [lat2, lng2]) {
  const dLat = rad(lat2 - lat1)
  const dLng = rad(lng2 - lng1)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(a))
}

// About 4.8 km/h: an unhurried walk between blocks.
const WALK_M_PER_MIN = 80
// Paths wind round buildings; a straight line under-counts by about a third.
const DETOUR = 1.3

/** Walking distance estimate between two points when there's no path data. */
export const walkDistance = (a, b) => distanceM(a, b) * DETOUR

export const walkMinutes = (metres) => Math.max(1, Math.round(metres / WALK_M_PER_MIN))

export function formatDistance(m) {
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} m`
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`
}

export const formatWalk = (m) => `${formatDistance(m)} · ${walkMinutes(m)} min walk`

/** True if [lat, lng] is inside [[south, west], [north, east]], grown by padM metres. */
export function insideBounds([lat, lng], [[s, w], [n, e]], padM = 0) {
  const dLat = padM / 111320
  const dLng = padM / (111320 * Math.cos(rad(lat)))
  return lat >= s - dLat && lat <= n + dLat && lng >= w - dLng && lng <= e + dLng
}

/** The other places nearest to `from`, closest first. */
export function nearestPlaces(from, places, count = 4) {
  return places
    .filter((p) => p.id !== from.id)
    .map((p) => ({ place: p, metres: walkDistance(from.coords, p.coords) }))
    .sort((a, b) => a.metres - b.metres)
    .slice(0, count)
}

// ── Opening hours ─────────────────────────────────────────────────────────
// Hours are school time (Ghana, GMT all year) whatever the visitor's clock says.
export const SCHOOL_TZ = 'Africa/Accra'
export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] // Monday first
const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m }

/** { day: 0-6, minutes: since midnight } in school time. */
export function schoolNow(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: SCHOOL_TZ, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map((p) => [p.type, p.value]))
  return { day: DAY_SHORT.indexOf(parts.weekday), minutes: Number(parts.hour) * 60 + Number(parts.minute) }
}

/**
 * Is the place open now? null when it has no hours.
 * → { open, label } e.g. { open: true, label: 'Open · closes 17:00' }
 */
export function openStatus(hours, date = new Date()) {
  if (!Array.isArray(hours) || !hours.length) return null
  const { day, minutes } = schoolNow(date)
  const today = hours.filter((h) => h.days?.includes(day))
  const now = today.find((h) => toMin(h.open) <= minutes && minutes < toMin(h.close))
  if (now) {
    // Joined-up rows (e.g. 07:00–12:00 and 12:00–17:00) close at the later time.
    let close = now.close
    for (let next; (next = today.find((h) => h.open === close));) close = next.close
    return { open: true, label: `Open · closes ${close}` }
  }
  // Next opening: later today, then the coming week.
  for (let ahead = 0; ahead < 7; ahead++) {
    const d = (day + ahead) % 7
    const starts = hours.filter((h) => h.days?.includes(d)).map((h) => h.open)
      .filter((o) => ahead > 0 || toMin(o) > minutes).sort()
    if (starts.length) {
      const when = ahead === 0 ? '' : ahead === 1 ? 'tomorrow ' : `${DAY_SHORT[d]} `
      return { open: false, label: `Closed · opens ${when}${starts[0]}` }
    }
  }
  return { open: false, label: 'Closed' }
}

/** 'Mon–Fri' / 'Mon, Wed, Sat' / 'Every day' */
export function formatDays(days) {
  const set = new Set(days)
  if (set.size === 7) return 'Every day'
  const ordered = WEEK_ORDER.filter((d) => set.has(d))
  const runs = []
  ordered.forEach((d) => {
    const last = runs[runs.length - 1]
    if (last && WEEK_ORDER.indexOf(d) === WEEK_ORDER.indexOf(last[last.length - 1]) + 1) last.push(d)
    else runs.push([d])
  })
  return runs.map((r) => (r.length > 2 ? `${DAY_SHORT[r[0]]}–${DAY_SHORT[r[r.length - 1]]}` : r.map((d) => DAY_SHORT[d]).join(', '))).join(', ')
}

/** Hours as display rows, Monday-first: [{ days: 'Mon–Fri', times: '07:00–12:00, 13:00–17:00' }] */
export function hoursRows(hours) {
  if (!Array.isArray(hours)) return []
  const byDays = new Map()
  hours.forEach((h) => {
    const key = [...h.days].sort().join(',')
    byDays.set(key, [...(byDays.get(key) || []), `${h.open}–${h.close}`].sort())
  })
  return [...byDays.entries()]
    .map(([key, times]) => ({ first: Math.min(...key.split(',').map((d) => WEEK_ORDER.indexOf(Number(d)))), days: formatDays(key.split(',').map(Number)), times: times.join(', ') }))
    .sort((a, b) => a.first - b.first)
}

/** First problem with opening-hours rows (admin form), or null. Mirrors the server's check. */
export function hoursProblem(hours = []) {
  for (const [i, h] of hours.entries()) {
    if (!h.days?.length) return `Opening hours row ${i + 1}: pick at least one day`
    if (!h.open || !h.close) return `Opening hours row ${i + 1}: set both times`
    if (h.close <= h.open) return `Opening hours row ${i + 1}: closing time must be after opening`
  }
  return null
}

// ── Walking routes ────────────────────────────────────────────────────────
// Footpath routing from the OpenStreetMap foot router (FOSSGIS). If it is
// slow or down, fall back to a straight line with a detour allowance.
const FOOT_ROUTER = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot'

export function straightRoute(from, to) {
  const metres = walkDistance(from, to)
  return { coords: [from, to], metres, minutes: walkMinutes(metres), routed: false }
}

export async function walkingRoute(from, to, { signal, timeoutMs = 7000 } = {}) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  const onAbort = () => ctrl.abort()
  signal?.addEventListener('abort', onAbort)
  try {
    const url = `${FOOT_ROUTER}/${from[1]},${from[0]};${to[1]},${to[0]}?overview=full&geometries=geojson`
    const res = await fetch(url, { signal: ctrl.signal })
    if (!res.ok) throw new Error(`router ${res.status}`)
    const data = await res.json()
    const r = data?.routes?.[0]
    if (!r?.geometry?.coordinates?.length) throw new Error('no route')
    // Join the path to the exact points; the router snaps to the nearest footway.
    const path = r.geometry.coordinates.map(([lng, lat]) => [lat, lng])
    return { coords: [from, ...path, to], metres: r.distance, minutes: walkMinutes(r.distance), routed: true }
  } catch (err) {
    if (signal?.aborted) throw err
    return straightRoute(from, to)
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

// ── Live location ─────────────────────────────────────────────────────────
/**
 * Watches the device position while on.
 * status: 'off' | 'locating' | 'on' | 'denied' | 'unavailable'
 */
export function useLiveLocation() {
  const [state, setState] = useState({ status: 'off', pos: null, accuracy: null })
  const watchId = useRef(null)

  const stop = useCallback(() => {
    if (watchId.current != null) navigator.geolocation?.clearWatch(watchId.current)
    watchId.current = null
    setState({ status: 'off', pos: null, accuracy: null })
  }, [])

  const start = useCallback(() => {
    if (!('geolocation' in navigator)) { setState({ status: 'unavailable', pos: null, accuracy: null }); return }
    if (watchId.current != null) return
    setState((s) => ({ ...s, status: 'locating' }))
    watchId.current = navigator.geolocation.watchPosition(
      ({ coords }) => setState({ status: 'on', pos: [coords.latitude, coords.longitude], accuracy: coords.accuracy }),
      (err) => {
        if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current)
        watchId.current = null
        setState({ status: err.code === 1 ? 'denied' : 'unavailable', pos: null, accuracy: null })
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    )
  }, [])

  useEffect(() => () => { if (watchId.current != null) navigator.geolocation?.clearWatch(watchId.current) }, [])

  return { ...state, start, stop }
}

/** Route start meaning "where I am" (the live location). */
export const ME = 'me'
