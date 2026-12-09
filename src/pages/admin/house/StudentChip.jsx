import React, { useState } from 'react'
import { fullName, photoOf, initials } from './shared'

/** Avatar + name + sub-line, used in every house list. */
export default function StudentChip({ s, sub }) {
  const [broken, setBroken] = useState(false)
  const src = photoOf(s)
  return (
    <div className="hs-chip">
      {src && !broken
        ? <img className="hs-avatar" src={src} alt="" onError={() => setBroken(true)} />
        : <span className="hs-avatar" aria-hidden="true">{initials(s)}</span>}
      <div className="hs-chip-text">
        <strong>{fullName(s)}</strong>
        {(sub ?? [s?.studentId, s?.classLevel].filter(Boolean).join(' · ')) && <span>{sub ?? [s?.studentId, s?.classLevel].filter(Boolean).join(' · ')}</span>}
      </div>
    </div>
  )
}
