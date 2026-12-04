// Demo entries shown on the Syllabus page until Academics uploads the real
// ones (Academics → Subjects). They're marked "Placeholder" and have no file.
export const KINDS = [
  { id: 'material', label: 'Subject materials', empty: 'No materials uploaded yet' },
  { id: 'outline', label: 'Draft & outline', empty: 'No draft or outline uploaded yet' },
  { id: 'assignment', label: 'General assignments', empty: 'No general assignments yet' },
]

export function placeholderResources(subject, kind) {
  const p = (title, description, extra = {}) => ({ _id: `ph-${kind}-${title}`, placeholder: true, title, description, ...extra })
  if (kind === 'material') {
    return [
      p(`${subject} approved textbook`, 'The NaCCA-approved textbook used in class, as a PDF.'),
      p(`${subject} past questions (WASSCE)`, 'Ten years of past questions with marking schemes.'),
      p(`${subject} revision notes`, 'Summary notes for each topic, prepared by the department.'),
    ]
  }
  if (kind === 'outline') {
    return [
      p(`${subject} draft syllabus`, 'The full draft syllabus for SHS 1 to SHS 3.'),
      p(`${subject} course outline`, 'Topics per term, with suggested weeks and assessment points.'),
    ]
  }
  return [
    p(`${subject} vacation assignment`, 'To be submitted to your subject teacher on the first day of next term.', { dueDate: null }),
  ]
}
