import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react'
import { useOutletContext } from 'react-router-dom'
import {
  FiInbox, FiUsers, FiRadio,
  FiSend, FiPaperclip, FiSmile, FiMoreVertical,
  FiPhone, FiVideo,
  FiUserPlus, FiLock, FiChevronDown, FiCheck,
  FiEdit3, FiAlertCircle, FiX, FiPlus,
  FiArrowLeft,
} from 'react-icons/fi'
import { Icons } from '../../assets/icons'
import '../../styles/advanced/Chat.css'
import API from '../../config/api'
import MessageList from '../../components/chat/MessageList'
import MessageComposer from '../../components/chat/MessageComposer'
import AttachmentLightbox from '../../components/chat/AttachmentLightbox'
import CreateGroupDialog from '../../components/chat/CreateGroupDialog'
import ReportPanel from '../../components/chat/ReportPanel'
import { fmtListTime, previewOf, resolveMediaUrl } from '../../components/chat/format'
import LiveConference from '../../components/chat/LiveConference'
import { profileToken, adminToken } from '../../config/session'
import { useSocket } from '../../contexts/SocketContext.jsx'

function currentUserId() {
  try {
    const p = JSON.parse(localStorage.getItem('signedInProfile') || '{}')
    return p.userId || p.id || null
  } catch { return null }
}

/* ─────────────────────────────────────────────
   HELPERS
───────────────────────────────────────────── */

// Voice and video calls in a conversation aren't built yet: the Topbar tray
// shows them and says "Coming soon" when tapped (Live Conference covers group calls).
const CALL_ACTIONS = [
  { icon: <FiPhone size={16} />, label: 'Voice call (coming soon)', disabled: true },
  { icon: <FiVideo size={16} />, label: 'Video call (coming soon)', disabled: true },
]
function Avatar({ initials, src, size = 40, online = false, color }) {
  const bg = color || 'var(--color-accent)'
  // A picture that fails to load (deleted, offline) falls back to initials.
  const [failed, setFailed] = useState(null)
  return (
    <div className="ch-avatar-wrap" style={{ width: size, height: size, flexShrink: 0 }}>
      {src && failed !== src
        ? <img src={src} alt="" className="ch-avatar" style={{ width: size, height: size }} onError={() => setFailed(src)} />
        : (
          <div className="ch-avatar ch-avatar--init" style={{ width: size, height: size, background: bg, fontSize: size * 0.34 }}>
            {initials}
          </div>
        )
      }
      {online && <span className="ch-avatar-dot" />}
    </div>
  )
}

const photoUrl = (p) => (p ? (p.startsWith('/media/') ? `${API}${p}` : p) : null)

const GROUP_COLORS = { class: '#2563eb', club: '#10b981', prefect: '#f59e0b' }

/* ─────────────────────────────────────────────
   NEW CHAT DIALOG — pick a recipient by ID
───────────────────────────────────────────── */
function NewChatDialog({ onClose, onCreated }) {
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [busy,  setBusy]  = useState(false)
  const inputRef = useRef(null)

  useEffect(() => { inputRef.current?.focus() }, [])

  useEffect(() => {
    const handler = e => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [onClose])

  const submit = e => {
    e.preventDefault()
    const recipientId = query.trim()
    if (!recipientId) return
    setBusy(true)
    setError('')
    fetch(`${API}/api/messages/direct`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: currentUserId(), recipientId }),
    })
      .then(async r => {
        const data = await r.json()
        if (!r.ok) throw new Error(data.error || 'Could not start conversation')
        onCreated(data)
      })
      .catch(err => { setError(err.message); setBusy(false) })
  }

  return (
    <div className="ch-modal-backdrop" onClick={onClose}>
      <div className="ch-modal" onClick={e => e.stopPropagation()} role="dialog" aria-label="New message">
        <div className="ch-modal-head">
          <span>New Message</span>
          <button className="ch-icon-btn" onClick={onClose} aria-label="Close"><FiX size={16} /></button>
        </div>
        <form className="ch-modal-body" onSubmit={submit}>
          <label className="ch-modal-label" htmlFor="ch-recipient">Student or Teacher ID</label>
          <input
            id="ch-recipient"
            ref={inputRef}
            className={`ch-modal-input${error ? ' ch-modal-input--error' : ''}`}
            placeholder="e.g. ACH-S-014 or ACH-T-003"
            value={query}
            onChange={e => { setQuery(e.target.value); setError('') }}
            disabled={busy}
          />
          {error && <span className="ch-modal-err"><FiAlertCircle size={12} /> {error}</span>}
          <button type="submit" className="ch-modal-submit" disabled={busy || !query.trim()}>
            {busy ? 'Starting…' : 'Start Conversation'}
          </button>
        </form>
      </div>
    </div>
  )
}

/* ─────────────────────────────────────────────
   SHARED CONVERSATION STATE
───────────────────────────────────────────── */

/* A peer stops "typing" on its own after this long, so a dropped connection
   can't leave the indicator stuck on screen. */
const TYPING_EXPIRY_MS = 6000

function usePeerTyping(socket) {
  const [typers, setTypers] = useState([])   // [{ threadId, userId, name, at }]

  useEffect(() => {
    if (!socket) return
    const handler = ({ threadId, userId, name, isTyping }) => {
      setTypers(prev => {
        const rest = prev.filter(t => !(t.threadId === threadId && t.userId === userId))
        return isTyping ? [...rest, { threadId, userId, name, at: Date.now() }] : rest
      })
    }
    socket.on('peer-typing', handler)
    return () => socket.off('peer-typing', handler)
  }, [socket])

  useEffect(() => {
    if (!typers.length) return
    const id = setInterval(
      () => setTypers(prev => prev.filter(t => Date.now() - t.at < TYPING_EXPIRY_MS)),
      1000,
    )
    return () => clearInterval(id)
  }, [typers.length])

  return useCallback(
    threadId => typers.filter(t => t.threadId === threadId).map(t => t.name || 'Someone'),
    [typers],
  )
}

/* Flip the tick state on messages this user sent in one thread. `delivered`
   must never downgrade a message that is already `read`. */
function applyReceipt(threads, threadId, status) {
  return threads.map(t => t.id !== threadId ? t : {
    ...t,
    messages: t.messages.map(m => {
      if (m.from !== 'me' || m.status === 'pending' || m.status === 'failed') return m
      if (status !== 'read') return m.status === 'read' ? m : { ...m, status: 'delivered' }
      if (m.status === 'read') return m

      // Group messages track how many of the other participants have read
      // this one; a read event marks the whole thread read for that reader
      // (see the /read route), so every message's count moves in lockstep —
      // safe to bump by one here rather than refetch the full thread.
      const hasCount = typeof m.totalRecipients === 'number'
      const readCount = hasCount ? Math.min((m.readCount ?? 0) + 1, m.totalRecipients) : undefined
      const allRead = !hasCount || readCount >= m.totalRecipients
      return { ...m, ...(hasCount ? { readCount } : {}), status: allRead ? 'read' : m.status }
    }),
  })
}

/* POST a message body to a thread. Shared by the initial send and by retrying
   a failed one — a retry is just the same request fired again with the same
   text/attachments/replyTo the optimistic bubble already carries. */
function postMessage(threadId, body) {
  return fetch(`${API}/api/messages/${threadId}/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then(r => r.ok ? r.json() : Promise.reject(new Error('send failed')))
}

/* Subscribe a pane's thread state to delivery/read receipts for its own kind
   of thread ('direct' or 'group'). */
function useReceipts(socket, kind, setThreads) {
  useEffect(() => {
    if (!socket) return
    const onRead      = ({ threadId, type }) => { if (type === kind) setThreads(prev => applyReceipt(prev, threadId, 'read')) }
    const onDelivered = ({ threadId, type }) => { if (type === kind) setThreads(prev => applyReceipt(prev, threadId, 'delivered')) }
    socket.on('messages-read', onRead)
    socket.on('messages-delivered', onDelivered)
    return () => {
      socket.off('messages-read', onRead)
      socket.off('messages-delivered', onDelivered)
    }
  }, [socket, kind, setThreads])
}

/* Editing your own messages (WhatsApp-style, 15 minutes). Shared by the
   inbox and groups panes: `editing` is the message being edited, and edits
   from the server (yours on another device, or the other people's) are
   applied live. lastMsgOf(message) builds the thread-list preview. */
function useMessageEditing({ socket, kind, setThreads, activeId, userId, lastMsgOf }) {
  const [editing, setEditing] = useState(null) // { id, threadId, text, hasAttachment }
  const lastMsgRef = useRef(lastMsgOf)
  useEffect(() => { lastMsgRef.current = lastMsgOf }, [lastMsgOf])

  const applyEdit = useCallback((threadId, messageId, text, editedAt) => {
    setThreads(prev => prev.map(t => {
      if (t.id !== threadId) return t
      const messages = t.messages.map(m => String(m.id) === String(messageId) ? { ...m, text, edited: true, editedAt } : m)
      const last = messages[messages.length - 1]
      return { ...t, messages, ...(String(last?.id) === String(messageId) ? { lastMsg: lastMsgRef.current(last) } : {}) }
    }))
  }, [setThreads])

  useEffect(() => {
    if (!socket) return
    const onEdited = ({ threadId, type, messageId, text, editedAt }) => {
      if (type === kind) applyEdit(threadId, messageId, text, editedAt)
    }
    socket.on('message-edited', onEdited)
    return () => socket.off('message-edited', onEdited)
  }, [socket, kind, applyEdit])

  // Switching conversation drops an unfinished edit.
  useEffect(() => { setEditing(null) }, [activeId])

  const startEdit = useCallback((message) => {
    setEditing({ id: message.id, threadId: activeId, text: message.text || '', hasAttachment: !!message.attachments?.length })
  }, [activeId])
  const cancelEdit = useCallback(() => setEditing(null), [])

  const saveEdit = useCallback(async (text) => {
    if (!editing) return
    const res = await fetch(`${API}/api/messages/${editing.threadId}/messages/${editing.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ senderId: userId, text }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || 'Could not save your edit.')
    applyEdit(editing.threadId, editing.id, data.text ?? text, data.editedAt || new Date().toISOString())
    setEditing(null)
  }, [editing, userId, applyEdit])

  return { editing, startEdit, cancelEdit, saveEdit }
}

const inboxPreview = m => previewOf(m)
const groupPreview = m => (m.kind === 'system' ? previewOf(m) : `${m.from === 'me' ? 'You' : m.name}: ${previewOf(m)}`)

/* ─────────────────────────────────────────────
   PART 1 — INBOX
───────────────────────────────────────────── */
function PartInbox({ setSearchConfig, setConversationActions, onOpenGroup }) {
  const userId = currentUserId()
  const { socket, refetchUnreadCount } = useSocket() || {}
  const [activeId, setActiveId] = useState(null)
  const [threads, setThreads] = useState([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [showNewChat, setShowNewChat] = useState(false)
  const [mobileView, setMobileView] = useState('list')
  const [replyTo, setReplyTo] = useState(null)
  const [lightbox, setLightbox] = useState(null)
  const activeIdRef = useRef(activeId)

  useEffect(() => { activeIdRef.current = activeId }, [activeId])
  useEffect(() => { setReplyTo(null) }, [activeId])

  useEffect(() => {
    if (!userId) { setLoading(false); return }
    fetch(`${API}/api/messages/inbox/${userId}`)
      .then(r => r.json())
      .then(json => { setThreads(json); setActiveId(json[0]?.id ?? null); setLoading(false) })
      .catch(() => setLoading(false))
  }, [userId])

  const threadsRef = useRef(threads)
  useEffect(() => { threadsRef.current = threads }, [threads])
  // Reload the list (keeping the open conversation) — for a message that
  // arrives in a chat we haven't loaded yet.
  const reloadThreads = useCallback(() => {
    if (!userId) return
    fetch(`${API}/api/messages/inbox/${userId}`)
      .then(r => r.json())
      .then(json => { if (Array.isArray(json)) setThreads(json) })
      .catch(() => {})
  }, [userId])

  const active = threads.find(t => t.id === activeId)
  const activePhoto = photoUrl(active?.photo)
  const typingNamesFor = usePeerTyping(socket)
  useReceipts(socket, 'direct', setThreads)
  const { editing, startEdit, cancelEdit, saveEdit } = useMessageEditing({
    socket, kind: 'direct', setThreads, activeId, userId, lastMsgOf: inboxPreview,
  })
  useEffect(() => { if (editing) setReplyTo(null) }, [editing])

  // Group invite cards: keep their Join/Declined/Accepted state in sync.
  const setInviteStatus = useCallback((groupId, status, threadIds) => {
    setThreads(prev => prev.map(t => (threadIds && !threadIds.includes(t.id)) ? t : {
      ...t,
      messages: t.messages.map(m => m.kind === 'invite' && m.invite?.groupId === groupId ? { ...m, invite: { ...m.invite, status } } : m),
    }))
  }, [])
  useEffect(() => {
    if (!socket) return
    const onUpdated = ({ groupId, status, threadIds }) => setInviteStatus(groupId, status, threadIds)
    socket.on('invite-updated', onUpdated)
    return () => socket.off('invite-updated', onUpdated)
  }, [socket, setInviteStatus])

  const respondToInvite = useCallback(async (message, accept) => {
    const groupId = message.invite?.groupId
    const res = await fetch(`${API}/api/messages/groups/${groupId}/invite-response`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, accept }),
    })
    const data = await res.json().catch(() => ({}))
    if (data.status) setInviteStatus(groupId, data.status)
    if (!res.ok) throw new Error(data.error || 'Could not respond to the invite')
  }, [userId, setInviteStatus])

  // Live-append incoming direct messages; keep unread counts in sync
  useEffect(() => {
    if (!socket) return
    const handler = ({ threadId, type, message }) => {
      if (type !== 'direct') return
      const isActive = threadId === activeIdRef.current
      // A chat we don't have yet (e.g. a group invite from someone new):
      // reload the list so it shows up.
      if (!threadsRef.current.some(t => t.id === threadId)) { reloadThreads(); return }
      setThreads(prev => {
        return prev.map(t => t.id !== threadId ? t : {
          ...t,
          lastMsg: previewOf(message),
          time: message.time,
          unread: isActive ? t.unread : t.unread + 1,
          messages: [...t.messages, message],
        })
      })
      if (isActive && userId) {
        fetch(`${API}/api/messages/${threadId}/read`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId }),
        }).then(() => refetchUnreadCount?.()).catch(() => {})
      }
    }
    socket.on('new-message', handler)
    return () => socket.off('new-message', handler)
  }, [socket, userId, refetchUnreadCount, reloadThreads])

  // Mark the selected thread as read
  useEffect(() => {
    if (!activeId || !userId) return
    fetch(`${API}/api/messages/${activeId}/read`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    }).then(() => refetchUnreadCount?.()).catch(() => {})
  }, [activeId, userId, refetchUnreadCount])

  // Mobile list/conversation navigation
  const enterConversation = () => {
    setMobileView('conversation')
    window.history.pushState(null, '', window.location.href)
  }
  const returnToList = useCallback(() => setMobileView('list'), [])

  useEffect(() => {
    const handler = e => { if (e.key === 'Escape' && mobileView === 'conversation') returnToList() }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [mobileView, returnToList])

  useEffect(() => {
    if (mobileView !== 'conversation') return
    const onPopState = () => returnToList()
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [mobileView, returnToList])

  // Wire the Topbar's search input to filter this thread list
  useEffect(() => {
    setSearchConfig?.({ visible: true, placeholder: 'Search messages…', handler: q => setSearchQuery(q.toLowerCase()) })
  }, [setSearchConfig])

  // Surface call/video/more actions in the Topbar tray while a conversation is open
  useEffect(() => {
    if (!active) { setConversationActions?.(null); return }
    setConversationActions?.([
      ...CALL_ACTIONS,
      { icon: <FiMoreVertical size={16} />, label: 'More options', onClick: () => {} },
    ])
    return () => setConversationActions?.(null)
  }, [active, setConversationActions])

  const filteredThreads = threads.filter(t => t.name.toLowerCase().includes(searchQuery))

  const emitTyping = useCallback(isTyping => {
    if (activeIdRef.current) socket?.emit('typing', { threadId: activeIdRef.current, isTyping })
  }, [socket])

  // Shared by a fresh send and a retry: builds the request body, applies the
  // optimistic/settled/failed state transitions to whichever thread holds
  // tempId. A retry passes the same tempId back in so it updates the
  // existing bubble in place instead of appending a second one.
  const sendToThread = useCallback((threadId, tempId, { text, attachments, replyTo: quoted }) => {
    postMessage(threadId, {
      senderId: userId, text, attachments,
      replyTo: quoted ? { id: quoted.id, name: quoted.name, text: quoted.text, type: quoted.type } : null,
    })
      // Swap the optimistic bubble for the stored one: it carries the real id
      // (needed to reply to it) and the server's tick state.
      .then(saved => setThreads(prev => prev.map(t => t.id !== threadId ? t : {
        ...t,
        messages: t.messages.map(m => m.id === tempId ? { ...saved, status: saved.status || 'sent' } : m),
      })))
      .catch(() => setThreads(prev => prev.map(t => t.id !== threadId ? t : {
        ...t,
        messages: t.messages.map(m => m.id === tempId ? { ...m, status: 'failed' } : m),
      })))
  }, [userId])

  const send = useCallback(({ text, attachments, replyTo: quoted }) => {
    if (!activeIdRef.current) return
    const threadId = activeIdRef.current
    const tempId = `local-${Date.now()}`
    const now = new Date().toISOString()
    const optimistic = {
      id: tempId, from: 'me', text, time: now, date: now,
      attachments, replyTo: quoted || null, status: 'pending',
    }

    setThreads(prev => prev.map(t => t.id !== threadId ? t : {
      ...t, lastMsg: previewOf(optimistic), time: now, messages: [...t.messages, optimistic],
    }))

    sendToThread(threadId, tempId, { text, attachments, replyTo: quoted })
  }, [sendToThread])

  // Re-send a message that previously failed. It still has its original
  // text/attachments/replyTo from the optimistic bubble — just flip it back
  // to pending and fire the same request again.
  const retry = useCallback((message) => {
    const threadId = threads.find(t => t.messages.some(m => m.id === message.id))?.id
    if (!threadId) return
    setThreads(prev => prev.map(t => t.id !== threadId ? t : {
      ...t,
      messages: t.messages.map(m => m.id === message.id ? { ...m, status: 'pending' } : m),
    }))
    sendToThread(threadId, message.id, { text: message.text, attachments: message.attachments, replyTo: message.replyTo })
  }, [threads, sendToThread])

  const handleCreated = thread => {
    setThreads(prev => prev.some(t => t.id === thread.id) ? prev : [thread, ...prev])
    setActiveId(thread.id)
    setShowNewChat(false)
    enterConversation()
  }

  if (loading) return <div className="ch-split"><p className="ch-empty">Loading messages…</p></div>

  return (
    <div className="ch-split" data-mobile-view={mobileView}>
      {/* Thread list — the header stays put, only the threads scroll */}
      <div className="ch-list">
        <div className="ch-list-head">
          <button className="ch-new-btn" onClick={() => setShowNewChat(true)}><FiPlus size={14} /> New Message</button>
        </div>
        <div className="ch-list-scroll">
          {filteredThreads.length === 0 ? (
            <p className="ch-empty">No messages yet.</p>
          ) : filteredThreads.map(t => (
            <button
              key={t.id}
              className={`ch-thread${activeId === t.id ? ' ch-thread--active' : ''}`}
              onClick={() => { setActiveId(t.id); enterConversation() }}
            >
              <Avatar initials={t.initials} src={photoUrl(t.photo)} online={t.online} />
              <div className="ch-thread-body">
                <div className="ch-thread-top">
                  <span className="ch-thread-name">{t.name}</span>
                  <span className="ch-thread-time">{fmtListTime(t.time)}</span>
                </div>
                <div className="ch-thread-bottom">
                  <span className="ch-thread-preview">
                    {typingNamesFor(t.id).length ? <em className="ch-thread-typing">typing…</em> : t.lastMsg}
                  </span>
                  {t.unread > 0 && <span className="ch-badge">{t.unread}</span>}
                </div>
                <span className="ch-thread-role">{t.role}</span>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Conversation */}
      {!active ? (
        <div className="ch-convo ch-convo--empty">
          <p className="ch-empty">Select or start a conversation.</p>
        </div>
      ) : (
        <div className="ch-convo">
          {/* Who this conversation is with — and, on phones, the way back to the list */}
          <div className="ch-convo-head ch-group-head">
            <button className="ch-back-btn" onClick={returnToList} aria-label="Back to conversations">
              <FiArrowLeft size={18} />
            </button>
            <Avatar initials={active.initials} src={activePhoto} online={active.online} size={38} />
            <div className="ch-convo-head-info">
              <span className="ch-convo-name">{active.name}</span>
              <span className="ch-convo-sub">
                {typingNamesFor(active.id).length
                  ? <em className="ch-thread-typing">typing…</em>
                  : <>{active.online && <span className="ch-online-text">Online</span>}{active.online && active.role ? ' · ' : ''}{active.role}</>}
              </span>
            </div>
          </div>

          <MessageList
            messages={active.messages}
            renderAvatar={() => <Avatar initials={active.initials} src={activePhoto} size={28} />}
            typingNames={typingNamesFor(active.id)}
            onReply={m => { cancelEdit(); setReplyTo(m) }}
            onOpenImage={setLightbox}
            onRetry={retry}
            onInviteRespond={respondToInvite}
            onOpenGroup={onOpenGroup}
            onEdit={startEdit}
            editingId={editing?.id}
          />

          <MessageComposer
            threadId={active.id}
            editing={editing}
            onCancelEdit={cancelEdit}
            onSaveEdit={saveEdit}
            placeholder="Type a message…"
            replyTo={replyTo}
            onCancelReply={() => setReplyTo(null)}
            onSend={send}
            onTyping={emitTyping}
          />

          {lightbox && <AttachmentLightbox attachment={lightbox} onClose={() => setLightbox(null)} />}
        </div>
      )}

      {showNewChat && <NewChatDialog onClose={() => setShowNewChat(false)} onCreated={handleCreated} />}
    </div>
  )
}

/* ─────────────────────────────────────────────
   PART 2 — GROUPS
───────────────────────────────────────────── */
function PartGroups({ setSearchConfig, setConversationActions, openGroupId, onOpenedGroup }) {
  const userId = currentUserId()
  const { socket, refetchUnreadCount } = useSocket() || {}
  const [activeId, setActiveId] = useState(null)
  const [groups, setGroups] = useState([])
  const [loading, setLoading] = useState(true)
  const [myName, setMyName] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [mobileView, setMobileView] = useState('list')
  const [replyTo, setReplyTo] = useState(null)
  const [lightbox, setLightbox] = useState(null)
  const [groupDialog, setGroupDialog] = useState(null) // null | 'create' | 'add'
  const activeIdRef = useRef(activeId)

  useEffect(() => { activeIdRef.current = activeId }, [activeId])
  useEffect(() => { setReplyTo(null) }, [activeId])

  // Put a group at the top of the list (new, or updated by the server).
  const upsertGroup = useCallback(group => {
    setGroups(prev => [group, ...prev.filter(g => g.id !== group.id)])
  }, [])

  // Added to a group, or joined one from an invite on another screen/device.
  useEffect(() => {
    if (!socket) return
    const onAdded = ({ group }) => { if (group?.id) upsertGroup(group) }
    const onUpdated = ({ groupId, members }) => setGroups(prev => prev.map(g => g.id === groupId ? { ...g, members } : g))
    socket.on('group-added', onAdded)
    socket.on('group-updated', onUpdated)
    return () => { socket.off('group-added', onAdded); socket.off('group-updated', onUpdated) }
  }, [socket, upsertGroup])

  useEffect(() => {
    try {
      const p = JSON.parse(localStorage.getItem('signedInProfile') || '{}')
      setMyName(p.name || '')
    } catch { /* ignore */ }
    if (!userId) { setLoading(false); return }
    fetch(`${API}/api/messages/groups/${userId}`)
      .then(r => r.json())
      .then(json => { setGroups(json); setActiveId(json[0]?.id ?? null); setLoading(false) })
      .catch(() => setLoading(false))
  }, [userId])

  // Opened from "Open group" on an invite card in the inbox.
  useEffect(() => {
    if (!openGroupId || loading || !groups.some(g => g.id === openGroupId)) return
    setActiveId(openGroupId)
    setMobileView('conversation')
    onOpenedGroup?.()
  }, [openGroupId, loading, groups, onOpenedGroup])

  const active = groups.find(g => g.id === activeId)
  const typingNamesFor = usePeerTyping(socket)
  useReceipts(socket, 'group', setGroups)
  const { editing, startEdit, cancelEdit, saveEdit } = useMessageEditing({
    socket, kind: 'group', setThreads: setGroups, activeId, userId, lastMsgOf: groupPreview,
  })
  useEffect(() => { if (editing) setReplyTo(null) }, [editing])

  // Live-append incoming group messages; keep unread counts in sync
  useEffect(() => {
    if (!socket) return
    const handler = ({ threadId, type, message }) => {
      if (type !== 'group') return
      const isActive = threadId === activeIdRef.current
      setGroups(prev => {
        const exists = prev.some(g => g.id === threadId)
        if (!exists) return prev
        return prev.map(g => g.id !== threadId ? g : {
          ...g,
          lastMsg: message.kind === 'system' ? previewOf(message) : `${message.name}: ${previewOf(message)}`,
          time: message.time,
          unread: isActive ? g.unread : g.unread + 1,
          messages: [...g.messages, message],
        })
      })
      if (isActive && userId) {
        fetch(`${API}/api/messages/${threadId}/read`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId }),
        }).then(() => refetchUnreadCount?.()).catch(() => {})
      }
    }
    socket.on('new-message', handler)
    return () => socket.off('new-message', handler)
  }, [socket, userId, refetchUnreadCount])

  // Mark the selected group as read
  useEffect(() => {
    if (!activeId || !userId) return
    fetch(`${API}/api/messages/${activeId}/read`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    }).then(() => refetchUnreadCount?.()).catch(() => {})
  }, [activeId, userId, refetchUnreadCount])

  // Mobile list/conversation navigation
  const enterConversation = () => {
    setMobileView('conversation')
    window.history.pushState(null, '', window.location.href)
  }
  const returnToList = useCallback(() => setMobileView('list'), [])

  useEffect(() => {
    const handler = e => { if (e.key === 'Escape' && mobileView === 'conversation') returnToList() }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [mobileView, returnToList])

  useEffect(() => {
    if (mobileView !== 'conversation') return
    const onPopState = () => returnToList()
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [mobileView, returnToList])

  useEffect(() => {
    setSearchConfig?.({ visible: true, placeholder: 'Search groups…', handler: q => setSearchQuery(q.toLowerCase()) })
  }, [setSearchConfig])

  useEffect(() => {
    if (!active) { setConversationActions?.(null); return }
    setConversationActions?.([
      ...CALL_ACTIONS,
      ...(active.isAdmin ? [{ icon: <FiUserPlus size={16} />, label: 'Add people', onClick: () => setGroupDialog('add') }] : []),
      { icon: <FiMoreVertical size={16} />, label: 'More options', onClick: () => {} },
    ])
    return () => setConversationActions?.(null)
  }, [active, setConversationActions])

  const filteredGroups = groups.filter(g => g.name.toLowerCase().includes(searchQuery))

  const emitTyping = useCallback(isTyping => {
    if (activeIdRef.current) socket?.emit('typing', { threadId: activeIdRef.current, isTyping })
  }, [socket])

  // Shared by a fresh send and a retry — see PartInbox's sendToThread for why.
  const sendToThread = useCallback((threadId, tempId, { text, attachments, replyTo: quoted }) => {
    postMessage(threadId, {
      senderId: userId, senderName: myName, text, attachments,
      replyTo: quoted ? { id: quoted.id, name: quoted.name, text: quoted.text, type: quoted.type } : null,
    })
      .then(saved => setGroups(prev => prev.map(g => g.id !== threadId ? g : {
        ...g,
        messages: g.messages.map(m => m.id === tempId ? { ...saved, status: saved.status || 'sent' } : m),
      })))
      .catch(() => setGroups(prev => prev.map(g => g.id !== threadId ? g : {
        ...g,
        messages: g.messages.map(m => m.id === tempId ? { ...m, status: 'failed' } : m),
      })))
  }, [userId, myName])

  const send = useCallback(({ text, attachments, replyTo: quoted }) => {
    const threadId = activeIdRef.current
    if (!threadId) return
    const tempId = `local-${Date.now()}`
    const now = new Date().toISOString()
    const optimistic = {
      id: tempId, from: 'me', name: myName, text, time: now, date: now,
      attachments, replyTo: quoted || null, status: 'pending',
    }

    setGroups(prev => prev.map(g => g.id !== threadId ? g : {
      ...g, lastMsg: `You: ${previewOf(optimistic)}`, time: now, messages: [...g.messages, optimistic],
    }))

    sendToThread(threadId, tempId, { text, attachments, replyTo: quoted })
  }, [myName, sendToThread])

  const retry = useCallback((message) => {
    const threadId = groups.find(g => g.messages.some(m => m.id === message.id))?.id
    if (!threadId) return
    setGroups(prev => prev.map(g => g.id !== threadId ? g : {
      ...g,
      messages: g.messages.map(m => m.id === message.id ? { ...m, status: 'pending' } : m),
    }))
    sendToThread(threadId, message.id, { text: message.text, attachments: message.attachments, replyTo: message.replyTo })
  }, [groups, sendToThread])

  if (loading) return <div className="ch-split"><p className="ch-empty">Loading groups…</p></div>

  return (
    <div className="ch-split" data-mobile-view={mobileView}>
      {/* Group list */}
      <div className="ch-list">
        <div className="ch-list-head">
          <button className="ch-new-btn" onClick={() => setGroupDialog('create')}><FiPlus size={14} /> Create group</button>
        </div>
        <div className="ch-list-scroll">
          {filteredGroups.length === 0 ? (
            <p className="ch-empty">{searchQuery ? 'No groups match.' : 'No groups yet — create one to get started.'}</p>
          ) : filteredGroups.map(g => (
            <button
              key={g.id}
              className={`ch-thread${activeId === g.id ? ' ch-thread--active' : ''}`}
              onClick={() => { setActiveId(g.id); enterConversation() }}
            >
              <Avatar initials={g.initials} src={g.avatar ? resolveMediaUrl(API, g.avatar) : null} color={GROUP_COLORS[g.type]} />
              <div className="ch-thread-body">
                <div className="ch-thread-top">
                  <span className="ch-thread-name">
                    {g.locked && <FiLock size={10} style={{ marginRight: 4, opacity: 0.6 }} />}
                    {g.name}
                  </span>
                  <span className="ch-thread-time">{fmtListTime(g.time)}</span>
                </div>
                <div className="ch-thread-bottom">
                  <span className="ch-thread-preview">
                    {typingNamesFor(g.id).length
                      ? <em className="ch-thread-typing">{typingNamesFor(g.id)[0]} is typing…</em>
                      : g.lastMsg}
                  </span>
                  {g.unread > 0 && <span className="ch-badge">{g.unread}</span>}
                </div>
                <span className="ch-thread-role"><FiUsers size={10} /> {g.members} members</span>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Group conversation */}
      {!active ? (
        <div className="ch-convo ch-convo--empty">
          <p className="ch-empty">No messages yet.</p>
        </div>
      ) : (
        <div className="ch-convo">
          {/* Group header: who's in it, and (for admins) a visible way to add people */}
          <div className="ch-convo-head ch-group-head">
            <button className="ch-back-btn" onClick={returnToList} aria-label="Back to conversations">
              <FiArrowLeft size={18} />
            </button>
            <Avatar initials={active.initials} src={active.avatar ? resolveMediaUrl(API, active.avatar) : null} size={38} color={GROUP_COLORS[active.type]} />
            <div className="ch-convo-head-info">
              <span className="ch-convo-name">{active.name}</span>
              <span className="ch-convo-sub">
                <FiUsers size={11} /> {active.members} {active.members === 1 ? 'member' : 'members'}
                {active.isAdmin && <span className="ch-group-head__role">· You're an admin</span>}
              </span>
            </div>
            {active.isAdmin && !active.locked && (
              <button type="button" className="ch-group-add-btn" onClick={() => setGroupDialog('add')} aria-label="Add people">
                <FiUserPlus size={15} /> <span>Add people</span>
              </button>
            )}
          </div>

          {active.isAdmin && !active.locked && active.members <= 1 && (
            <div className="ch-group-empty">
              <span className="ch-group-empty__icon"><FiUserPlus size={18} /></span>
              <div className="ch-group-empty__text">
                <strong>It's just you here</strong>
                <span>Add people from your chats, or invite anyone by their ID.</span>
              </div>
              <button type="button" className="ch-group-empty__btn" onClick={() => setGroupDialog('add')}>Add people</button>
            </div>
          )}

          <MessageList
            messages={active.messages}
            isGroup
            renderAvatar={m => (
              <Avatar initials={(m.name || '').split(' ').map(w => w[0]).join('').slice(0, 2)} size={28} />
            )}
            typingNames={typingNamesFor(active.id)}
            onReply={m => { cancelEdit(); setReplyTo(m) }}
            onOpenImage={setLightbox}
            onRetry={retry}
            onEdit={active.locked ? undefined : startEdit}
            editingId={editing?.id}
          />

          <MessageComposer
            threadId={active.id}
            disabled={active.locked}
            editing={editing}
            onCancelEdit={cancelEdit}
            onSaveEdit={saveEdit}
            placeholder={active.locked ? 'This group is read-only…' : 'Message the group…'}
            replyTo={replyTo}
            onCancelReply={() => setReplyTo(null)}
            onSend={send}
            onTyping={emitTyping}
          />

          {lightbox && <AttachmentLightbox attachment={lightbox} onClose={() => setLightbox(null)} />}
        </div>
      )}

      {groupDialog && (
        <CreateGroupDialog
          mode={groupDialog}
          group={groupDialog === 'add' ? active : null}
          userId={userId}
          onClose={() => setGroupDialog(null)}
          onDone={group => {
            if (!group) return
            upsertGroup(group)
            if (groupDialog === 'create') { setActiveId(group.id); enterConversation() }
          }}
        />
      )}
    </div>
  )
}

/* ─────────────────────────────────────────────
   PART 3 — LIVE CONFERENCE  (components/chat/LiveConference.jsx)
───────────────────────────────────────────── */

/* ─────────────────────────────────────────────
   PART 4 — WRITE REPORT
───────────────────────────────────────────── */

/* ─────────────────────────────────────────────
   PARTS CONFIG + MAIN
───────────────────────────────────────────── */
const PARTS = [
  { value: 'inbox',      label: 'Inbox',           icon: <FiInbox size={15} /> },
  { value: 'groups',     label: 'Groups',           icon: <FiUsers size={15} /> },
  { value: 'conference', label: 'Live Conference',  icon: <FiRadio size={15} /> },
  { value: 'report',     label: 'Write Report',     icon: <FiEdit3 size={15} /> },
]

// Admins have no inbox or groups here, only Live Conference.
const adminOnly = () => !profileToken() && !!adminToken()

export default function Chat() {
  const { setSideMenu, setSearchConfig, setConversationActions, setNotchText, applyNotchTabs, setNotchActiveTab, setHideTopbar } = useOutletContext()
  const { unreadCount } = useSocket() || {}
  const [isAdminOnly] = useState(adminOnly)
  const parts = useMemo(() => (isAdminOnly ? PARTS.filter((p) => p.value === 'conference') : PARTS), [isAdminOnly])
  const [part, setPart] = useState(isAdminOnly ? 'conference' : 'inbox')
  const [openGroupId, setOpenGroupId] = useState(null)
  const openGroup = useCallback(groupId => {
    setOpenGroupId(groupId)
    setPart('groups')
    setNotchActiveTab('groups')
  }, [setNotchActiveTab])
  const clearOpenGroup = useCallback(() => setOpenGroupId(null), [])
  const partRef = useRef(part)
  useEffect(() => { partRef.current = part }, [part])

  useEffect(() => {
    setNotchText('Chat')
    setSideMenu([
      { title: 'Home',          to: '/',             icon: Icons.home },
      { title: 'Gallery',       to: '/gallery',       icon: Icons.gallery },
      { title: 'Library',       to: '/library',       icon: Icons.library },
      { title: 'About',         to: '/about',         icon: Icons.about },
      { title: 'Map',           to: '/map',           icon: Icons.map },
      { title: 'Page',          to: '/page',          icon: Icons.page },
      { title: 'PTA Shop',      to: '/pta-shop',      icon: Icons.shopping },
      {
        type: 'group', title: 'Advanced', icon: Icons.bell,
        children: [
          { title: 'Announcements', to: '/announcement',  icon: Icons.bell },
          { title: 'Chat',          to: '/chat',           icon: Icons.chat, badge: unreadCount },
          { title: 'Library',       to: '/library',        icon: Icons.library },
          { title: 'Syllabus',      to: '/syllabus',       icon: Icons.syllabus },
        ],
      },
      { title: 'Settings', to: '/settings', icon: Icons.settings },
    ])
  }, [setSideMenu, setNotchText, unreadCount])

  // The notch tabs are set up once, separately from the side menu above: that
  // one re-runs whenever the unread count changes (every new message), and
  // re-applying the tabs there used to snap the highlight back to Inbox while
  // another section stayed open. The highlight always follows `part`.
  // Search is owned per-tab by PartInbox/PartGroups (setSearchConfig called there).
  useEffect(() => {
    // Defer one tick so Layout's pathname-change effect (which clears tabs) fires first
    const t = setTimeout(() => {
      applyNotchTabs(parts.map(p => ({ label: p.label, value: p.value, icon: p.icon })))
      setNotchActiveTab(partRef.current)
    }, 0)
    return () => clearTimeout(t)
  }, [applyNotchTabs, setNotchActiveTab, parts])
  useEffect(() => { setNotchActiveTab(part) }, [part, setNotchActiveTab])

  useEffect(() => {
    const handler = e => { if (e.detail?.value) setPart(e.detail.value) }
    window.addEventListener('notchTabChange', handler)
    return () => window.removeEventListener('notchTabChange', handler)
  }, [])

  // Live Conference / Write Report have no conversation — clear any leftover tray
  useEffect(() => {
    if (part === 'conference' || part === 'report') setConversationActions?.(null)
  }, [part, setConversationActions])

  // Clear the tray on navigating away from Chat entirely
  useEffect(() => () => setConversationActions?.(null), [setConversationActions])

  return (
    <div className="ch-main">
      <div className="ch-body">
        {part === 'inbox'      && <PartInbox setSearchConfig={setSearchConfig} setConversationActions={setConversationActions} onOpenGroup={openGroup} />}
        {part === 'groups'     && <PartGroups setSearchConfig={setSearchConfig} setConversationActions={setConversationActions} openGroupId={openGroupId} onOpenedGroup={clearOpenGroup} />}
        {part === 'conference' && <LiveConference setHideTopbar={setHideTopbar} />}
        {part === 'report'     && <ReportPanel />}
      </div>
    </div>
  )
}
