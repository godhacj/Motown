import { Component } from 'react'
import { isChunkLoadError, reloadForNewVersion } from '../config/newVersion'

// Last-resort guard: without it, any error thrown while rendering unmounts the
// whole app and leaves a blank page. Shows a small recovery screen instead.
// If the error is a page file missing after a new deploy, it reloads once to
// get the new version (see config/newVersion.js).
export default class AppErrorBoundary extends Component {
  state = { error: null, updating: false }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('App crashed:', error, info?.componentStack)
    if (isChunkLoadError(error) && reloadForNewVersion()) this.setState({ updating: true })
  }

  render() {
    const { error, updating } = this.state
    if (!error) return this.props.children
    const title = updating ? 'Updating to the latest version…' : 'Something went wrong'
    const text = updating
      ? 'A new version of the site was just published. One moment.'
      : 'The page hit an error while loading. Reloading usually fixes it.'
    return (
      <div role="alert" style={{
        minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 24,
        fontFamily: 'system-ui, sans-serif', textAlign: 'center', color: '#0f172a', background: '#f1f5f9',
      }}>
        <div style={{ maxWidth: 360 }}>
          <h1 style={{ fontSize: 20, margin: '0 0 8px' }}>{title}</h1>
          <p style={{ margin: '0 0 20px', color: '#475569', lineHeight: 1.5 }}>{text}</p>
          {!updating && (
            <>
              <button type="button" onClick={() => window.location.reload()} style={{
                padding: '10px 20px', borderRadius: 999, border: 0, background: '#2563eb',
                color: '#fff', fontSize: 15, fontWeight: 600, cursor: 'pointer',
              }}>Reload</button>
              {/* The real error, for whoever is debugging (screenshot this). */}
              <details style={{ marginTop: 20, color: '#64748b', fontSize: 12, textAlign: 'left' }}>
                <summary style={{ cursor: 'pointer', textAlign: 'center' }}>Error details</summary>
                <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', margin: '8px 0 0' }}>
                  {String(error?.message || error).slice(0, 500)}
                </pre>
              </details>
            </>
          )}
        </div>
      </div>
    )
  }
}
