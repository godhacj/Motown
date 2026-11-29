// Editor state helpers shared by the Teacher Portal and Academics syllabus editors.
import { currentAcademicYear } from './syllabusMeta'

export const newKey = () => Math.random().toString(36).slice(2)
const joinLines = (a) => (Array.isArray(a) ? a.join('\n') : a || '')
export const blankTopic = (week) => ({ key: newKey(), weekNumber: week, topicTitle: '', subtopics: '', objectives: '', resources: '' })
const toEditTopic = (t) => ({ ...t, key: t._id || newKey(), subtopics: joinLines(t.subtopics), objectives: joinLines(t.objectives), resources: joinLines(t.resources) })

/** A fresh syllabus for the editor. */
export function blankSyllabus(defaults = {}) {
  return {
    subject: '', form: 'SHS 1', term: 'Term 1', academicYear: currentAcademicYear(), program: 'All',
    overview: '', fileAttachments: [], ...defaults,
    topics: (defaults.topics || [blankTopic(1)]).map((t) => (t.key ? t : toEditTopic(t))),
  }
}

/** Editor state from a saved syllabus. content: which version to edit (defaults to the doc itself). */
export function toEditable(s, content = s) {
  return {
    ...s,
    overview: content.overview || '',
    topics: (content.topics || []).map(toEditTopic),
    fileAttachments: content.fileAttachments || [],
  }
}

/** Request body content fields from editor state. Empty topics are dropped. */
export function toPayload(f, { details = true } = {}) {
  const topics = f.topics.filter((t) => t.topicTitle.trim()).map(({ key, ...rest }) => { void key; return rest })
  return {
    overview: f.overview, fileAttachments: f.fileAttachments, topics,
    ...(details ? { subject: f.subject.trim(), form: f.form, term: f.term, academicYear: f.academicYear.trim(), program: f.program } : {}),
  }
}
