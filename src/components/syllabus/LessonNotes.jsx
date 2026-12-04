import React, { useState } from 'react'
import '../../styles/components/SyllabusShared.css'
import { FiFileText, FiChevronDown } from 'react-icons/fi'
import SafeHtml from './SafeHtml'
import { htmlToText } from './sanitize'

/**
 * Teachers' lesson notes shared to the syllabus (Teacher Portal → Lesson
 * Notes, "Publish to: Syllabus"). Read-only; each note expands in place.
 */
export default function LessonNotes({ notes = [] }) {
  const [openId, setOpenId] = useState(null)

  if (!notes.length) {
    return (
      <div className="sv-notes__empty">
        <FiFileText aria-hidden="true" />
        <p>No lesson notes have been shared to this subject yet.</p>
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
