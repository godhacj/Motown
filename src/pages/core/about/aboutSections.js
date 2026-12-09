// The About page's sections — shared by the public page and the Media admin
// editor. Keys match backend/utils/aboutProfile.js (SECTION_KEYS).
import { FiStar, FiHeart, FiBookOpen, FiUsers, FiShield, FiAward, FiCompass, FiGlobe, FiSun, FiFeather, FiTarget, FiZap } from 'react-icons/fi'

export const SECTIONS = [
  { key: 'figures',    label: 'Key figures',        nav: false },
  { key: 'welcome',    label: "Head's welcome",     nav: 'Welcome' },
  { key: 'mission',    label: 'Mission & values',   nav: 'Mission & values' },
  { key: 'history',    label: 'History timeline',   nav: 'Our story' },
  { key: 'leadership', label: 'Leadership',         nav: 'Leadership' },
  { key: 'houses',     label: 'Houses',             nav: 'Houses' },
  { key: 'anthem',     label: 'Anthem',             nav: 'Anthem' },
  { key: 'contact',    label: 'Contact & visit',    nav: 'Contact & visit' },
  { key: 'faqs',       label: 'FAQs',               nav: 'FAQs' },
]
export const SECTION_BY_KEY = Object.fromEntries(SECTIONS.map((s) => [s.key, s]))

/** Saved order + visibility, with any section missing from it added at the end. */
export function sectionOrder(saved) {
  const seen = new Set()
  const out = []
  for (const s of Array.isArray(saved) ? saved : []) {
    if (!SECTION_BY_KEY[s?.key] || seen.has(s.key)) continue
    seen.add(s.key)
    out.push({ key: s.key, visible: s.visible !== false })
  }
  for (const { key } of SECTIONS) if (!seen.has(key)) out.push({ key, visible: true })
  return out
}

export const VALUE_ICONS = {
  star: FiStar, heart: FiHeart, book: FiBookOpen, users: FiUsers, shield: FiShield, award: FiAward,
  compass: FiCompass, globe: FiGlobe, sun: FiSun, feather: FiFeather, target: FiTarget, zap: FiZap,
}

/** Does this section have anything to show? Empty sections stay off the page. */
export function hasContent(key, d) {
  switch (key) {
    case 'figures':    return (d.stats || []).length > 0
    case 'welcome':    return !!d.welcome?.message?.trim()
    case 'mission':    return !!(d.mission?.trim() || d.vision?.trim() || (d.values || []).length)
    case 'history':    return (d.history || []).length > 0
    case 'leadership': return (d.leadership || []).length > 0
    case 'houses':     return (d.houses || []).length > 0
    case 'anthem':     return (d.anthem || []).some((l) => l.trim()) || !!d.anthemAudio
    case 'contact':    return !!(d.poBox || d.phone || d.email || d.website || d.visitingHours || (d.serviceContacts || []).length)
    case 'faqs':       return (d.faqs || []).length > 0
    default:           return false
  }
}

/** 'www.x.edu.gh' → 'https://www.x.edu.gh'; anything not http(s) → null. */
export function webHref(url) {
  if (!url) return null
  const u = url.trim()
  if (/^https?:\/\//i.test(u)) return u
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(u)) return `https://${u}`
  return null
}

/** Paragraphs from text with blank lines between them. */
export const paragraphs = (text = '') => text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)

/** Anthem lines → verses (a blank line starts a new verse). */
export function verses(lines = []) {
  const out = [[]]
  lines.forEach((l) => { if (l.trim()) out[out.length - 1].push(l); else if (out[out.length - 1].length) out.push([]) })
  return out.filter((v) => v.length)
}

export const initials = (name = '') => name.replace(/^(mr|mrs|ms|miss|dr|prof|rev)\.?\s+/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
