// Helpers for Class Assessment (Teacher Portal).

/** Percentage of max, rounded. */
export const pctOf = (score, max) => (max > 0 ? Math.round((score / max) * 100) : 0)

/** WASSCE-style grade for a percentage. */
export function gradeOf(pct) {
  if (pct >= 80) return 'A1'
  if (pct >= 70) return 'B2'
  if (pct >= 65) return 'B3'
  if (pct >= 60) return 'C4'
  if (pct >= 55) return 'C5'
  if (pct >= 50) return 'C6'
  if (pct >= 45) return 'D7'
  if (pct >= 40) return 'E8'
  return 'F9'
}

/** count / average / highest / lowest of raw scores out of max. */
export function summarise(scores, max) {
  if (!scores.length) return { count: 0 }
  const sum = scores.reduce((n, v) => n + v, 0)
  const avg = Math.round((sum / scores.length) * 10) / 10
  return { count: scores.length, avg, avgPct: pctOf(avg, max), max: Math.max(...scores), min: Math.min(...scores) }
}

export function csvEscape(v) {
  const s = v == null ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
