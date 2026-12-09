// About page content (SchoolProfile): the shape Media admins may save, and
// a cleaner that turns an editor's request body into exactly that shape.
// Anything not listed here is dropped; each list and text has a cap.

// Sections that can be shown, hidden and reordered (the hero is always first).
const SECTION_KEYS = ['figures', 'welcome', 'mission', 'history', 'leadership', 'houses', 'anthem', 'contact', 'faqs']
const VALUE_ICONS = ['star', 'heart', 'book', 'users', 'shield', 'award', 'compass', 'globe', 'sun', 'feather', 'target', 'zap']

class AboutError extends Error {
  constructor(message) { super(message); this.name = 'ValidationError' }
}

const str = (v, max, label) => {
  if (v == null) return ''
  if (typeof v !== 'string' && typeof v !== 'number') throw new AboutError(`${label} must be text`)
  const s = String(v).trim()
  if (s.length > max) throw new AboutError(`${label} must be ${max} characters or fewer`)
  return s
}

// Uploaded files (/media/… or https://…) only: never javascript: or data: URLs.
const fileUrl = (v, label) => {
  const s = str(v, 500, label)
  if (s && !/^(\/media\/|https:\/\/)/i.test(s)) throw new AboutError(`${label} must be an uploaded file`)
  return s
}

// A web address: http(s)://… or a bare domain like www.school.edu.gh
const webUrl = (v, label) => {
  const s = str(v, 300, label)
  if (s && !/^(https?:\/\/[^\s]+|[\w-]+(\.[\w-]+)+(\/\S*)?)$/i.test(s)) throw new AboutError(`${label} must be a web address`)
  return s
}

const email = (v, label) => {
  const s = str(v, 120, label)
  if (s && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw new AboutError(`${label} must be an email address`)
  return s
}

const color = (v, label) => {
  const s = str(v, 7, label)
  if (s && !/^#[0-9a-f]{6}$/i.test(s)) throw new AboutError(`${label} must be a colour like #1a56a4`)
  return s.toLowerCase()
}

const list = (v, max, label, each) => {
  if (v == null) return []
  if (!Array.isArray(v)) throw new AboutError(`${label} must be a list`)
  if (v.length > max) throw new AboutError(`Up to ${max} ${label.toLowerCase()}`)
  return v.map((item, i) => {
    if (!item || typeof item !== 'object') throw new AboutError(`${label} ${i + 1} is not valid`)
    return each(item, `${label.replace(/s$/, '')} ${i + 1}:`)
  })
}

const need = (value, label) => {
  if (!value) throw new AboutError(`${label} is required`)
  return value
}

function cleanSections(v) {
  const given = Array.isArray(v) ? v : []
  const seen = new Set()
  const out = []
  for (const s of given) {
    if (!s || !SECTION_KEYS.includes(s.key) || seen.has(s.key)) continue
    seen.add(s.key)
    out.push({ key: s.key, visible: s.visible !== false })
  }
  // Sections the editor didn't send keep going, at the end, shown.
  for (const key of SECTION_KEYS) if (!seen.has(key)) out.push({ key, visible: true })
  return out
}

/** Request body → the stored About content. Throws a ValidationError (400). */
function cleanAbout(b = {}) {
  if (!b || typeof b !== 'object') throw new AboutError('Nothing to save')
  const founded = b.founded === '' || b.founded == null ? null : Number(b.founded)
  if (founded != null && (!Number.isInteger(founded) || founded < 1000 || founded > 2100)) throw new AboutError('Founded must be a year')

  const anthem = b.anthem == null ? [] : Array.isArray(b.anthem) ? b.anthem : String(b.anthem).split('\n')
  if (anthem.length > 200) throw new AboutError('The anthem can have up to 200 lines')

  const welcome = b.welcome || {}
  const social = b.socialMedia || {}

  return {
    // Hero
    schoolName:   need(str(b.schoolName, 120, 'School name'), 'School name'),
    tagline:      str(b.tagline, 160, 'Tagline'),
    motto:        str(b.motto, 120, 'Motto'),
    mottoMeaning: str(b.mottoMeaning, 200, 'Motto meaning'),
    intro:        str(b.intro, 1500, 'Introduction'),
    founded,
    type:         str(b.type, 80, 'School type'),
    location:     str(b.location, 120, 'Location'),
    coverImage:   fileUrl(b.coverImage, 'Cover photo'),
    logo:         fileUrl(b.logo, 'Crest'),

    // Key figures
    stats: list(b.stats, 6, 'Figures', (s, l) => ({
      value: need(str(s.value, 20, `${l} number`), `${l} number`),
      label: need(str(s.label, 40, `${l} label`), `${l} label`),
    })),

    // Head's welcome + leadership
    welcome: {
      title:   str(welcome.title, 120, 'Welcome title'),
      message: str(welcome.message, 5000, 'Welcome message'),
      name:    str(welcome.name, 120, "Head's name"),
      role:    str(welcome.role, 120, "Head's role"),
      photo:   fileUrl(welcome.photo, "Head's photo"),
    },
    headmaster: str(b.headmaster ?? welcome.name, 120, 'Headmaster'),
    leadership: list(b.leadership, 40, 'Leaders', (p, l) => ({
      name:  need(str(p.name, 120, `${l} name`), `${l} name`),
      role:  str(p.role, 120, `${l} role`),
      photo: fileUrl(p.photo, `${l} photo`),
    })),

    // Vision, mission & values
    mission: str(b.mission, 1500, 'Mission'),
    vision:  str(b.vision, 1500, 'Vision'),
    values: list(b.values, 12, 'Values', (v, l) => ({
      icon:  VALUE_ICONS.includes(v.icon) ? v.icon : 'star',
      title: need(str(v.title, 60, `${l} title`), `${l} title`),
      text:  str(v.text, 400, `${l} text`),
    })),

    // History
    history: list(b.history, 60, 'Milestones', (h, l) => ({
      year:  need(str(h.year, 12, `${l} year`), `${l} year`),
      title: need(str(h.title, 150, `${l} title`), `${l} title`),
      text:  str(h.text, 1000, `${l} text`),
      image: fileUrl(h.image, `${l} photo`),
    })),

    // Houses + anthem
    houses: list(b.houses, 40, 'Houses', (h, l) => ({
      name:        need(str(h.name, 60, `${l} name`), `${l} name`),
      color:       color(h.color, `${l} colour`) || '#64748b',
      motto:       str(h.motto, 120, `${l} motto`),
      houseMaster: str(h.houseMaster, 120, `${l} house master`),
    })),
    anthemTitle:   str(b.anthemTitle, 120, 'Anthem title'),
    anthem:        anthem.map((line, i) => str(line, 200, `Anthem line ${i + 1}`)),
    anthemAudio:   fileUrl(b.anthemAudio, 'Anthem recording'),
    anthemCredits: str(b.anthemCredits, 200, 'Anthem credits'),

    // Contact & visit
    poBox:         str(b.poBox, 200, 'Address'),
    phone:         str(b.phone, 40, 'Phone'),
    email:         email(b.email, 'Email'),
    website:       webUrl(b.website, 'Website'),
    visitingHours: str(b.visitingHours, 200, 'Visiting hours'),
    mapPlace:      str(b.mapPlace, 100, 'Map place'),
    serviceContacts: list(b.serviceContacts, 20, 'Offices', (s, l) => ({
      service: need(str(s.service, 80, `${l} name`), `${l} name`),
      phone:   str(s.phone, 40, `${l} phone`),
      email:   email(s.email, `${l} email`),
      hours:   str(s.hours, 120, `${l} hours`),
    })),
    socialMedia: Object.fromEntries(['facebook', 'instagram', 'twitter', 'youtube', 'linkedin', 'tiktok']
      .map((k) => [k, webUrl(social[k], `${k[0].toUpperCase()}${k.slice(1)} link`)])),

    // FAQs
    faqs: list(b.faqs, 80, 'Questions', (f, l) => ({
      category: str(f.category, 40, `${l} topic`),
      question: need(str(f.question, 300, `${l} question`), `${l} question`),
      answer:   need(str(f.answer, 3000, `${l} answer`), `${l} answer`),
    })),

    sections: cleanSections(b.sections),
  }
}

module.exports = { cleanAbout, SECTION_KEYS, VALUE_ICONS }
