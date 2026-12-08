/**
 * Device-side copy of the settings, and how they're applied to <html>.
 *
 * The account copy on the server is the source of truth for signed-in users;
 * this cache only makes the app open with the right look before the server
 * answers, and keeps guests' choices on this device.
 *
 * One cache per account, so on a shared computer (e.g. the school lab) the
 * next person to sign in doesn't inherit the last person's preferences.
 */
import { currentUser } from './session'
import { withDefaults, migrateLegacy } from './settingsSchema'

const GUEST_KEY = 'motownSettings.v2'
const LEGACY_KEY = 'motownSettings'

export const cacheKeyFor = (user) => (user ? `${GUEST_KEY}:${user.kind}:${user.id}` : GUEST_KEY)

function readJson(key) {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null } catch { return null }
}

// Guest settings; on first run, carries over what the old Settings page saved.
export function readGuestSettings() {
  const v2 = readJson(GUEST_KEY)
  if (v2) return withDefaults(v2)
  const legacy = readJson(LEGACY_KEY)
  return legacy ? migrateLegacy(legacy) : withDefaults(null)
}

// What to show right now: this account's cached copy, else the device's.
export function readCachedSettings(user = currentUser()) {
  if (user) {
    const cached = readJson(cacheKeyFor(user))
    if (cached) return withDefaults(cached)
  }
  return readGuestSettings()
}

export function writeCache(user, settings) {
  try { localStorage.setItem(cacheKeyFor(user), JSON.stringify(settings)) } catch { /* storage full / private mode */ }
}

// Everything CSS reacts to (see styles/SettingsConfig.css).
export function applySettingsToRoot(s) {
  const root = document.documentElement
  const attrs = {
    'data-font-scale': s.fontScale,
    'data-reduced-motion': String(s.reducedMotion),
    'data-high-contrast': String(s.highContrast),
    'data-focus-indicators': String(s.focusIndicators),
    'data-hand': s.handedness,
    'data-notch-labels': String(s.notchLabels),
    'data-data-saver': String(s.dataSaver),
    'data-gallery-animations': String(s.galleryAnimations && !s.dataSaver),
  }
  for (const [k, v] of Object.entries(attrs)) root.setAttribute(k, v)
  root.removeAttribute('data-large-text') // merged into Text size
}
