// Recovering from a new deploy while the site is open.
//
// Every build gives page files new names (Gallery-AbC123.js). A tab opened
// before a deploy still asks for the old names, which no longer exist, so the
// next page it opens fails to load. Reloading fetches the new index.html and
// fixes it, so do that automatically, but only once a minute so a real
// outage can't cause a reload loop.

const KEY = 'newVersionReloadAt'
let reloading = false

export function isChunkLoadError(error) {
  const msg = String(error?.message || error || '')
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported module|Expected a JavaScript.*module script|Failed to load module script|Unable to preload CSS/i.test(msg)
}

/** Reloads the page once. Returns false if it already tried in the last minute. */
export function reloadForNewVersion() {
  if (reloading) return true
  try {
    const last = Number(sessionStorage.getItem(KEY) || 0)
    if (Date.now() - last < 60_000) return false
    sessionStorage.setItem(KEY, String(Date.now()))
  } catch {
    return false // storage blocked: no loop guard, so don't auto-reload
  }
  reloading = true
  window.location.reload()
  return true
}

/** Vite fires this when a page file or its CSS can't be loaded. */
export function installNewVersionReload() {
  window.addEventListener('vite:preloadError', () => { reloadForNewVersion() })
}
