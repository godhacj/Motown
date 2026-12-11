/**
 * Settings the app keeps per account — client copy of
 * backend/utils/settingsSchema.js. Keep the two in step: the server rejects
 * any key or value that isn't listed there.
 */

const bool = (def) => ({ type: 'boolean', default: def })
const oneOf = (values, def) => ({ type: 'enum', values, default: def })

export const SETTINGS_SCHEMA = {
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

export const DEFAULT_SETTINGS = Object.fromEntries(
  Object.entries(SETTINGS_SCHEMA).map(([k, d]) => [k, d.default]),
)

export function isValidSetting(key, value) {
  const def = SETTINGS_SCHEMA[key]
  if (!def) return false
  return def.type === 'boolean' ? typeof value === 'boolean' : def.values.includes(value)
}

// Defaults overlaid with every valid stored value; anything unknown is dropped.
export function withDefaults(stored) {
  const out = { ...DEFAULT_SETTINGS }
  if (stored && typeof stored === 'object') {
    for (const key of Object.keys(SETTINGS_SCHEMA)) {
      if (isValidSetting(key, stored[key])) out[key] = stored[key]
    }
  }
  return out
}

// Only the keys that differ from the defaults (what's worth uploading).
export function changedFromDefaults(settings) {
  return Object.fromEntries(Object.entries(settings).filter(([k, v]) => DEFAULT_SETTINGS[k] !== v))
}

// Settings saved by the old, device-only Settings page used different names.
export function migrateLegacy(old) {
  if (!old || typeof old !== 'object') return {}
  const out = {}
  if (old.theme) out.theme = old.theme
  if (old.fontScale) out.fontScale = old.fontScale
  if (old.largeText === true) out.fontScale = old.fontScale === 'large' ? 'xlarge' : 'large'
  for (const k of ['highContrast', 'reducedMotion', 'focusIndicators', 'galleryAnimations']) {
    if (typeof old[k] === 'boolean') out[k] = old[k]
  }
  if (typeof old.notifyMessages === 'boolean') out.messageAlerts = old.notifyMessages
  if (typeof old.notifySound === 'boolean') out.alertSound = old.notifySound
  if (['2', '3'].includes(old.galleryColumns)) out.galleryColumns = old.galleryColumns
  if (old.allowMessages === 'staff') out.allowMessagesFrom = 'staff'
  return withDefaults(out)
}
