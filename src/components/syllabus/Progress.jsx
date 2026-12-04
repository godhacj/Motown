import React from 'react'
import '../../styles/components/SyllabusShared.css'

/** Circular percentage indicator. Colour follows --sv-hue on a parent. */
export function ProgressRing({ percent = 0, size = 46, label }) {
  const pct = Math.max(0, Math.min(100, Math.round(percent)))
  const r = (size - 6) / 2
  const c = 2 * Math.PI * r
  return (
    <span
      className={`sv-ring${pct === 100 ? ' is-done' : ''}`}
      style={{ width: size, height: size, fontSize: size >= 60 ? '0.95rem' : undefined }}
      role="img"
      aria-label={label || `${pct}% complete`}
      title={label || `${pct}% complete`}
    >
      <svg viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className="sv-ring__track" cx={size / 2} cy={size / 2} r={r} />
        <circle
          className="sv-ring__fill"
          cx={size / 2} cy={size / 2} r={r}
          strokeDasharray={c}
          strokeDashoffset={c - (c * pct) / 100}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <b>{pct}<small>%</small></b>
    </span>
  )
}

/** Thin horizontal bar. */
export function ProgressBar({ percent = 0 }) {
  return <span className="trk-bar" aria-hidden="true"><span style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} /></span>
}
