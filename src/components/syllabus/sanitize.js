// Lesson notes are HTML from the Teacher Portal's rich-text editor. Only a
// small set of formatting tags and attributes survives; everything else
// (scripts, styles, event handlers, iframes, forms) is dropped.
const ALLOWED = new Set([
  'P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'SUB', 'SUP', 'MARK',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE', 'HR',
  'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TH', 'TD', 'CAPTION',
  'A', 'IMG', 'SPAN', 'DIV', 'FONT', 'FIGURE', 'FIGCAPTION',
])
const DROP_WITH_CONTENT = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'NOSCRIPT', 'TEMPLATE', 'FORM', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA', 'SVG', 'MATH', 'LINK', 'META'])
const ATTRS = { A: ['href'], IMG: ['src', 'alt'], TD: ['colspan', 'rowspan'], TH: ['colspan', 'rowspan'], OL: ['start'] }
const SAFE_URL = /^(https?:|mailto:|#|\/)/i

function clean(node) {
  for (const child of [...node.childNodes]) {
    if (child.nodeType === 3) continue // text
    if (child.nodeType !== 1) { child.remove(); continue }
    const tag = child.tagName.toUpperCase()
    if (DROP_WITH_CONTENT.has(tag)) { child.remove(); continue }
    if (!ALLOWED.has(tag)) {
      clean(child)
      child.replaceWith(...child.childNodes)
      continue
    }
    const keep = ATTRS[tag] || []
    for (const { name } of [...child.attributes]) {
      if (!keep.includes(name.toLowerCase())) child.removeAttribute(name)
    }
    for (const attr of ['href', 'src']) {
      const v = child.getAttribute(attr)
      if (v != null && !SAFE_URL.test(v.trim())) child.removeAttribute(attr)
    }
    if (tag === 'A') { child.setAttribute('target', '_blank'); child.setAttribute('rel', 'noreferrer noopener') }
    if (tag === 'IMG') child.setAttribute('loading', 'lazy')
    clean(child)
  }
}

export function sanitizeHtml(html) {
  if (!html || typeof DOMParser === 'undefined') return ''
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html')
  const root = doc.body.firstElementChild
  if (!root) return ''
  clean(root)
  return root.innerHTML
}

/** Plain-text preview of note HTML (for one-line excerpts). */
export function htmlToText(html, max = 160) {
  if (!html || typeof DOMParser === 'undefined') return ''
  // Space out block elements so paragraphs don't run together.
  const spaced = String(html).replace(/<\/?(p|div|li|h[1-6]|tr|td|th|blockquote|br)\b/gi, ' $&')
  const text = (new DOMParser().parseFromString(spaced, 'text/html').body.textContent || '').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}
