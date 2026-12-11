import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FiChevronLeft, FiChevronRight, FiImage, FiVolume2, FiVolumeX } from 'react-icons/fi'
import { keyData as FALLBACK_KEY_DATA } from './files/badge_keyData.js'
import { Icons } from '../assets/icons.js'
import { useNotch } from '../contexts/NotchContext.jsx'
import BadgeShield from './BadgeShield.jsx'
import { playKey, preloadSounds } from './badgeSound'
import { useSettings } from '../contexts/SettingsContext.jsx'
import API from '../config/api'
import '../styles/components/Badge.css'

const SHEET_QUERY = '(max-width: 600px)'
const TILT_QUERY = '(hover: hover) and (pointer: fine)'
const MOTION_QUERY = '(prefers-reduced-motion: reduce)'
const KEYS = 8
const GAP = 16
const EDGE = 8
const CLOSE_MS = 200
const DISMISS_DRAG = 90  // px a bottom sheet must be pulled down to close
const SHEET_MAX = 0.94   // expanded sheet height, as a share of the viewport
const RESIZE_MS = 260    // matches the sheet's height transition
const SWIPE = 50         // px of sideways swipe on the photo that changes highlight
const MAX_TILT = 5       // degrees
const SPIN_DRAG = 0.45   // degrees of turn per px dragged beside the badge (touch)
const SPIN_LIVE = 70     // furthest the badge turns while the finger is down
const SPIN_FLIP = 70     // px towards the badge (or a quick flick) that spins it a full turn
const SPIN_MS = 750      // must match .badge-shield.is-spinning in Badge.css
const LIKES_KEY = 'badgeLikes'

const abs = (src) => (src?.startsWith('/media/') ? `${API}${src}` : src)

function normalise(item) {
  return {
    title: item.title,
    description: item.description,
    image: abs(item.image),
    sound: abs(item.sound) || '', // empty → the key's built-in note
  }
}

function useMediaQuery(query) {
  const get = () => typeof window !== 'undefined' && window.matchMedia(query).matches
  const [matches, setMatches] = useState(get)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const onChange = () => setMatches(mq.matches)
    onChange()
    // Safari < 14 only has the deprecated addListener API.
    if (mq.addEventListener) mq.addEventListener('change', onChange)
    else mq.addListener(onChange)
    return () => (mq.removeEventListener ? mq.removeEventListener('change', onChange) : mq.removeListener(onChange))
  }, [query])
  return matches
}

const clamp = (v, min, max) => Math.max(min, Math.min(v, Math.max(min, max)))
const wrap = (i) => (i + KEYS) % KEYS

// Likes are kept on this device, keyed by title so they survive the admin
// reordering highlights.
function readLikes() {
  try { return JSON.parse(localStorage.getItem(LIKES_KEY) || '{}') || {} } catch { return {} }
}

const buzz = () => { try { navigator.vibrate?.(8) } catch { /* unsupported */ } }

/** Popup photo: shimmer while it loads, a calm placeholder if it can't. */
function HighlightImage({ src, alt }) {
  const [state, setState] = useState('loading') // loading | ready | error
  useEffect(() => { setState(src ? 'loading' : 'error') }, [src])
  return (
    <div className={`badge-popup__media is-${state}`}>
      {state !== 'error' && (
        <img
          src={src}
          alt={alt}
          draggable={false}
          onLoad={() => setState('ready')}
          onError={() => setState('error')}
        />
      )}
      {state === 'error' && <span className="badge-popup__media-fallback" aria-hidden="true"><FiImage /></span>}
    </div>
  )
}

export default function Badge({ className = '', isLoading = false }) {
  const { setNotchText } = useNotch()
  const { settings, update: updateSetting } = useSettings()
  // On unless the visitor turned it off (here or in Settings → Badge sounds).
  const soundOn = !isLoading && settings.badgeSounds !== false
  const [keyData, setKeyData] = useState(FALLBACK_KEY_DATA)
  const [popup, setPopup] = useState(null)      // { index, anchor: DOMRect, dir: -1 | 0 | 1 }
  const [closing, setClosing] = useState(false)
  const [expanded, setExpanded] = useState(false) // phone sheet pulled up to full height
  const [liked, setLiked] = useState(readLikes)
  const [focusIdx, setFocusIdx] = useState(0)   // roving tab stop among the keys
  const [ripple, setRipple] = useState(null)    // { i, x, y, id }
  const [entered, setEntered] = useState(isLoading)
  const [toast, setToast] = useState('')
  const isSheet = useMediaQuery(SHEET_QUERY)
  const canTilt = useMediaQuery(TILT_QUERY)
  const reduceMotion = useMediaQuery(MOTION_QUERY)

  const popupRef = useRef(null)
  const coverRef = useRef(null)
  const posRef = useRef({ x: 0, y: 0 })          // desktop: top-left in px
  const movedRef = useRef(false)                 // user dragged the popup somewhere
  const dragRef = useRef(null)                   // active drag / swipe state
  const closeTimer = useRef()
  const resizeTimer = useRef()
  const baseHRef = useRef(0)                     // sheet's natural (collapsed) height
  const toastTimer = useRef()
  const keyRefs = useRef([])
  const mediaRef = useRef(null)

  // Campus highlights from the API (managed in Admin → Media → Badge).
  // Any slot the admin hasn't filled keeps its built-in placeholder.
  useEffect(() => {
    let cancelled = false
    fetch(`${API}/api/campus-highlights`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((data) => {
        if (cancelled || !Array.isArray(data) || !data.length) return
        const merged = FALLBACK_KEY_DATA.map((f) => ({ ...f }))
        data.forEach((h) => { if (h.order >= 0 && h.order < KEYS) merged[h.order] = normalise(h) })
        setKeyData(merged)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  // ── Entrance: keys ripple in once the page's load screen lifts ─────────────
  useEffect(() => {
    if (entered) return
    const go = () => setEntered(true)
    if (!document.querySelector('.load-screen')) { go(); return }
    window.addEventListener('loadscreen:exit', go, { once: true })
    const fallback = setTimeout(go, 2500)
    return () => { window.removeEventListener('loadscreen:exit', go); clearTimeout(fallback) }
  }, [entered])

  useEffect(() => {
    try { localStorage.setItem(LIKES_KEY, JSON.stringify(liked)) } catch { /* private mode */ }
  }, [liked])

  // Download the uploaded key sounds ahead of the first press.
  useEffect(() => {
    if (soundOn) preloadSounds(keyData.map((k) => k.sound).filter(Boolean))
  }, [soundOn, keyData])

  const sound = useCallback((i) => {
    if (soundOn) playKey(i, keyData[i]?.sound)
  }, [soundOn, keyData])

  // ── Positioning ────────────────────────────────────────────────────────────
  const applyPosition = useCallback(() => {
    const el = popupRef.current
    if (!el) return
    if (isSheet) { el.style.transform = ''; el.style.left = ''; el.style.top = ''; return }
    // left/top rather than transform: the open/close keyframes animate
    // transform and would otherwise override the position mid-animation.
    const { x, y } = posRef.current
    el.style.left = `${Math.round(x)}px`
    el.style.top = `${Math.round(y)}px`
  }, [isSheet])

  const clampToViewport = useCallback(() => {
    const el = popupRef.current
    if (!el) return
    const w = el.offsetWidth, h = el.offsetHeight
    posRef.current = {
      x: clamp(posRef.current.x, EDGE, window.innerWidth - w - EDGE),
      y: clamp(posRef.current.y, EDGE, window.innerHeight - h - EDGE),
    }
  }, [])

  // Place the popup beside its key once we know its real size. If the user
  // dragged it somewhere, switching highlights leaves it where they put it.
  useLayoutEffect(() => {
    if (!popup || isSheet || !popupRef.current) { applyPosition(); return }
    if (!movedRef.current) {
      const el = popupRef.current
      const r = popup.anchor
      const w = el.offsetWidth, h = el.offsetHeight
      const leftSide = popup.index < KEYS / 2
      posRef.current = {
        x: leftSide ? r.left - w - GAP : r.right + GAP,
        y: r.top + r.height / 2 - h / 2,
      }
    }
    clampToViewport()
    applyPosition()
  }, [popup, isSheet, applyPosition, clampToViewport])

  useEffect(() => {
    if (!popup) return
    const onResize = () => { clampToViewport(); applyPosition() }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [popup, clampToViewport, applyPosition])

  // Warm the neighbours' photos so prev/next feels instant.
  useEffect(() => {
    if (!popup) return
    ;[wrap(popup.index - 1), wrap(popup.index + 1)].forEach((i) => {
      const src = keyData[i]?.image
      if (src) { const img = new Image(); img.src = src }
    })
  }, [popup, keyData])

  // ── Open / close / switch ──────────────────────────────────────────────────
  const open = (index, target, { focusDialog = false } = {}) => {
    clearTimeout(closeTimer.current)
    setClosing(false)
    movedRef.current = false
    setFocusIdx(index)
    setPopup({ index, anchor: target.getBoundingClientRect(), dir: 0, focusDialog })
    setNotchText(keyData[index].title)
  }

  const close = useCallback(() => {
    if (!popupRef.current) { setPopup(null); return }
    setClosing(true)
    clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => {
      setPopup(null)
      setClosing(false)
      setExpanded(false)
      setNotchText('Badge')
    }, CLOSE_MS)
  }, [setNotchText])

  const popupNow = useRef(null)
  popupNow.current = popup
  const go = useCallback((delta) => {
    const p = popupNow.current
    if (!p || !delta) return
    const index = wrap(p.index + delta)
    const key = keyRefs.current[index]
    setNotchText(keyData[index].title)
    setFocusIdx(index)
    sound(index)
    setPopup({ index, anchor: key ? key.getBoundingClientRect() : p.anchor, dir: delta > 0 ? 1 : -1 })
  }, [keyData, setNotchText, sound])

  useEffect(() => () => { clearTimeout(closeTimer.current); clearTimeout(toastTimer.current) }, [])

  // Keyboard users land in the dialog so the arrow keys work straight away.
  useEffect(() => {
    if (popup?.focusDialog) popupRef.current?.focus({ preventScroll: true })
  }, [popup])

  // Outside press, Escape, and ←/→ to page through highlights.
  useEffect(() => {
    if (!popup) return
    const onDown = (e) => {
      if (popupRef.current?.contains(e.target)) return
      if (keyRefs.current.some((k) => k?.contains(e.target))) return
      close()
    }
    const onKey = (e) => {
      if (e.key === 'Escape') {
        const idx = popup.index
        close()
        keyRefs.current[idx]?.focus()
        return
      }
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      // Keys handle their own arrows (they move focus); elsewhere, page.
      if (keyRefs.current.includes(document.activeElement)) return
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return
      e.preventDefault()
      go(e.key === 'ArrowRight' ? 1 : -1)
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [popup, close, go])

  // ── Keys: roving focus with arrows / Home / End ────────────────────────────
  const onKeyKeyDown = (e, i) => {
    const moves = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: KEYS - 1 }
    if (e.key in moves) {
      e.preventDefault()
      const next = e.key === 'Home' || e.key === 'End' ? moves[e.key] : wrap(moves[e.key])
      setFocusIdx(next)
      keyRefs.current[next]?.focus()
      if (popup && !closing) { sound(next); open(next, keyRefs.current[next]) }
    }
  }

  const pressKey = (e, i) => {
    // Ripple from where the key was pressed (keyboard: from the middle).
    const r = e.currentTarget.getBoundingClientRect()
    const fromPointer = e.detail > 0 && e.clientX
    setRipple({
      i,
      x: fromPointer ? e.clientX - r.left : r.width / 2,
      y: fromPointer ? e.clientY - r.top : r.height / 2,
      id: Date.now(),
    })
    sound(i)
    if (popup?.index === i && !closing) { close(); return }
    if (fromPointer) buzz()
    open(i, e.currentTarget, { focusDialog: !fromPointer })
  }

  // ── Shield tilt + sheen that follow the pointer (desktop only) ─────────────
  const tiltOn = canTilt && !reduceMotion && !isLoading
  const onCoverMove = (e) => {
    if (!tiltOn) return
    const el = coverRef.current?.querySelector('.badge-shield')
    if (!el) return
    const r = el.getBoundingClientRect()
    const px = clamp((e.clientX - r.left) / r.width, 0, 1)
    const py = clamp((e.clientY - r.top) / r.height, 0, 1)
    el.style.setProperty('--tilt-x', `${((0.5 - py) * MAX_TILT * 2).toFixed(2)}deg`)
    el.style.setProperty('--tilt-y', `${((px - 0.5) * MAX_TILT * 2).toFixed(2)}deg`)
    el.style.setProperty('--sheen-x', `${(px * 100).toFixed(1)}%`)
    el.style.setProperty('--sheen-y', `${(py * 100).toFixed(1)}%`)
    el.classList.add('is-tilting')
  }
  const onCoverLeave = () => {
    if (!tiltOn) return // touch: lifting the finger counts as leaving; don't undo a spin
    const el = coverRef.current?.querySelector('.badge-shield')
    if (!el) return
    el.classList.remove('is-tilting')
    el.style.setProperty('--tilt-x', '0deg')
    el.style.setProperty('--tilt-y', '0deg')
  }

  // ── Touch: drag beside the badge to turn it, far enough to spin it ─────────
  // Phones have no hover, so the 3D effect follows a drag instead. Start on the
  // empty space right of the badge and drag left (or left of it and drag
  // right): it turns with the finger, and past SPIN_FLIP or after a quick flick
  // it spins a full turn that way. A shorter drag springs back. Vertical
  // drags still scroll the page (touch-action: pan-y on .badge-cover).
  const spinOn = !canTilt && !reduceMotion && !isLoading
  const spinRef = useRef(null)   // { id, x, t, side, lastX, lastT }
  const spinTimer = useRef()
  useEffect(() => () => clearTimeout(spinTimer.current), [])
  const setTurn = (el, deg, sheen) => {
    el.style.setProperty('--tilt-x', '0deg')
    el.style.setProperty('--tilt-y', `${deg.toFixed(2)}deg`)
    el.style.setProperty('--sheen-x', `${sheen.toFixed(1)}%`)
    el.style.setProperty('--sheen-y', '30%')
  }
  const onSpinDown = (e) => {
    if (!spinOn || e.pointerType === 'mouse' || spinRef.current) return
    const el = coverRef.current?.querySelector('.badge-shield')
    if (!el || el.contains(e.target) || el.classList.contains('is-spinning')) return
    const r = el.getBoundingClientRect()
    const side = e.clientX > r.left + r.width / 2 ? 'right' : 'left'
    spinRef.current = { id: e.pointerId, x: e.clientX, t: e.timeStamp, side, lastX: e.clientX, lastT: e.timeStamp }
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* older Safari */ }
    // A touch on one side presses that side in slightly, like the desktop tilt.
    el.classList.add('is-tilting', 'is-spin-drag')
    setTurn(el, side === 'right' ? MAX_TILT : -MAX_TILT, side === 'right' ? 80 : 20)
  }
  const onSpinMove = (e) => {
    const d = spinRef.current
    if (!d || d.id !== e.pointerId) return
    const el = coverRef.current?.querySelector('.badge-shield')
    if (!el) return
    const dx = e.clientX - d.x
    d.lastX = e.clientX; d.lastT = e.timeStamp
    // Dragging away from the badge only gives a little before it resists.
    const towards = d.side === 'right' ? dx < 0 : dx > 0
    const deg = towards ? dx * SPIN_DRAG : dx * SPIN_DRAG * 0.25
    setTurn(el, clamp(deg, -SPIN_LIVE, SPIN_LIVE), clamp(50 - deg, 0, 100))
  }
  const onSpinEnd = (e) => {
    const d = spinRef.current
    if (!d || d.id !== e.pointerId) return
    spinRef.current = null
    const el = coverRef.current?.querySelector('.badge-shield')
    if (!el) return
    const dx = e.clientX - d.x
    const towards = d.side === 'right' ? dx < 0 : dx > 0
    const speed = Math.abs(e.clientX - d.lastX) / Math.max(1, e.timeStamp - d.lastT) // px/ms, last move
    const flick = Math.abs(dx) > 25 && (Math.abs(dx) / Math.max(1, e.timeStamp - d.t) > 0.6 || speed > 0.8)
    el.classList.remove('is-spin-drag', 'is-tilting')
    if (e.type !== 'pointercancel' && towards && (Math.abs(dx) >= SPIN_FLIP || flick)) {
      // Full turn in the drag direction, then quietly reset to 0 (same look).
      el.classList.add('is-spinning')
      setTurn(el, dx < 0 ? -360 : 360, 50)
      buzz()
      clearTimeout(spinTimer.current)
      spinTimer.current = setTimeout(() => {
        el.classList.remove('is-spinning')
        el.classList.add('is-spin-drag') // no transition for the 360 → 0 jump
        setTurn(el, 0, 50)
        void el.offsetWidth
        el.classList.remove('is-spin-drag')
      }, SPIN_MS)
    } else {
      setTurn(el, 0, 50) // spring back (the normal .badge-shield transition)
    }
  }

  // ── Sheet resize ───────────────────────────────────────────────────────────
  // Animates the sheet between its natural height and SHEET_MAX of the screen.
  // Heights are set in px for the transition, then handed back to the CSS.
  const sheetMax = () => Math.round(window.innerHeight * SHEET_MAX)
  const settleSheet = (el, fromH, toExpanded) => {
    const to = toExpanded ? sheetMax() : (baseHRef.current || fromH)
    clearTimeout(resizeTimer.current)
    el.style.maxHeight = 'none'
    el.style.height = `${fromH}px`
    void el.offsetHeight // commit the start height so the change animates
    el.style.height = `${to}px`
    setExpanded(toExpanded)
    resizeTimer.current = setTimeout(() => {
      el.style.height = ''
      el.style.maxHeight = ''
    }, RESIZE_MS)
  }
  const toggleExpand = () => {
    const el = popupRef.current
    if (!el) return
    const h = el.getBoundingClientRect().height
    if (!expanded) baseHRef.current = h
    buzz()
    settleSheet(el, h, !expanded)
  }
  useEffect(() => () => clearTimeout(resizeTimer.current), [])

  // ── Drag / swipe ───────────────────────────────────────────────────────────
  // Desktop: drag anywhere except controls, moves freely inside the viewport.
  // Sheet:   drag the handle/header up to make it taller, down to make it
  //          shorter; below its natural height, past DISMISS_DRAG (or a quick
  //          flick) closes. Tapping the handle toggles the two sizes.
  // Photo:   swipe sideways (touch, or anywhere on a sheet) for prev / next.
  const onPointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return
    if (e.target.closest('button:not(.badge-popup__handle), a, .badge-popup__body')) return
    const el = popupRef.current
    if (!el) return
    const onMedia = !!e.target.closest('.badge-popup__media')
    let startH = 0
    if (isSheet) {
      clearTimeout(resizeTimer.current)
      startH = el.getBoundingClientRect().height
      if (!expanded) baseHRef.current = startH
    }
    dragRef.current = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origin: { ...posRef.current },
      t: performance.now(),
      dx: 0,
      dy: 0,
      // Sideways swipes only start on the photo, and on desktop only for touch.
      canSwipe: onMedia && (isSheet || e.pointerType === 'touch'),
      axis: null, // decided after a few px: 'x' (swipe) or 'y' (drag)
      onHandle: !!e.target.closest('.badge-popup__handle'),
      startH,      // sheet height when the drag began
      h: startH,   // sheet height now
    }
    try { el.setPointerCapture(e.pointerId) } catch { /* older Safari */ }
    e.preventDefault() // stops Safari's text-selection / image-drag gestures
  }

  const onPointerMove = (e) => {
    const d = dragRef.current
    const el = popupRef.current
    if (!d || d.id !== e.pointerId || !el) return
    const dx = e.clientX - d.startX
    const dy = e.clientY - d.startY
    if (!d.axis) {
      if (Math.hypot(dx, dy) < 6) return
      d.axis = d.canSwipe && Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
      el.classList.add(d.axis === 'x' ? 'is-swiping' : 'is-dragging')
    }
    if (d.axis === 'x') {
      d.dx = dx
      const media = mediaRef.current
      if (media) media.style.transform = `translate3d(${dx * 0.6}px, 0, 0)`
      return
    }
    if (isSheet) {
      // Above the natural height the sheet grows / shrinks; below it, it slides away.
      const base = baseHRef.current || d.startH
      const want = d.startH - dy
      el.style.maxHeight = 'none'
      if (want >= base) {
        d.h = Math.min(sheetMax(), want)
        d.dy = 0
        el.style.height = `${d.h}px`
        el.style.transform = ''
      } else {
        d.h = base
        d.dy = base - want
        el.style.height = `${base}px`
        el.style.transform = `translate3d(0, ${d.dy}px, 0)`
      }
      return
    }
    movedRef.current = true
    posRef.current = { x: d.origin.x + dx, y: d.origin.y + dy }
    clampToViewport()
    applyPosition()
  }

  const endDrag = (e) => {
    const d = dragRef.current
    const el = popupRef.current
    if (!d || d.id !== e.pointerId) return
    dragRef.current = null
    try { el?.releasePointerCapture(e.pointerId) } catch { /* noop */ }
    el?.classList.remove('is-dragging', 'is-swiping')
    if (d.axis === 'x') {
      if (mediaRef.current) mediaRef.current.style.transform = ''
      const velocity = Math.abs(d.dx) / Math.max(1, performance.now() - d.t)
      if (Math.abs(d.dx) > SWIPE || velocity > 0.5) { buzz(); go(d.dx < 0 ? 1 : -1) }
      return
    }
    if (isSheet && el) {
      if (!d.axis) { if (d.onHandle) toggleExpand(); return } // a tap
      const vy = (e.clientY - d.startY) / Math.max(1, performance.now() - d.t)
      if (d.dy > DISMISS_DRAG || (d.dy > 0 && vy > 0.6)) { close(); return }
      el.style.transform = ''
      const base = baseHRef.current || d.startH
      let toExpanded = d.h > (base + sheetMax()) / 2
      if (vy < -0.5) toExpanded = true
      else if (vy > 0.5) toExpanded = false
      settleSheet(el, d.h, toExpanded)
    }
  }

  // ── Actions ────────────────────────────────────────────────────────────────
  const showToast = (text) => {
    setToast(text)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), 1800)
  }

  const toggleLike = () => {
    const title = keyData[popup.index].title
    setLiked((prev) => {
      const next = { ...prev }
      if (next[title]) delete next[title]
      else next[title] = true
      return next
    })
  }

  const handleShare = async () => {
    const item = keyData[popup.index]
    const text = `${item.title} — ${item.description}`
    if (navigator.share) {
      navigator.share({ title: item.title, text, url: window.location.href }).catch(() => {})
      return
    }
    try {
      await navigator.clipboard.writeText(`${text}\n${window.location.href}`)
      showToast('Link copied')
    } catch {
      showToast("Couldn't copy the link")
    }
  }

  const item = popup ? keyData[popup.index] : null
  const isLiked = item ? !!liked[item.title] : false
  const titleId = 'badge-popup-title'
  const slideCls = popup?.dir > 0 ? ' slide-next' : popup?.dir < 0 ? ' slide-prev' : ''

  return (
    <div className={`badge-container ${className}${entered ? ' is-entered' : ' is-entering'}`}>
      <h1 className="badge-school">Achimota School</h1>
      <div
        className={`badge-cover${spinOn ? ' can-spin' : ''}`}
        ref={coverRef}
        onPointerMove={(e) => { onCoverMove(e); onSpinMove(e) }}
        onPointerLeave={onCoverLeave}
        onPointerDown={onSpinDown}
        onPointerUp={onSpinEnd}
        onPointerCancel={onSpinEnd}
      >
        <BadgeShield
          className="badge-shield"
          keyClassName={isLoading ? 'loading-key' : ''}
          label={isLoading ? undefined : 'Campus highlights'}
          overlay={isLoading ? null : <span className="bshield__sheen" aria-hidden="true" />}
          renderKey={isLoading ? undefined : (i, { className: cls, children, style }) => (
            <button
              key={i}
              ref={(el) => { keyRefs.current[i] = el }}
              type="button"
              style={style}
              tabIndex={focusIdx === i ? 0 : -1}
              className={`${cls}${popup?.index === i && !closing ? ' is-active' : ''}${liked[keyData[i].title] ? ' is-liked' : ''}`}
              aria-label={`${keyData[i].title} (${i + 1} of ${KEYS})`}
              aria-haspopup="dialog"
              aria-expanded={popup?.index === i}
              onClick={(e) => pressKey(e, i)}
              onKeyDown={(e) => onKeyKeyDown(e, i)}
              onMouseEnter={() => setNotchText(keyData[i].title)}
              onMouseLeave={() => !popup && setNotchText('Badge')}
              onFocus={() => { setFocusIdx(i); setNotchText(keyData[i].title) }}
            >
              {children}
              {ripple?.i === i && (
                <span className="bshield__ripple-wrap" aria-hidden="true">
                  <span
                    key={ripple.id}
                    className="bshield__ripple"
                    style={{ left: ripple.x, top: ripple.y }}
                    onAnimationEnd={() => setRipple((r) => (r?.id === ripple.id ? null : r))}
                  />
                </span>
              )}
            </button>
          )}
        />
      </div>

      <div className="motto">
        <span>Ut Omnes Unum Sint</span>
      </div>

      {!isLoading && (
        <div className="badge-meta">
          <p className="badge-hint" aria-hidden="true">
            {isSheet ? 'Tap a key · drag beside the badge to spin it' : 'Click a key — or use ← → — to explore the campus'}
          </p>
          <button
            type="button"
            className={`badge-sound-toggle${soundOn ? ' is-on' : ''}`}
            onClick={() => updateSetting('badgeSounds', !soundOn)}
            aria-pressed={soundOn}
            aria-label="Badge sounds"
            title={soundOn ? 'Sounds on — click to mute' : 'Sounds off — click to turn on'}
          >
            {soundOn ? <FiVolume2 aria-hidden="true" /> : <FiVolumeX aria-hidden="true" />}
          </button>
        </div>
      )}

      {item && createPortal(
        <div
          ref={popupRef}
          className={`badge-popup${isSheet ? ' is-sheet' : ''}${isSheet && expanded ? ' is-expanded' : ''}${closing ? ' fade-out' : ''}`}
          role="dialog"
          aria-labelledby={titleId}
          aria-describedby="badge-popup-desc"
          tabIndex={-1}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          {isSheet && (
            <button
              type="button"
              className="badge-popup__handle"
              aria-label={expanded ? 'Shrink panel' : 'Expand panel'}
              aria-expanded={expanded}
              // Pointer taps are handled in endDrag (the popup holds the pointer);
              // this one is for keyboards and screen readers.
              onClick={(e) => { if (e.detail === 0) toggleExpand() }}
            />
          )}
          <div className="badge-popup-header">
            <div className="badge-popup-header__text">
              <h3 id={titleId}>{item.title}</h3>
              <span className="badge-popup__count">{popup.index + 1} / {KEYS}</span>
            </div>
            <button type="button" onClick={close} aria-label="Close">×</button>
          </div>

          <div className={`badge-popup__slide${slideCls}`} key={popup.index} ref={mediaRef}>
            <HighlightImage src={item.image} alt={item.title} />
          </div>

          <div className={`badge-popup__body${slideCls}`} key={`b${popup.index}`}>
            <p id="badge-popup-desc">{item.description}</p>
          </div>

          <div className="badge-popup-actions">
            <div className="badge-popup__nav">
              <button type="button" onClick={() => go(-1)} aria-label="Previous highlight"><FiChevronLeft /></button>
              <div className="badge-popup__dots" role="group" aria-label="Highlights">
                {keyData.map((k, i) => (
                  <button
                    key={i}
                    type="button"
                    aria-current={i === popup.index ? 'true' : undefined}
                    aria-label={k.title}
                    className={i === popup.index ? 'is-on' : ''}
                    onClick={() => i !== popup.index && go(i - popup.index)}
                  />
                ))}
              </div>
              <button type="button" onClick={() => go(1)} aria-label="Next highlight"><FiChevronRight /></button>
            </div>
            <div className="badge-popup__end">
              <span className="badge-popup__toast" role="status" aria-live="polite">{toast}</span>
              <button
                type="button"
                onClick={toggleLike}
                className={isLiked ? 'liked' : ''}
                aria-pressed={isLiked}
                aria-label={isLiked ? 'Unlike' : 'Like'}
              >
                <span className={`badge-like${isLiked ? ' is-on' : ''}`} key={String(isLiked)}>
                  {isLiked ? <Icons.heartFill /> : <Icons.heart />}
                </span>
              </button>
              <button type="button" onClick={handleShare} aria-label="Share">
                <Icons.share />
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}
