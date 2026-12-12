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
 * Also pops up notices a student's house sends (event 'house-notice'), and
 * new announcements (event 'announcement', Settings → Announcement alerts).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { FiMessageCircle, FiX, FiHome, FiBell } from 'react-icons/fi'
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
  const [alert, setAlert] = useState(null) // { id, name, text, threadId, to }
  const timer = useRef(null)
  const stateRef = useRef({})
  stateRef.current = { settings, path: location.pathname }

  const dismiss = useCallback(() => { clearTimeout(timer.current); setAlert(null) }, [])
  const openAlert = useCallback(() => { const to = alert?.to || '/chat'; dismiss(); navigate(to) }, [alert, dismiss, navigate])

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
    // A notice from the student's house (House portal → Notices)
    const onHouseNotice = (n) => {
      const { settings: s } = stateRef.current
      const name = `${n?.houseName || 'House'} notice${n?.priority === 'urgent' ? ' · urgent' : ''}`
      const text = n?.title || 'New notice'
      let alerted = false
      if (document.visibilityState === 'hidden' && s.backgroundNotifications && 'Notification' in window && Notification.permission === 'granted') {
        try {
          const note = new Notification(name, { body: text, tag: `house-${n?._id || ''}`, icon: '/vite.svg' })
          note.onclick = () => { window.focus(); navigate('/student'); note.close() }
          alerted = true
        } catch { /* see above */ }
      } else if (s.messageAlerts) {
        clearTimeout(timer.current)
        setAlert({ id: Date.now(), name, text, to: '/student', house: true })
        timer.current = setTimeout(() => setAlert(null), SHOW_MS * 2)
        alerted = true
      }
      if (alerted && s.alertSound) playChime()
    }
    // A new announcement for this person (backend utils/announce.js)
    const onAnnouncement = (a) => {
      const { settings: s, path } = stateRef.current
      if (s.announcementAlerts === false) return
      const hidden = document.visibilityState === 'hidden'
      if (!hidden && path.startsWith('/announcement')) return  // the page updates itself
      const name = a?.private ? 'A notice for you' : a?.priority === 'high' ? 'Important announcement' : 'New announcement'
      const text = a?.title || 'New announcement'
      let alerted = false
      if (hidden && s.backgroundNotifications && 'Notification' in window && Notification.permission === 'granted') {
        try {
          const note = new Notification(`${name}: ${text}`, { body: a?.excerpt || '', tag: `announcement-${a?._id || ''}`, icon: '/vite.svg' })
          note.onclick = () => { window.focus(); navigate(a?._id ? `/announcement#${a._id}` : '/announcement'); note.close() }
          alerted = true
        } catch { /* see above */ }
      } else if (!hidden) {
        clearTimeout(timer.current)
        setAlert({ id: Date.now(), name, text, to: a?._id ? `/announcement#${a._id}` : '/announcement', kind: 'announcement', priority: a?.priority })
        timer.current = setTimeout(() => setAlert(null), a?.priority === 'high' ? SHOW_MS * 2 : SHOW_MS)
        alerted = true
      }
      if (alerted && s.alertSound) playChime()
    }
    // The Media team answered an announcement this person sent
    const onReview = (r) => {
      const { settings: s, path } = stateRef.current
      if (document.visibilityState === 'hidden' || path.startsWith('/announcement')) return  // the page says so itself
      const ok = r?.decision === 'approved'
      clearTimeout(timer.current)
      setAlert({
        id: Date.now(),
        name: ok ? 'Your announcement is published' : 'Changes requested',
        text: ok ? (r?.title || '') : `${r?.title || 'Your announcement'}${r?.note ? ` — ${r.note}` : ''}`,
        to: ok && r?._id ? `/announcement#${r._id}` : '/announcement',
        kind: 'announcement',
      })
      timer.current = setTimeout(() => setAlert(null), SHOW_MS * 2)
      if (s.alertSound) playChime()
    }
    socket.on('new-message', onMessage)
    socket.on('house-notice', onHouseNotice)
    socket.on('announcement', onAnnouncement)
    socket.on('announcement-review', onReview)
    return () => {
      socket.off('announcement-review', onReview)
      socket.off('new-message', onMessage)
      socket.off('house-notice', onHouseNotice)
      socket.off('announcement', onAnnouncement)
    }
  }, [socket, navigate])

  // Leaving for the chat page clears any alert still showing.
  useEffect(() => { if (location.pathname.startsWith('/chat') && !alert?.house && !alert?.kind) dismiss() }, [location.pathname, dismiss, alert])
  useEffect(() => () => clearTimeout(timer.current), [])

  if (!alert) return null
  return (
    <div className={`msg-alert${alert.kind ? ` is-${alert.kind}` : ''}${alert.priority === 'high' ? ' is-high' : ''}`} role="status" aria-live="polite" key={alert.id}>
      <button type="button" className="msg-alert__body" onClick={openAlert}>
        <span className="msg-alert__icon">{alert.kind === 'announcement' ? <FiBell size={18} /> : alert.house ? <FiHome size={18} /> : <FiMessageCircle size={18} />}</span>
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
