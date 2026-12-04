import React, { useEffect, useRef } from 'react'
import { FiCheckCircle, FiCircle, FiPaperclip, FiExternalLink, FiAlertTriangle } from 'react-icons/fi'
import { progressOf } from './syllabusMeta'
import '../../styles/components/SyllabusView.css'

/**
 * Progress bar. With `week` (current week of term) it also marks where the
 * class should be by now and says when it's behind.
 */
export function ProgressBar({ topics, week = null, compact = false }) {
  const { done, total, pct, expected, behind } = progressOf(topics, week)
  const expectedPct = expected != null && total ? Math.min(100, Math.round((expected / total) * 100)) : null
  return (
    <div className={`sv-progress${behind ? ' is-behind' : ''}`} title={`${done} of ${total} topics covered${expected != null ? ` · ${expected} planned by now` : ''}`}>
      <span className="sv-progress__track">
        <span style={{ width: `${pct}%` }} />
        {expectedPct != null && expectedPct > 0 && <i className="sv-progress__mark" style={{ left: `${expectedPct}%` }} aria-hidden="true" />}
      </span>
      <small>
        {behind && <FiAlertTriangle aria-hidden="true" />}
        {done}/{total}{compact ? '' : ' covered'}
        {behind && !compact && <> · {expected - done} behind</>}
      </small>
    </div>
  )
}

/** Circular coverage indicator for course cards. */
export function ProgressRing({ topics, week = null, size = 46 }) {
  const { done, total, pct, behind } = progressOf(topics, week)
  const r = (size - 6) / 2
  const c = 2 * Math.PI * r
  return (
    <span
      className={`sv-ring${behind ? ' is-behind' : ''}${total && done === total ? ' is-done' : ''}`}
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${done} of ${total} topics covered`}
      title={`${done} of ${total} topics covered`}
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

/**
 * Read-only syllabus content. Pass onToggle(topic) to make the "covered"
 * ticks interactive (teacher progress tracking). currentWeek highlights the
 * week the class is in and scrolls to it.
 */
export default function SyllabusView({ overview, topics = [], attachments = [], onToggle, busyTopic, currentWeek = null }) {
  const sorted = [...topics].sort((a, b) => (a.weekNumber || 0) - (b.weekNumber || 0))
  const nowRef = useRef(null)

  useEffect(() => {
    nowRef.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  }, [currentWeek])

  return (
    <div className="sv">
      {overview && <p className="sv-overview">{overview}</p>}
      {sorted.length > 0 && <ProgressBar topics={sorted} week={currentWeek} />}

      {!sorted.length ? <p className="sv-empty">No topics yet.</p> : (
        <ol className="sv-weeks">
          {sorted.map((t, i) => {
            const Tick = t.completed ? FiCheckCircle : FiCircle
            const isNow = currentWeek != null && t.weekNumber === currentWeek
            const isPast = currentWeek != null && (t.weekNumber || 0) < currentWeek
            return (
              <li
                key={t._id || i}
                ref={isNow ? nowRef : undefined}
                className={`sv-week${t.completed ? ' is-done' : ''}${isNow ? ' is-now' : ''}${isPast && !t.completed ? ' is-late' : ''}`}
                aria-current={isNow ? 'step' : undefined}
              >
                <div className="sv-week__head">
                  <span className="sv-week__num">Week {t.weekNumber || i + 1}</span>
                  {isNow && <span className="sv-week__now">This week</span>}
                  <h4>{t.topicTitle}</h4>
                  {onToggle ? (
                    <button
                      type="button"
                      className="sv-tick"
                      onClick={() => onToggle(t)}
                      disabled={busyTopic === t._id}
                      aria-pressed={!!t.completed}
                      aria-label={t.completed ? `Mark ${t.topicTitle} as not covered` : `Mark ${t.topicTitle} as covered`}
                    >
                      <Tick aria-hidden="true" /> <span>{t.completed ? 'Covered' : 'Mark covered'}</span>
                    </button>
                  ) : t.completed && <span className="sv-done"><FiCheckCircle aria-hidden="true" /> Covered</span>}
                </div>
                {t.subtopics?.length > 0 && <ul className="sv-chips">{t.subtopics.map((s) => <li key={s}>{s}</li>)}</ul>}
                {t.objectives?.length > 0 && (
                  <div className="sv-block">
                    <strong>Learners should be able to</strong>
                    <ul>{t.objectives.map((o) => <li key={o}>{o}</li>)}</ul>
                  </div>
                )}
                {t.resources?.length > 0 && (
                  <div className="sv-block">
                    <strong>Resources</strong>
                    <ul>{t.resources.map((r) => <li key={r}>{/^https?:\/\//.test(r) ? <a href={r} target="_blank" rel="noreferrer">{r}</a> : r}</li>)}</ul>
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      )}

      {attachments?.length > 0 && (
        <div className="sv-attachments">
          <strong><FiPaperclip aria-hidden="true" /> Attachments</strong>
          {attachments.map((a) => (
            <a key={a.url} href={a.url} target="_blank" rel="noreferrer">
              <span>{a.name}</span><FiExternalLink aria-hidden="true" />
            </a>
          ))}
        </div>
      )}
    </div>
  )
}
