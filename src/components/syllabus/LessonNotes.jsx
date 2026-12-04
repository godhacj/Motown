import React, { useEffect, useState } from 'react'
import { FiFileText, FiChevronDown } from 'react-icons/fi'
import API from '../../config/api'
import SafeHtml from './SafeHtml'
import { htmlToText } from './sanitize'

/**
 * Teachers' lesson notes shared to a syllabus (Teacher Portal → Lesson Notes,
 * "Publish to: Syllabus"). Read-only; each note expands in place.
 * Pass `notes` to render a list you already have, or `syllabusId` to fetch.
 */
export default function LessonNotes({ syllabusId, notes: given, onCount }) {
  const [notes, setNotes] = useState(given || null)
  const [failed, setFailed] = useState(false)
  const [openId, setOpenId] = useState(null)

  useEffect(() => {
    if (given || !syllabusId) return
    let cancelled = false
    setNotes(null); setFailed(false)
    fetch(`${API}/api/syllabus/${syllabusId}/notes`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => { if (!cancelled) { const list = Array.isArray(d) ? d : []; setNotes(list); onCount?.(list.length) } })
      .catch(() => { if (!cancelled) { setNotes([]); setFailed(true) } })
    return () => { cancelled = true }
  }, [syllabusId, given]) // eslint-disable-line react-hooks/exhaustive-deps

  if (notes === null) {
    return (
      <div className="sv-notes" aria-busy="true">
        {[0, 1].map((i) => <div key={i} className="sv-note-item is-skeleton" />)}
      </div>
    )
  }
  if (failed) return <p className="sv-empty">Couldn't load lesson notes right now.</p>
  if (!notes.length) {
    return (
      <div className="sv-notes__empty">
        <FiFileText aria-hidden="true" />
        <p>No lesson notes have been shared to this course yet.</p>
      </div>
    )
  }

  return (
    <ul className="sv-notes">
      {notes.map((n) => {
        const open = openId === n._id
        return (
          <li key={n._id} className={`sv-note-item${open ? ' is-open' : ''}`}>
            <button
              type="button"
              className="sv-note-item__head"
              onClick={() => setOpenId(open ? null : n._id)}
              aria-expanded={open}
            >
              <span className="sv-note-item__icon" aria-hidden="true"><FiFileText /></span>
              <span className="sv-note-item__text">
                <strong>{n.title}</strong>
                <small>
                  {[n.teacherName, n.className, n.updatedAt && new Date(n.updatedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })].filter(Boolean).join(' · ')}
                </small>
                {!open && n.content && <span className="sv-note-item__excerpt">{htmlToText(n.content)}</span>}
              </span>
              <FiChevronDown className="sv-note-item__chev" aria-hidden="true" />
            </button>
            {open && (
              n.content
                ? <SafeHtml className="sv-note-item__body sv-rich" html={n.content} />
                : <p className="sv-note-item__body sv-empty">This note has no text.</p>
            )}
          </li>
        )
      })}
    </ul>
  )
}
