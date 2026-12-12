import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
// Global design tokens and theme variables (light/dark)
import './styles/global.css'
import './styles/scrollbar.css'
import { ThemeProvider } from 'next-themes'

import { NotchProvider } from './contexts/NotchContext.jsx'
import { AdminAuthProvider } from './contexts/AdminAuthContext.jsx'
import { SocketProvider } from './contexts/SocketContext.jsx'
import App from './App.jsx'

// ZES signature in the browser console (developers only see this).
console.log('%cZES%c  Motown — designed and built by ZES', 'font: 800 14px/1.6 sans-serif; letter-spacing: .3em; color: #FF5A1F', 'font: 12px sans-serif; color: #888')
import AppErrorBoundary from './components/AppErrorBoundary.jsx'
import { installNewVersionReload } from './config/newVersion'
import { installAuthFetch } from './config/session'
import { applySettingsToRoot, readCachedSettings } from './config/settingsStore'
import { SettingsProvider } from './contexts/SettingsContext.jsx'

// Attach the session token to every API request (see config/session.js).
installAuthFetch()

// After a new deploy, an open tab reloads itself instead of crashing.
installNewVersionReload()

// Apply the saved settings (theme is handled by next-themes) before the first
// paint so the page doesn't flash with the wrong text size or contrast.
try {
  const saved = readCachedSettings()
  applySettingsToRoot(saved)
  const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches
  document.documentElement.setAttribute('data-theme', saved.theme === 'system' ? (dark ? 'dark' : 'light') : saved.theme)
} catch { /* storage unavailable */ }

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AppErrorBoundary>
    <BrowserRouter>
      <AdminAuthProvider>
      <SocketProvider>
      <NotchProvider>
        <ThemeProvider
          attribute="data-theme"
          defaultTheme="system"
          enableSystem
          themes={["light", "dark", "ocean", "forest", "sunset"]}
        >
          <SettingsProvider>
            <App />
          </SettingsProvider>
        </ThemeProvider>
      </NotchProvider>
      </SocketProvider>
      </AdminAuthProvider>
    </BrowserRouter>
    </AppErrorBoundary>
  </StrictMode>,
)

// Auto-show minimal scrollbar while user scrolls (wheel/touch)
// Adds `show-scrollbar` class to <html> for a short duration so CSS can reveal the thumb.
;(function enableAutoShowScrollbar(){
  if (typeof window === 'undefined' || !document || !document.documentElement) return
  let scrollTimer = null
  const show = () => {
    document.documentElement.classList.add('show-scrollbar')
    if (scrollTimer) clearTimeout(scrollTimer)
    scrollTimer = setTimeout(() => {
      document.documentElement.classList.remove('show-scrollbar')
      scrollTimer = null
    }, 900)
  }
  window.addEventListener('wheel', show, { passive: true })
  window.addEventListener('touchmove', show, { passive: true })
  // Also show on keyboard navigation (PageUp/PageDown/Space/Arrow keys)
  window.addEventListener('keydown', (e) => {
    const keys = ['PageUp','PageDown','ArrowUp','ArrowDown','Home','End',' ']
    if (keys.includes(e.key)) show()
  })
})()
