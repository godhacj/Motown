import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { FiMoreHorizontal, FiSliders } from 'react-icons/fi'

/**
 * MapToolDock — the map's tool buttons in a floating dock you can tuck away
 * and move.
 *
 *   tap the handle   → hide / show the buttons
 *   drag the handle  → move the dock anywhere on the map
 *
 * Where it sits and whether it's tucked away are remembered on this device.
 * The position is kept as a fraction of the screen, so it lands in the same
 * place after a rotation or resize and is always pulled back on screen.
 *
 * children:    the tool buttons
 * popover:     optional panel shown beside the dock (e.g. the layer picker);
 *              it opens towards whichever side has more room
 * onCollapse:  called when the dock is tucked away (close popovers there)
 */
const STORE_KEY = 'mapToolDock.v1'
const DRAG_THRESHOLD = 5   // px a press can wander before it counts as a drag
const EDGE = 10            // gap kept from the screen edges

function readStore() {
  try { return { fx: null, fy: null, collapsed: false, ...JSON.parse(localStorage.getItem(STORE_KEY) || '{}') } }
  catch { return { fx: null, fy: null, collapsed: false } }
}
function writeStore(v) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(v)) } catch { /* storage full or blocked */ }
}

// Keep clear of the top bar, and on phones of the location switcher along the bottom.
const safeArea = (W) => ({ top: W <= 600 ? 76 : 96, bottom: W <= 600 ? 84 : EDGE + 6 })

export default function MapToolDock({ children, popover, onCollapse, leftHanded = false }) {
  const [store, setStore] = useState(readStore)
  const [pos, setPos] = useState(null)        // { left, top } in px, once measured
  const [dragging, setDragging] = useState(false)
  const dockRef = useRef(null)
  const drag = useRef(null)
  const storeRef = useRef(store)
  storeRef.current = store

  // Where the dock should be for the stored position and the current size.
  const place = useCallback(() => {
    const el = dockRef.current
    const shell = el?.offsetParent
    if (!el || !shell || drag.current?.moved) return
    const W = shell.clientWidth, H = shell.clientHeight
    const w = el.offsetWidth, h = el.offsetHeight
    const safe = safeArea(W)
    const { fx, fy } = storeRef.current
    const left = fx == null ? (leftHanded ? EDGE + 6 : W - w - EDGE - 6) : fx * W
    const top  = fy == null ? H - h - safe.bottom - 12 : fy * H
    setPos({
      left: Math.round(Math.min(Math.max(left, EDGE), W - w - EDGE)),
      top:  Math.round(Math.min(Math.max(top, safe.top), H - h - safe.bottom)),
    })
  }, [leftHanded])

  useLayoutEffect(place, [place, store])
  useEffect(() => {
    const el = dockRef.current
    window.addEventListener('resize', place)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : null
    if (el && ro) ro.observe(el)
    return () => { window.removeEventListener('resize', place); ro?.disconnect() }
  }, [place])

  const save = (patch) => setStore(prev => { const next = { ...prev, ...patch }; writeStore(next); return next })

  const toggle = () => {
    const collapsed = !storeRef.current.collapsed
    if (collapsed) onCollapse?.()
    save({ collapsed })
  }

  // ── Handle: tap toggles, drag moves ────────────────────────────────────
  const onPointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return
    const el = dockRef.current
    if (!el || !pos) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, left: pos.left, top: pos.top, moved: false }
  }
  const onPointerMove = (e) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x, dy = e.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return
    if (!d.moved) { d.moved = true; setDragging(true) }
    const el = dockRef.current, shell = el.offsetParent
    const W = shell.clientWidth, H = shell.clientHeight
    const safe = safeArea(W)
    setPos({
      left: Math.min(Math.max(d.left + dx, EDGE), W - el.offsetWidth - EDGE),
      top:  Math.min(Math.max(d.top + dy, safe.top), H - el.offsetHeight - safe.bottom),
    })
  }
  const onPointerUp = () => {
    const d = drag.current
    drag.current = null
    if (!d) return
    if (!d.moved) { toggle(); return }
    setDragging(false)
    const shell = dockRef.current?.offsetParent
    if (shell && pos) save({ fx: pos.left / shell.clientWidth, fy: pos.top / shell.clientHeight })
  }
  const onPointerCancel = () => {
    if (drag.current?.moved) setDragging(false)
    drag.current = null
    place()
  }
  // Keyboard: Enter/Space toggles (native button click), arrows nudge.
  const onKeyDown = (e) => {
    const step = e.shiftKey ? 40 : 12
    const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
    if (!delta || !pos) return
    e.preventDefault()
    const shell = dockRef.current?.offsetParent
    if (!shell) return
    save({ fx: (pos.left + delta[0]) / shell.clientWidth, fy: (pos.top + delta[1]) / shell.clientHeight })
  }

  const { collapsed } = store
  // Pop-overs open towards the roomier side.
  const shellW = dockRef.current?.offsetParent?.clientWidth || 0
  const opensRight = pos && shellW ? pos.left + (dockRef.current?.offsetWidth || 0) / 2 < shellW / 2 : false

  return (
    <div
      ref={dockRef}
      className={`map-dock${collapsed ? ' map-dock--collapsed' : ''}${dragging ? ' map-dock--dragging' : ''}${opensRight ? ' map-dock--opens-right' : ''}`}
      style={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden' }}
    >
      <button
        type="button"
        className="map-dock__handle"
        aria-expanded={!collapsed}
        aria-label={collapsed ? 'Show map tools' : 'Hide map tools'}
        title="Tap to hide or show · drag to move"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onKeyDown={onKeyDown}
        onClick={(e) => { if (e.detail === 0) toggle() }}  // keyboard activation only; taps go through pointerup
      >
        {collapsed ? <FiSliders /> : <FiMoreHorizontal />}
      </button>
      <div className="map-dock__body" aria-hidden={collapsed} inert={collapsed}>
        <div className="map-dock__tools">{children}</div>
      </div>
      {!collapsed && popover}
    </div>
  )
}
