import React, { useMemo } from 'react'
import { sanitizeHtml } from './sanitize'

/** Renders lesson-note HTML after stripping anything unsafe (see sanitize.js). */
export default function SafeHtml({ html, className }) {
  const safe = useMemo(() => sanitizeHtml(html), [html])
  return <div className={className} dangerouslySetInnerHTML={{ __html: safe }} />
}
