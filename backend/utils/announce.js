/**
 * announce.js — tell people about an announcement the moment it goes live.
 *
 * Sends a socket 'announcement' event to everyone it is for:
 *   audience 'all'      → signed-in students and teachers
 *   'students'/'teachers' → that group
 *   private notices (an attachment named "private:<studentId>") → that student only
 * Admins and parents have no live connection, so nothing is sent for them.
 *
 * Each announcement is announced once: `notifiedAt` is claimed atomically, so a
 * publish followed by an edit, or the sweep running at the same moment, never
 * sends it twice. Scheduled announcements are picked up by startAnnounceSweep()
 * when their publish time arrives. Anything that went live more than LATE_MS
 * ago is never announced (old notices on first deploy, a server that was down).
 */
const { Announcement } = require('../schema')

const LATE_MS = 15 * 60 * 1000
const SWEEP_MS = 60 * 1000

const ownerOf = (a) => (a.attachments || []).map((x) => x?.name || '').find((n) => n.startsWith('private:'))?.slice(8) || null

function roomsFor(a) {
  const owner = ownerOf(a)
  if (owner) return [`user:${owner}`]
  const aud = a.audience?.length ? a.audience : ['all']
  const rooms = new Set()
  if (aud.includes('all') || aud.includes('students')) rooms.add('role:student')
  if (aud.includes('all') || aud.includes('teachers')) rooms.add('role:teacher')
  return [...rooms]
}

function payloadOf(a) {
  const text = String(a.content || '').replace(/\s+/g, ' ').trim()
  return {
    _id: String(a._id),
    title: a.title,
    excerpt: text.length > 140 ? `${text.slice(0, 137)}…` : text,
    priority: a.priority || 'medium',
    audience: a.audience?.length ? a.audience : ['all'],
    authorName: a.authorName || '',
    publishedAt: a.publishedAt || new Date(),
    private: !!ownerOf(a),
  }
}

const isLive = (a, now) => a.isPublished !== false
  && (!a.publishedAt || new Date(a.publishedAt) <= now)
  && (!a.expiresAt || new Date(a.expiresAt) > now)

/**
 * Announce `a` if it is live and hasn't been announced. Returns the rooms it
 * went to ([] when nothing was sent). `emit(room, event, payload)` defaults to
 * the socket server; tests pass their own.
 */
async function announce(a, { emit } = {}) {
  if (!a?._id) return []
  const now = new Date()
  if (!isLive(a, now)) return []
  if (a.publishedAt && now - new Date(a.publishedAt) > LATE_MS) return []
  const rooms = roomsFor(a)
  if (!rooms.length) return []
  const claimed = await Announcement.updateOne({ _id: a._id, notifiedAt: null }, { $set: { notifiedAt: now } })
  if (!claimed.modifiedCount) return []
  const send = emit || require('../socket').emitToRoom
  const payload = payloadOf(a)
  for (const room of rooms) send(room, 'announcement', payload)
  return rooms
}

// Fire-and-forget form for routes: never lets a notification failure break a save.
function announceLater(a) {
  announce(a).catch((err) => console.error('announce failed:', err.message))
}

// Announcements whose scheduled time has just arrived.
async function sweep(opts) {
  const now = new Date()
  const due = await Announcement.find({
    isPublished: true,
    notifiedAt: null,
    publishedAt: { $lte: now, $gte: new Date(now - LATE_MS) },
  }).limit(50).lean()
  const sent = []
  for (const a of due) if ((await announce(a, opts)).length) sent.push(String(a._id))
  return sent
}

function startAnnounceSweep() {
  const t = setInterval(() => {
    if (require('mongoose').connection.readyState !== 1) return
    sweep().catch((err) => console.error('announce sweep failed:', err.message))
  }, SWEEP_MS)
  t.unref?.()
  return t
}

module.exports = { announce, announceLater, sweep, startAnnounceSweep, roomsFor, LATE_MS }
