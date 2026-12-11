/**
 * settingsSchema.js — the per-account preferences the Settings page saves.
 *
 * Every key the server will store is listed here with its default and the
 * values it may take. Anything else sent by a client is rejected, so the
 * collection can't be used as free-form storage.
 *
 * Keep in step with src/config/settingsSchema.js (the client copy).
 */

const bool = (def) => ({ type: 'boolean', default: def })
const oneOf = (values, def) => ({ type: 'enum', values, default: def })

const SETTINGS_SCHEMA = {
  // Appearance & layout
  theme:               oneOf(['system', 'light', 'dark', 'ocean', 'forest', 'sunset'], 'system'),
  compactTopbar:       bool(true),
  notchLabels:         bool(false),
  handedness:          oneOf(['right', 'left'], 'right'),
  badgeSounds:         bool(true),   // home page badge: play a note on each key press

  // Accessibility
  fontScale:           oneOf(['small', 'medium', 'large', 'xlarge'], 'medium'),
  highContrast:        bool(false),
  reducedMotion:       bool(false),
  focusIndicators:     bool(true),

  // Start pages
  studentStartSection: oneOf(['status', 'profile', 'records', 'house', 'transcript'], 'status'),
  teacherStartSection: oneOf(['last', 'assessment', 'schedule', 'lesson-notes', 'syllabus', 'media', 'profile'], 'last'),

  // Notifications
  messageAlerts:           bool(true),
  announcementAlerts:      bool(true),
  alertSound:              bool(false),
  backgroundNotifications: bool(false),

  // Chat & privacy
  enterToSend:         bool(true),
  allowMessagesFrom:   oneOf(['everyone', 'staff'], 'everyone'),

  // Library
  libraryDefaultTab:      oneOf(['browse', 'digital', 'saved', 'loans'], 'browse'),
  libraryAvailableOnly:   bool(false),
  librarySort:            oneOf(['title', 'author', 'newest'], 'title'),
  libraryDueReminderDays: oneOf([1, 2, 3, 5, 7], 3),

  // Gallery & data
  galleryColumns:      oneOf(['auto', '1', '2', '3'], 'auto'),
  galleryAnimations:   bool(true),
  dataSaver:           bool(false),
}

const DEFAULT_SETTINGS = Object.fromEntries(Object.entries(SETTINGS_SCHEMA).map(([k, d]) => [k, d.default]))

function isValid(def, value) {
  if (def.type === 'boolean') return typeof value === 'boolean'
  return def.values.includes(value)
}

/**
 * Validate a partial update. Returns { clean, errors } — clean holds only the
 * keys that passed; errors lists every key that didn't and why.
 */
function validateSettings(input) {
  const clean = {}
  const errors = []
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { clean, errors: ['settings must be an object'] }
  }
  for (const [key, value] of Object.entries(input)) {
    const def = SETTINGS_SCHEMA[key]
    if (!def) { errors.push(`Unknown setting: ${key}`); continue }
    if (!isValid(def, value)) { errors.push(`Invalid value for ${key}`); continue }
    clean[key] = value
  }
  return { clean, errors }
}

// Stored values merged over the defaults, dropping anything no longer valid
// (e.g. an option removed in a later release).
function withDefaults(stored = {}) {
  const out = { ...DEFAULT_SETTINGS }
  for (const [key, def] of Object.entries(SETTINGS_SCHEMA)) {
    if (stored[key] !== undefined && isValid(def, stored[key])) out[key] = stored[key]
  }
  return out
}

module.exports = { SETTINGS_SCHEMA, DEFAULT_SETTINGS, validateSettings, withDefaults }
