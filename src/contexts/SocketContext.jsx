import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import { io } from 'socket.io-client'
import API from '../config/api'
import { profileToken } from '../config/session'

const SocketContext = createContext(null)

function readUserId() {
  try { return JSON.parse(localStorage.getItem('signedInProfile') || '{}').id || null } catch { return null }
}
function readRole() {
  try { return JSON.parse(localStorage.getItem('signedInProfile') || '{}').role || null } catch { return null }
}

// Announcements newer than the last visit to the Announcements page count as
// unread. Before the first visit, only the last week counts.
const SEEN_KEY = (uid) => `announcementsSeenAt:${uid}`
const WEEK_MS = 7 * 24 * 3600 * 1000
function readSeenAt(uid) {
  try { return Number(localStorage.getItem(SEEN_KEY(uid))) || Date.now() - WEEK_MS } catch { return Date.now() - WEEK_MS }
}
// Announcements meant for this person (private notices come back only to their owner).
const forRole = (role) => (a) => {
  const aud = Array.isArray(a.audience) && a.audience.length ? a.audience : ['all']
  return aud.includes('all') || (role === 'student' && aud.includes('students')) || (['teacher', 'hod', 'hod_assistant'].includes(role) && aud.includes('teachers'))
}

export function SocketProvider({ children }) {
  const [socket, setSocket] = useState(null)
  const [unreadCount, setUnreadCount] = useState(0)
  const [announcementsUnread, setAnnouncementsUnread] = useState(0)
  const socketRef = useRef(null)

  const refetchAnnouncementsUnread = useCallback(() => {
    const uid = readUserId()
    if (!uid) { setAnnouncementsUnread(0); return }
    const seenAt = readSeenAt(uid)
    const role = readRole()
    fetch(`${API}/api/announcements`)
      .then(r => (r.ok ? r.json() : []))
      .then(list => setAnnouncementsUnread((Array.isArray(list) ? list : [])
        .filter(forRole(role))
        .filter(a => new Date(a.publishedAt || a.createdAt).getTime() > seenAt).length))
      .catch(() => {})
  }, [])

  // The Announcements page calls this when it's opened.
  const markAnnouncementsSeen = useCallback(() => {
    const uid = readUserId()
    if (uid) { try { localStorage.setItem(SEEN_KEY(uid), String(Date.now())) } catch { /* private mode */ } }
    setAnnouncementsUnread(0)
  }, [])

  const refetchUnreadCount = useCallback(() => {
    const uid = readUserId()
    if (!uid) { setUnreadCount(0); return }
    fetch(`${API}/api/messages/unread-count/${uid}`)
      .then(r => r.json())
      .then(data => setUnreadCount(data.total || 0))
      .catch(() => {})
  }, [])

  useEffect(() => {
    const connect = () => {
      socketRef.current?.disconnect()
      const uid = readUserId()
      if (!uid) { setSocket(null); setUnreadCount(0); setAnnouncementsUnread(0); return }

      // The server identifies the socket from this signed token.
      const s = io(API, { auth: { token: profileToken() } })
      s.on('connect', () => {
        s.emit('identify')
        refetchUnreadCount()
        refetchAnnouncementsUnread()
      })
      socketRef.current = s
      setSocket(s)
    }

    connect()
    window.addEventListener('profileChanged', connect)
    return () => {
      window.removeEventListener('profileChanged', connect)
      socketRef.current?.disconnect()
    }
  }, [refetchUnreadCount, refetchAnnouncementsUnread])

  // Any new message anywhere should refresh the total unread count
  useEffect(() => {
    if (!socket) return
    const handler = () => refetchUnreadCount()
    socket.on('new-message', handler)
    return () => socket.off('new-message', handler)
  }, [socket, refetchUnreadCount])

  // A new announcement (utils/announce.js on the server) bumps the unread count
  useEffect(() => {
    if (!socket) return
    const handler = () => refetchAnnouncementsUnread()
    socket.on('announcement', handler)
    return () => socket.off('announcement', handler)
  }, [socket, refetchAnnouncementsUnread])

  return (
    <SocketContext.Provider value={{ socket, unreadCount, refetchUnreadCount, announcementsUnread, markAnnouncementsSeen }}>
      {children}
    </SocketContext.Provider>
  )
}

export function useSocket() {
  return useContext(SocketContext)
}
