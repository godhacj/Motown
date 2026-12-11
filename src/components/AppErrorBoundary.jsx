import { Component } from 'react'

// Last-resort guard: without it, any error thrown while rendering unmounts the
// whole app and leaves a blank page. Shows a small recovery screen instead.
export default class AppErrorBoundary extends Component {
  state = { error: null }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('App crashed:', error, info?.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div role="alert" style={{
        minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 24,
        fontFamily: 'system-ui, sans-serif', textAlign: 'center', color: '#0f172a', background: '#f1f5f9',
      }}>
        <div style={{ maxWidth: 360 }}>
          <h1 style={{ fontSize: 20, margin: '0 0 8px' }}>Something went wrong</h1>
          <p style={{ margin: '0 0 20px', color: '#475569', lineHeight: 1.5 }}>
            The page hit an error while loading. Reloading usually fixes it.
          </p>
          <button type="button" onClick={() => window.location.reload()} style={{
            padding: '10px 20px', borderRadius: 999, border: 0, background: '#2563eb',
            color: '#fff', fontSize: 15, fontWeight: 600, cursor: 'pointer',
          }}>Reload</button>
        </div>
      </div>
    )
  }
}
