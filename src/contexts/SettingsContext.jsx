/**
 * SettingsContext — one place that owns the user's preferences.
 *
 *   const { settings, update, reset, status } = useSettings()
 *
 * Signed in: loaded from /api/settings (the account copy) and every change is
 * saved back to it, so preferences follow the person to any device.
 * Guest: kept on this device only.
 *
 * status: 'device'  — guest, saved on this device
 *         'loading' — fetching the account copy
 *         'saving'  — a change is on its way to the server
 *         'synced'  — the account copy matches what you see
 *         'offline' — couldn't reach the server; changes are kept here and
 *                     retried automatically when the connection comes back
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useTheme } from 'next-themes'
import API from '../config/api'
import { currentUser } from '../config/session'
import { DEFAULT_SETTINGS, changedFromDefaults, isValidSetting, withDefaults } from '../config/settingsSchema'
import { applySettingsToRoot, readCachedSettings, readGuestSettings, writeCache, cacheKeyFor } from '../config/settingsStore'

const SettingsContext = createContext(null)
const SAVE_DELAY_MS = 600
const userKey = (u) => (u ? `${u.kind}:${u.id}` : 'guest')

async function request(method, body) {
  const res = await fetch(`${API}/api/settings`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(data.error || `Server returned ${res.status}`), { status: res.status })
  return data
}

export function SettingsProvider({ children }) {
  const [user, setUser] = useState(currentUser)
  const [settings, setSettings] = useState(() => readCachedSettings(user))
  const [status, setStatus] = useState(user ? 'loading' : 'device')
  const [error, setError] = useState('')

  const userRef = useRef(user)
  const prevUserRef = useRef(user)     // who was signed in before the latest change
  const settingsRef = useRef(settings)
  const pendingRef = useRef({})        // changes not yet confirmed by the server
  const timerRef = useRef(null)
  settingsRef.current = settings

  // ── Who is signed in ────────────────────────────────────────────────────
  useEffect(() => {
    const sync = () => {
      const next = currentUser()
      if (userKey(next) !== userKey(userRef.current)) setUser(next)
    }
    window.addEventListener('profileChanged', sync)
    window.addEventListener('adminSessionChanged', sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener('profileChanged', sync)
      window.removeEventListener('adminSessionChanged', sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  // ── Push pending changes to the account ─────────────────────────────────
  const flush = useCallback(async () => {
    clearTimeout(timerRef.current)
    const u = userRef.current
    const batch = pendingRef.current
    if (!u || !Object.keys(batch).length) return
    pendingRef.current = {}
    setStatus('saving')
    try {
      const data = await request('PATCH', { settings: batch })
      if (userKey(userRef.current) !== userKey(u)) return // signed out meanwhile
      // Keep anything changed while this request was in flight.
      const merged = { ...withDefaults(data.settings), ...pendingRef.current }
      setSettings(merged)
      writeCache(u, merged)
      setError('')
      setStatus(Object.keys(pendingRef.current).length ? 'saving' : 'synced')
      if (Object.keys(pendingRef.current).length) timerRef.current = setTimeout(flush, SAVE_DELAY_MS)
    } catch (err) {
      pendingRef.current = { ...batch, ...pendingRef.current }
      if (err.status === 400) { // the server refused a value: drop it, keep the rest
        pendingRef.current = {}
        setError(err.message)
        setStatus('synced')
        return
      }
      setStatus(err.status === 401 ? 'device' : 'offline')
    }
  }, [])

  // ── Load the account copy whenever the signed-in user changes ───────────
  useEffect(() => {
    // Signing in from guest mode keeps the theme the guest chose: the page
    // shouldn't change colour under them, and the account takes the choice.
    // (A guest left on Auto takes the account's own theme. Reloading while
    // signed in, or switching accounts, loads the account copy as usual.)
    const fromGuest = !prevUserRef.current && !!user
    prevUserRef.current = user
    const guestTheme = readGuestSettings().theme
    const keepTheme = fromGuest && guestTheme !== DEFAULT_SETTINGS.theme ? guestTheme : null

    userRef.current = user
    pendingRef.current = keepTheme ? { theme: keepTheme } : {}
    clearTimeout(timerRef.current)
    setError('')

    if (!user) {
      setSettings(readGuestSettings())
      setStatus('device')
      return
    }

    const cached = readCachedSettings(user)
    if (keepTheme) { cached.theme = keepTheme; writeCache(user, cached) }
    setSettings(cached)
    setStatus('loading')
    let cancelled = false
    request('GET')
      .then(async (data) => {
        if (cancelled) return
        let next = withDefaults(data.settings)
        // First sign-in on the new system: carry this device's choices up to
        // the account instead of silently replacing them with defaults.
        if (!data.saved) {
          const hadAccountCache = !keepTheme && localStorage.getItem(cacheKeyFor(user)) !== null
          const carry = changedFromDefaults(hadAccountCache ? cached : readGuestSettings())
          if (Object.keys(carry).length) {
            try { next = withDefaults((await request('PATCH', { settings: carry })).settings) } catch { next = withDefaults({ ...next, ...carry }) }
          }
        }
        if (cancelled) return
        // The guest's theme wins over the account copy; save it there too.
        const themeToSave = keepTheme && next.theme !== keepTheme ? keepTheme : null
        if (keepTheme) next = { ...next, theme: keepTheme }
        pendingRef.current = themeToSave ? { theme: themeToSave } : {}
        setSettings(next)
        writeCache(user, next)
        setStatus(themeToSave ? 'saving' : 'synced')
        if (themeToSave) flush()
      })
      .catch(() => { if (!cancelled) setStatus('offline') })   // a kept theme stays pending; sent when back online
    return () => { cancelled = true }
  }, [user, flush])

  // Retry when the connection comes back.
  useEffect(() => {
    const online = () => {
      if (!userRef.current) return
      if (Object.keys(pendingRef.current).length) flush()
      else if (status === 'offline') setUser((u) => (u ? { ...u } : u)) // reload
    }
    window.addEventListener('online', online)
    return () => window.removeEventListener('online', online)
  }, [flush, status])

  // ── Changing settings ───────────────────────────────────────────────────
  const updateMany = useCallback((changes) => {
    const valid = Object.fromEntries(Object.entries(changes).filter(([k, v]) => isValidSetting(k, v)))
    if (!Object.keys(valid).length) return
    const next = { ...settingsRef.current, ...valid }
    settingsRef.current = next
    setSettings(next)
    writeCache(userRef.current, next)
    if (!userRef.current) return
    pendingRef.current = { ...pendingRef.current, ...valid }
    setStatus('saving')
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(flush, SAVE_DELAY_MS)
  }, [flush])

  const update = useCallback((key, value) => updateMany({ [key]: value }), [updateMany])

  const reset = useCallback(async () => {
    const u = userRef.current
    pendingRef.current = {}
    clearTimeout(timerRef.current)
    setSettings({ ...DEFAULT_SETTINGS })
    writeCache(u, { ...DEFAULT_SETTINGS })
    if (!u) return
    setStatus('saving')
    try { await request('DELETE'); setStatus('synced') } catch { pendingRef.current = { ...DEFAULT_SETTINGS }; setStatus('offline') }
  }, [])

  // Save anything pending before the tab goes away.
  useEffect(() => {
    const hide = () => { if (document.visibilityState === 'hidden') flush() }
    document.addEventListener('visibilitychange', hide)
    return () => document.removeEventListener('visibilitychange', hide)
  }, [flush])

  // ── Apply to the page ───────────────────────────────────────────────────
  useEffect(() => { applySettingsToRoot(settings) }, [settings])

  // Theme: the setting drives next-themes; picking a theme from the topbar
  // button updates the setting (and so the account) in turn.
  const { theme, resolvedTheme, setTheme } = useTheme()
  const requestedTheme = useRef(null)
  useEffect(() => {
    if (theme !== settings.theme) { requestedTheme.current = settings.theme; setTheme(settings.theme) }
  }, [settings.theme]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!theme) return
    if (theme === requestedTheme.current) { requestedTheme.current = null; return }
    if (requestedTheme.current === null && theme !== settingsRef.current.theme) update('theme', theme)
  }, [theme, update])

  // The phone's browser bar takes the page colour of whichever theme is showing.
  useEffect(() => {
    if (!resolvedTheme) return
    const id = requestAnimationFrame(() => {
      const bg = getComputedStyle(document.documentElement).getPropertyValue('--background-page').trim()
      if (!bg) return
      document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
        m.setAttribute('content', bg)
        m.removeAttribute('media')
      })
    })
    return () => cancelAnimationFrame(id)
  }, [resolvedTheme])

  const value = useMemo(() => ({
    settings, update, updateMany, reset, status, error,
    isAccount: !!user, accountKind: user?.kind || null,
    saveNow: flush,
  }), [settings, update, updateMany, reset, status, error, user, flush])

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}

const FALLBACK = { settings: DEFAULT_SETTINGS, update: () => {}, updateMany: () => {}, reset: () => {}, status: 'device', error: '', isAccount: false, accountKind: null, saveNow: () => {} }

export function useSettings() {
  return useContext(SettingsContext) || FALLBACK
}
