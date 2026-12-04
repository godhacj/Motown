import { useEffect, useState } from 'react'
import API from '../../config/api'

// Programmes and subjects come from the server (backend/utils/curriculum.js)
// and never change during a visit, so they're fetched once and shared.
let cache = null
let pending = null

export function loadCurriculum() {
  if (cache) return Promise.resolve(cache)
  pending ||= fetch(`${API}/api/syllabus/programs`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Couldn't load programmes (${r.status})`))))
    .then((d) => { cache = d; return d })
    .finally(() => { pending = null })
  return pending
}

export default function useCurriculum() {
  const [data, setData] = useState(cache)
  const [error, setError] = useState(null)
  useEffect(() => {
    if (cache) return
    let live = true
    loadCurriculum().then((d) => live && setData(d)).catch((e) => live && setError(e.message))
    return () => { live = false }
  }, [])
  return { curriculum: data, error }
}

/** Subjects a programme's classes take: core first, then electives. */
export const subjectsOf = (curriculum, program) =>
  curriculum ? [...curriculum.core, ...(curriculum.programs.find((p) => p.name === program)?.electives || [])] : []

/** Every subject in the curriculum, core first. */
export const allSubjects = (curriculum) =>
  curriculum ? [...new Set([...curriculum.core, ...curriculum.programs.flatMap((p) => p.electives)])] : []

/** Programmes whose classes take this subject. */
export const programsTaking = (curriculum, subject) =>
  !curriculum ? [] : curriculum.core.includes(subject)
    ? curriculum.programs.map((p) => p.name)
    : curriculum.programs.filter((p) => p.electives.includes(subject)).map((p) => p.name)

export const getJSON = (path, init) => fetch(`${API}${path}`, init).then(async (r) => {
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`)
  return d
})

export const sendJSON = (path, method, body) =>
  getJSON(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
