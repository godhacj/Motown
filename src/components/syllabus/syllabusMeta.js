export const TERMS = ['Term 1', 'Term 2', 'Term 3']

/** A stable hue (0–359) per subject name, so each subject keeps its colour. */
export function subjectHue(name = '') {
  let h = 0
  for (const ch of String(name).toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}
