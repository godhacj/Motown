import React, { useRef, useState } from 'react'
import { FiPlus, FiArrowUp, FiArrowDown, FiX, FiPaperclip, FiCopy } from 'react-icons/fi'
import uploadMedia from '../uploadMedia'
import { Button, Field, FormGrid } from '../admin/AdminKit'
import { FORMS, TERMS, PROGRAMS } from './syllabusMeta'

import { newKey, blankTopic } from './syllabusForm'

function TopicEditor({ topics, setTopics }) {
  const update = (i, k, v) => setTopics((list) => list.map((t, j) => (j === i ? { ...t, [k]: v } : t)))
  const move = (i, d) => setTopics((list) => {
    const next = [...list]; const j = i + d
    if (j < 0 || j >= next.length) return list
    ;[next[i], next[j]] = [next[j], next[i]]
    return next
  })
  const remove = (i) => setTopics((list) => list.filter((_, j) => j !== i))
  const nextWeek = (list) => (Number(list[list.length - 1]?.weekNumber) || list.length) + 1
  const add = () => setTopics((list) => [...list, blankTopic(nextWeek(list))])
  // Copy a week's resources/objectives layout into a new week below it.
  const duplicate = (i) => setTopics((list) => {
    const src = list[i]
    const copy = { ...src, _id: undefined, key: newKey(), completed: false, completedAt: undefined, weekNumber: (Number(src.weekNumber) || i + 1) + 1, topicTitle: '' }
    return [...list.slice(0, i + 1), copy, ...list.slice(i + 1)]
  })

  return (
    <div className="sv-editor">
      {topics.map((t, i) => (
        <div key={t.key} className="sv-editor__topic">
          <div className="sv-editor__row">
            <Field label="Week"><input className="ak-input" type="number" min="1" max="60" value={t.weekNumber} onChange={(e) => update(i, 'weekNumber', e.target.value)} /></Field>
            <Field label="Topic"><input className="ak-input" value={t.topicTitle} onChange={(e) => update(i, 'topicTitle', e.target.value)} placeholder="e.g. Quadratic equations" /></Field>
            <div className="sv-editor__tools">
              <Button size="sm" variant="ghost" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up"><FiArrowUp /></Button>
              <Button size="sm" variant="ghost" onClick={() => move(i, 1)} disabled={i === topics.length - 1} aria-label="Move down"><FiArrowDown /></Button>
              <Button size="sm" variant="ghost" onClick={() => duplicate(i)} aria-label="Add a week after this one with the same resources"><FiCopy /></Button>
              <Button size="sm" variant="danger-ghost" onClick={() => remove(i)} aria-label="Remove topic"><FiX /></Button>
            </div>
          </div>
          <div className="sv-editor__cols">
            <Field label="Subtopics" hint="One per line"><textarea rows={3} value={t.subtopics} onChange={(e) => update(i, 'subtopics', e.target.value)} /></Field>
            <Field label="Objectives" hint="One per line"><textarea rows={3} value={t.objectives} onChange={(e) => update(i, 'objectives', e.target.value)} /></Field>
            <Field label="Resources" hint="Books, pages or links"><textarea rows={3} value={t.resources} onChange={(e) => update(i, 'resources', e.target.value)} /></Field>
          </div>
        </div>
      ))}
      <Button variant="ghost" onClick={add}><FiPlus /> Add week</Button>
    </div>
  )
}

/**
 * The syllabus form. value/onChange hold editor state (see blankSyllabus).
 * lockDetails: subject/form/term/year/programme are read-only.
 * children render between the details and the overview (e.g. teacher picker).
 */
export default function SyllabusEditor({ value, onChange, lockDetails, notify, children }) {
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef()
  const set = (k) => (e) => onChange((f) => ({ ...f, [k]: e?.target ? e.target.value : e }))
  const setTopics = (fn) => onChange((f) => ({ ...f, topics: typeof fn === 'function' ? fn(f.topics) : fn }))

  const attach = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploading(true)
    try {
      const { url } = await uploadMedia(file, 'syllabus')
      const type = file.type === 'application/pdf' ? 'pdf' : file.type.startsWith('image/') ? 'image' : 'doc'
      onChange((f) => ({ ...f, fileAttachments: [...f.fileAttachments, { name: file.name, url, type }] }))
    } catch (err) { notify?.('error', err.message) } finally { setUploading(false) }
  }

  return (
    <>
      <FormGrid>
        <Field label="Subject"><input className="ak-input" value={value.subject} onChange={set('subject')} disabled={lockDetails} placeholder="e.g. Elective Mathematics" /></Field>
        <Field label="Form">
          <select value={value.form} onChange={set('form')} disabled={lockDetails}>{FORMS.map((x) => <option key={x}>{x}</option>)}</select>
        </Field>
        <Field label="Term">
          <select value={value.term} onChange={set('term')} disabled={lockDetails}>{TERMS.map((x) => <option key={x}>{x}</option>)}</select>
        </Field>
        <Field label="Academic year"><input className="ak-input" value={value.academicYear} onChange={set('academicYear')} disabled={lockDetails} placeholder="2026/27" /></Field>
        <Field label="Programme" hint="“All” for core subjects every programme takes">
          <select value={value.program} onChange={set('program')} disabled={lockDetails}>{PROGRAMS.map((x) => <option key={x}>{x}</option>)}</select>
        </Field>
      </FormGrid>
      {children}
      <Field label="Overview" hint="What the course covers this term and how it's assessed" wide>
        <textarea rows={3} value={value.overview} onChange={set('overview')} />
      </Field>

      <h3 className="sv-editor__heading">Weekly plan</h3>
      <TopicEditor topics={value.topics} setTopics={setTopics} />

      <div className="sv-attachments">
        <strong><FiPaperclip aria-hidden="true" /> Attachments (PDF or images)</strong>
        {value.fileAttachments.map((a, i) => (
          <div key={a.url} className="sv-attachments__row">
            <a href={a.url} target="_blank" rel="noreferrer"><span>{a.name}</span></a>
            <Button size="sm" variant="danger-ghost" aria-label={`Remove ${a.name}`} onClick={() => onChange((f) => ({ ...f, fileAttachments: f.fileAttachments.filter((_, j) => j !== i) }))}><FiX /></Button>
          </div>
        ))}
        <div><Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()} disabled={uploading}><FiPlus /> {uploading ? 'Uploading…' : 'Attach file'}</Button></div>
        <input ref={fileRef} type="file" accept="application/pdf,image/*" hidden onChange={attach} />
      </div>
    </>
  )
}
