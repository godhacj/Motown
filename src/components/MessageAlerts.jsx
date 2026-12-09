/**
 * MessageAlerts — tells you about new chat messages while you're elsewhere.
 *
 * Driven by Settings → Notifications:
 *   messageAlerts           a pop-up under the top bar (tap to open Chat)
 *   alertSound              a short chime with each alert
 *   backgroundNotifications a phone/desktop notification when the app is in
 *                           the background (needs the browser's permission)
 *
 * Nothing is shown while you're on the Chat page — you can already see it.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { FiMessageCircle, FiX } from 'react-icons/fi'
import { useSocket } from '../contexts/SocketContext.jsx'
import { useSettings } from '../contexts/SettingsContext.jsx'
import { playChime } from '../config/chime'
import '../styles/components/MessageAlerts.css'

const SHOW_MS = 5000

function preview(message) {
  if (message?.text) return message.text
  const type = message?.attachments?.[0]?.type
  if (type === 'audio') return 'Voice note'
  if (type === 'image') return 'Photo'
  if (type) return 'Attachment'
  return 'New message'
}

export default function MessageAlerts() {
  const { socket } = useSocket() || {}
  const { settings } = useSettings()
  const location = useLocation()
  const navigate = useNavigate()
  const [alert, setAlert] = useState(null) // { id, name, text, threadId }
  const timer = useRef(null)
  const stateRef = useRef({})
  stateRef.current = { settings, path: location.pathname }

  const dismiss = useCallback(() => { clearTimeout(timer.current); setAlert(null) }, [])
  const openChat = useCallback(() => { dismiss(); navigate('/chat') }, [dismiss, navigate])

  useEffect(() => {
    if (!socket) return
    const onMessage = (payload) => {
      const { settings: s, path } = stateRef.current
      const hidden = document.visibilityState === 'hidden'
      if (!hidden && path.startsWith('/chat')) return
      if (payload?.message?.kind === 'system') return  // "Kofi joined" etc. — not worth a pop-up

      const name = payload?.senderName || 'New message'
      const text = preview(payload?.message)
      let alerted = false

      if (hidden && s.backgroundNotifications && 'Notification' in window && Notification.permission === 'granted') {
        try {
          const n = new Notification(name, { body: text, tag: `chat-${payload?.threadId || ''}`, icon: '/vite.svg' })
          n.onclick = () => { window.focus(); navigate('/chat'); n.close() }
          alerted = true
        } catch { /* some mobile browsers only allow notifications from a service worker */ }
      } else if (!hidden && s.messageAlerts) {
        clearTimeout(timer.current)
        setAlert({ id: Date.now(), name, text, threadId: payload?.threadId })
        timer.current = setTimeout(() => setAlert(null), SHOW_MS)
        alerted = true
      }
      if (alerted && s.alertSound) playChime()
    }
    socket.on('new-message', onMessage)
    return () => socket.off('new-message', onMessage)
  }, [socket, navigate])

  // Leaving for the chat page clears any alert still showing.
  useEffect(() => { if (location.pathname.startsWith('/chat')) dismiss() }, [location.pathname, dismiss])
  useEffect(() => () => clearTimeout(timer.current), [])

  if (!alert) return null
  return (
    <div className="msg-alert" role="status" aria-live="polite" key={alert.id}>
      <button type="button" className="msg-alert__body" onClick={openChat}>
        <span className="msg-alert__icon"><FiMessageCircle size={18} /></span>
        <span className="msg-alert__text">
          <strong>{alert.name}</strong>
          <span>{alert.text}</span>
        </span>
      </button>
      <button type="button" className="msg-alert__close" onClick={dismiss} aria-label="Dismiss">
        <FiX size={16} />
      </button>
    </div>
  )
}
