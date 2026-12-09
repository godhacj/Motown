const express  = require('express')
const mongoose = require('mongoose')
const { Message, Student, Teacher, UserSettings } = require('../schema')
const { emitToUser, isUserOnline } = require('../socket')
const { requireUser, mustBeSelf, rateLimit } = require('../middleware/auth')
const router   = express.Router()

// Resolve a route param (Mongo ObjectId, studentId, or username) to a user's ObjectId
async function resolveUserId(param) {
  if (mongoose.isValidObjectId(param)) return param
  const student = await Student.findOne({ $or: [{ studentId: param }, { username: param }] }).select('_id').lean()
  if (student) return String(student._id)
  const teacher = await Teacher.findOne({ $or: [{ staffId: param }, { username: param }] }).select('_id').lean()
  if (teacher) return String(teacher._id)
  return null
}

// Resolve a Student or Teacher document (with display fields) by ObjectId
async function resolveParticipant(id) {
  const student = await Student.findById(id).select('firstName lastName passportPhoto').lean()
  if (student) return { name: `${student.firstName} ${student.lastName}`, photo: student.passportPhoto || null, role: 'Student' }
  const teacher = await Teacher.findById(id).select('firstName lastName photo role').lean()
  if (teacher) return { name: `${teacher.firstName} ${teacher.lastName}`, photo: teacher.photo || null, role: teacher.role === 'teacher' ? 'Teacher' : 'HOD' }
  return { name: 'Unknown', photo: null, role: 'Unknown' }
}

// Settings → Privacy → "Who can message me". A student who chose "Staff only"
// can't be messaged directly by other students (staff are never blocked).
// Returns an error message, or null when the message may go through.
async function directMessageBlocked(senderKind, recipientId) {
  if (senderKind !== 'student') return null
  const prefs = await UserSettings.findOne({ userId: recipientId }).select('settings.allowMessagesFrom').lean()
  return prefs?.settings?.allowMessagesFrom === 'staff'
    ? 'This person only accepts direct messages from staff.'
    : null
}

function initials(name) {
  return name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()
}

// Tick state for a message the requesting user sent:
//   sent      — stored on the server, recipient not connected yet
//   delivered — reached at least one recipient's device (double grey tick)
//   read      — opened by every other participant (double accent tick)
function receiptStatus(m, otherIds) {
  if (!otherIds.length) return 'sent'
  const has = (list, id) => (list || []).some(x => String(x) === String(id))
  if (otherIds.every(o => has(m.readBy, o))) return 'read'
  if (otherIds.some(o => has(m.deliveredTo, o))) return 'delivered'
  return 'sent'
}

// One shape for every message the client receives — from the initial thread
// fetch and from the live socket event alike, so the UI never has to branch.
//
// `status` keeps the strict all-recipients-read rule as its source of truth
// (matches direct messages, stays truthful — no fuzzy "some read" state).
// In a large group that makes the blue tick rare in practice, so messages
// with more than one other participant also carry readCount/totalRecipients
// — the UI shows "Read by 12/40" well before the last straggler catches up,
// instead of leaving the sender staring at grey ticks indefinitely.
function serializeMessage(m, uid, otherIds) {
  const isMine = String(m.senderId) === String(uid)
  const readCount = otherIds.length
    ? otherIds.filter(o => (m.readBy || []).some(r => String(r) === String(o))).length
    : 0
  return {
    id: m._id,
    from: isMine ? 'me' : String(m.senderId),
    name: m.senderName,
    text: m.text,
    time: m.sentAt,
    date: m.sentAt,
    attachments: m.attachments || [],
    replyTo: m.replyTo?.messageId
      ? { id: String(m.replyTo.messageId), name: m.replyTo.senderName, text: m.replyTo.text, type: m.replyTo.type }
      : null,
    status: isMine ? receiptStatus(m, otherIds) : null,
    ...(isMine && otherIds.length > 1 ? { readCount, totalRecipients: otherIds.length } : {}),
    ...(m.edited ? { edited: true, editedAt: m.editedAt || null } : {}),
    ...(m.kind && m.kind !== 'text' ? { kind: m.kind } : {}),
    ...(m.kind === 'invite' && m.invite?.groupId ? {
      invite: {
        groupId:     String(m.invite.groupId),
        groupName:   m.invite.groupName,
        groupAvatar: m.invite.groupAvatar || null,
        description: m.invite.groupDescription || '',
        status:      m.invite.status || 'pending',
      },
    } : {}),
  }
}

// Trim a client-supplied reply quote down to the fields we store.
function cleanReplyTo(raw) {
  if (!raw?.id || !mongoose.isValidObjectId(raw.id)) return undefined
  return {
    messageId:  raw.id,
    senderName: String(raw.name || '').slice(0, 80),
    text:       String(raw.text || '').slice(0, 240),
    type:       String(raw.type || 'text').slice(0, 20),
  }
}

// A short preview of a message for thread lists and reply quotes.
function previewOf(msg) {
  if (msg?.text) return msg.text
  const type = msg?.attachments?.[0]?.type
  if (type === 'audio') return '🎤 Voice note'
  if (type) return '📎 Attachment'
  return ''
}

// A group as one member sees it — same shape for the list fetch, a newly
// created group, and the live 'group-added' event.
function serializeGroup(g, uid) {
  const last = g.messages[g.messages.length - 1]
  const otherIds = g.participants.filter(p => String(p) !== String(uid))
  const unread = g.messages.filter(m => String(m.senderId) !== String(uid) && !m.readBy?.some(r => String(r) === String(uid))).length
  return {
    id: g._id,
    name: g.groupName,
    type: g.groupType,
    initials: initials(g.groupName || ''),
    avatar: g.groupAvatar || null,
    description: g.groupDescription || '',
    locked: g.isLocked,
    isAdmin: (g.admins || []).some(a => String(a) === String(uid)),
    members: g.totalMembers ?? g.participants.length,
    memberIds: g.participants.map(String),
    lastMsg: !last ? '' : last.kind === 'system' ? previewOf(last) : `${last.senderName}: ${previewOf(last)}`,
    time: last?.sentAt || g.updatedAt,
    unread,
    messages: g.messages.map(m => serializeMessage(m, uid, otherIds)),
  }
}

// GET /api/messages/inbox/:userId — direct-message threads for a user, newest first
router.get('/inbox/:userId', requireUser('student', 'teacher'), mustBeSelf({ params: ['userId'] }), async (req, res) => {
  try {
    const uid = await resolveUserId(req.params.userId)
    if (!uid) return res.status(404).json({ error: 'User not found' })
    const threads = await Message.find({ type: 'direct', participants: uid }).sort({ updatedAt: -1 }).lean()

    const result = await Promise.all(threads.map(async t => {
      const otherId = t.participants.find(p => String(p) !== String(uid))
      const other = await resolveParticipant(otherId)
      const last = t.messages[t.messages.length - 1]
      const unread = t.messages.filter(m => String(m.senderId) !== String(uid) && !m.readBy?.some(r => String(r) === String(uid))).length

      return {
        id: t._id,
        name: other.name,
        initials: initials(other.name),
        role: other.role,
        photo: other.photo,
        lastMsg: previewOf(last),
        time: last?.sentAt || t.updatedAt,
        unread,
        online: isUserOnline(otherId),
        messages: t.messages.map(m => serializeMessage(m, uid, [otherId])),
      }
    }))

    res.json(result)
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

// GET /api/messages/groups/:userId — group threads for a user, newest first
router.get('/groups/:userId', requireUser('student', 'teacher'), mustBeSelf({ params: ['userId'] }), async (req, res) => {
  try {
    const uid = await resolveUserId(req.params.userId)
    if (!uid) return res.status(404).json({ error: 'User not found' })
    const groups = await Message.find({ type: 'group', participants: uid }).sort({ updatedAt: -1 }).lean()

    res.json(groups.map(g => serializeGroup(g, uid)))
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

// PATCH /api/messages/:threadId/read — mark every message in a thread as read by userId
router.patch('/:threadId/read', requireUser('student', 'teacher'), mustBeSelf({ body: ['userId'] }), async (req, res) => {
  try {
    const { userId: rawUserId } = req.body
    const uid = await resolveUserId(rawUserId)
    if (!uid) return res.status(404).json({ error: 'User not found' })

    // Reading also implies delivery — a message you have open certainly reached you.
    const result = await Message.updateOne(
      { _id: req.params.threadId },
      { $addToSet: { 'messages.$[].readBy': uid, 'messages.$[].deliveredTo': uid } }
    )

    // Tell the other participants to flip their ticks. Only worth a round trip
    // when something actually changed.
    if (result.modifiedCount) {
      const thread = await Message.findById(req.params.threadId).select('participants type').lean()
      thread?.participants
        .filter(p => String(p) !== String(uid))
        .forEach(p => emitToUser(String(p), 'messages-read', {
          threadId: String(req.params.threadId),
          type: thread.type,
          readerId: String(uid),
        }))
    }

    res.json({ ok: true })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

// GET /api/messages/unread-count/:userId — total unread messages across all threads
router.get('/unread-count/:userId', requireUser('student', 'teacher'), mustBeSelf({ params: ['userId'] }), async (req, res) => {
  try {
    const uid = await resolveUserId(req.params.userId)
    if (!uid) return res.status(404).json({ error: 'User not found' })
    const oid = new mongoose.Types.ObjectId(uid)

    const result = await Message.aggregate([
      { $match: { participants: oid } },
      { $unwind: '$messages' },
      { $match: {
          'messages.senderId': { $ne: oid },
          'messages.readBy': { $ne: oid },
      } },
      { $count: 'total' },
    ])
    res.json({ total: result[0]?.total || 0 })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

// POST /api/messages/direct — find or create a direct thread with a recipient
router.post('/direct', requireUser('student', 'teacher'), mustBeSelf({ body: ['userId'] }), async (req, res) => {
  try {
    const { userId: rawUserId, recipientId: rawRecipientId } = req.body
    if (!rawUserId || !rawRecipientId)
      return res.status(400).json({ error: 'userId and recipientId are required' })

    const uid = await resolveUserId(rawUserId)
    if (!uid) return res.status(404).json({ error: 'User not found' })
    const rid = await resolveUserId(rawRecipientId)
    if (!rid) return res.status(404).json({ error: 'Recipient not found' })
    if (String(uid) === String(rid))
      return res.status(400).json({ error: 'Cannot start a conversation with yourself' })
    const blocked = await directMessageBlocked(req.auth.kind, rid)
    if (blocked) return res.status(403).json({ error: blocked })

    let thread = await Message.findOne({
      type: 'direct',
      participants: { $all: [uid, rid], $size: 2 },
    })
    if (!thread) {
      thread = await Message.create({ type: 'direct', participants: [uid, rid], messages: [] })
    }

    const other = await resolveParticipant(rid)
    res.status(201).json({
      id: thread._id,
      name: other.name,
      initials: initials(other.name),
      role: other.role,
      photo: other.photo,
      lastMsg: '',
      time: thread.updatedAt,
      unread: 0,
      online: false,
      messages: [],
    })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

// POST /api/messages/:threadId/send — append a message to a thread
router.post('/:threadId/send', requireUser('student', 'teacher'), mustBeSelf({ body: ['senderId'] }), async (req, res) => {
  try {
    const { senderId: rawSenderId, senderName, text, attachments, replyTo } = req.body
    // One attachment per message by design — the composer only ever uploads
    // a single image or voice note at a time (one preview slot, no multi-
    // select), so this just enforces what the client already guarantees.
    // Supporting more than one would need multi-file selection, a preview
    // list, and per-item upload progress on the frontend too.
    const cleanAttachments = Array.isArray(attachments) ? attachments.slice(0, 1) : []
    if (!rawSenderId || (!text?.trim() && !cleanAttachments.length))
      return res.status(400).json({ error: 'senderId and (text or an attachment) are required' })

    const senderId = await resolveUserId(rawSenderId)
    if (!senderId) return res.status(404).json({ error: 'Sender not found' })

    const thread = await Message.findById(req.params.threadId)
    if (!thread) return res.status(404).json({ error: 'Thread not found' })

    if (!thread.participants.some(p => String(p) === String(senderId))) {
      return res.status(403).json({ error: 'You are not part of this conversation' })
    }
    const recipients = thread.participants.filter(p => String(p) !== String(senderId))
    if (thread.type === 'direct' && recipients.length === 1) {
      const blocked = await directMessageBlocked(req.auth.kind, recipients[0])
      if (blocked) return res.status(403).json({ error: blocked })
    }
    // Anyone with a live socket right now counts as delivered immediately;
    // the rest are caught up by the sweep in socket.js when they reconnect.
    const deliveredTo = recipients.filter(rid => isUserOnline(rid))

    const msg = {
      senderId, senderName, text: text?.trim() || '',
      sentAt: new Date(), readBy: [senderId], deliveredTo,
      attachments: cleanAttachments,
      replyTo: cleanReplyTo(replyTo),
    }
    thread.messages.push(msg)
    await thread.save()

    const savedMsg = thread.messages[thread.messages.length - 1]
    recipients.forEach(rid => emitToUser(String(rid), 'new-message', {
      threadId: String(thread._id),
      type: thread.type,
      // Serialized from the recipient's point of view — `from` is the sender's
      // id and `status` is null, exactly as the thread fetch would return it.
      message: serializeMessage(savedMsg, String(rid), [senderId]),
      senderName,
    }))

    // Echo the stored message back to the sender so the optimistic bubble can
    // swap in the real id (needed for replies) and the correct tick state.
    res.status(201).json(serializeMessage(savedMsg, String(senderId), recipients.map(String)))
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

/* ─────────────────────────────────────────────────────────────────────────
   EDITING — like WhatsApp: your own messages, for 15 minutes after sending
   ───────────────────────────────────────────────────────────────────────── */
const EDIT_WINDOW_MS = 15 * 60 * 1000
const MESSAGE_MAX = 4000
const editLimiter = rateLimit({ windowMs: 60 * 1000, max: 30, message: 'Too many edits. Please wait a moment.' })

// PATCH /api/messages/:threadId/messages/:messageId — { senderId, text }
router.patch('/:threadId/messages/:messageId', requireUser('student', 'teacher'), mustBeSelf({ body: ['senderId'] }), editLimiter, async (req, res) => {
  try {
    const { threadId, messageId } = req.params
    if (!mongoose.isValidObjectId(threadId) || !mongoose.isValidObjectId(messageId))
      return res.status(404).json({ error: 'Message not found' })
    const senderId = await resolveUserId(req.body.senderId)
    if (!senderId) return res.status(404).json({ error: 'Sender not found' })
    if (typeof req.body.text !== 'string') return res.status(400).json({ error: 'text is required' })
    const text = req.body.text.trim()
    if (text.length > MESSAGE_MAX) return res.status(400).json({ error: `Messages can be up to ${MESSAGE_MAX} characters` })

    const thread = await Message.findById(threadId)
    if (!thread || !thread.participants.some(p => same(p, senderId)))
      return res.status(404).json({ error: 'Message not found' })
    const msg = thread.messages.id(messageId)
    if (!msg) return res.status(404).json({ error: 'Message not found' })
    if (!same(msg.senderId, senderId)) return res.status(403).json({ error: 'You can only edit your own messages' })
    if (msg.kind && msg.kind !== 'text') return res.status(400).json({ error: "This message can't be edited" })
    if (Date.now() - new Date(msg.sentAt).getTime() > EDIT_WINDOW_MS)
      return res.status(403).json({ error: 'Messages can only be edited for 15 minutes after sending' })
    if (!text && !(msg.attachments || []).length) return res.status(400).json({ error: "A message can't be empty" })

    const others = thread.participants.filter(p => !same(p, senderId)).map(String)
    if (text === (msg.text || '')) return res.json(serializeMessage(msg, String(senderId), others))

    msg.text = text
    msg.edited = true
    msg.editedAt = new Date()
    await thread.save()

    const payload = { threadId: String(thread._id), type: thread.type, messageId: String(msg._id), text, editedAt: msg.editedAt }
    // Everyone in the chat, including the sender's other devices.
    thread.participants.forEach(p => emitToUser(String(p), 'message-edited', payload))
    res.json(serializeMessage(msg, String(senderId), others))
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

/* ─────────────────────────────────────────────────────────────────────────
   GROUPS — create, add members, invites
   ─────────────────────────────────────────────────────────────────────────
   Two ways in:
   • From your chats — people you already have a direct conversation with
     are added straight away.
   • By ID — anyone else gets an invite card in a direct chat from the
     person inviting them, and joins only if they tap Join.
   ───────────────────────────────────────────────────────────────────────── */

const GROUP_NAME_MAX = 60
const GROUP_DESC_MAX = 300
const MAX_ADD_AT_ONCE = 256
const MAX_INVITES_AT_ONCE = 50
const groupWriteLimiter = rateLimit({ windowMs: 60 * 1000, max: 20, message: 'Too many group changes. Please wait a moment.' })
const lookupLimiter = rateLimit({ windowMs: 60 * 1000, max: 40, message: 'Too many lookups. Please wait a moment.' })

const same = (a, b) => String(a) === String(b)
const includesId = (list, id) => (list || []).some(x => same(x, id))

// Only a Cloudinary/https URL from our upload route or a legacy /media/ path.
function cleanAvatar(raw) {
  if (typeof raw !== 'string' || !raw) return undefined
  if (raw.length > 500) return undefined
  return /^https:\/\//.test(raw) || raw.startsWith('/media/') ? raw : undefined
}

// Everyone this user has a direct conversation with — "your chats".
async function chatContactIds(uid) {
  const threads = await Message.find({ type: 'direct', participants: uid })
    .sort({ updatedAt: -1 }).select('participants').lean()
  const ids = []
  for (const t of threads) {
    const other = t.participants.find(p => !same(p, uid))
    if (other && !ids.some(i => same(i, other))) ids.push(String(other))
  }
  return ids
}

async function personCard(id) {
  const p = await resolveParticipant(id)
  if (p.name === 'Unknown') return null
  return { id: String(id), name: p.name, initials: initials(p.name), photo: p.photo, role: p.role }
}

// A system line in a group ("Ama created the group"). Everyone already in the
// group counts as having read it, so it never shows up as unread.
function systemMessage(actorId, actorName, text, participants) {
  return {
    senderId: actorId, senderName: actorName, text, kind: 'system',
    sentAt: new Date(), readBy: [...participants], deliveredTo: [...participants],
  }
}

// Tell everyone already in the group about a new message (system lines too).
function broadcastToGroup(group, savedMsg, exceptIds = []) {
  group.participants
    .filter(p => !includesId(exceptIds, p))
    .forEach(p => emitToUser(String(p), 'new-message', {
      threadId: String(group._id),
      type: 'group',
      message: serializeMessage(savedMsg, String(p), [savedMsg.senderId]),
      senderName: savedMsg.senderName,
    }))
}

/**
 * Add people to `group` on behalf of `actor` ({ id, name, kind }).
 *   memberIds — must be in the actor's chats; added immediately
 *   inviteIds — any student/teacher ID; sent an invite card instead
 * Mutates and saves the group. Returns { added, invited, failed }.
 */
async function addPeopleToGroup(group, actor, memberIds, inviteIds) {
  const added = [], invited = [], failed = []
  const contacts = await chatContactIds(actor.id)

  // ── From your chats ──
  const toAdd = []
  for (const raw of memberIds) {
    if (!mongoose.isValidObjectId(raw)) { failed.push({ id: String(raw), reason: 'Not a valid person' }); continue }
    if (same(raw, actor.id) || includesId(group.participants, raw) || toAdd.some(t => same(t.id, raw))) continue
    if (!contacts.includes(String(raw))) { failed.push({ id: String(raw), reason: 'Not in your chats — invite them by ID instead' }); continue }
    const card = await personCard(raw)
    if (!card) { failed.push({ id: String(raw), reason: 'This account no longer exists' }); continue }
    toAdd.push(card)
  }

  // ── By ID (invites) ──
  const toInvite = []
  for (const rawId of inviteIds) {
    const label = String(rawId).trim()
    if (!label) continue
    const rid = await resolveUserId(label)
    const card = rid && await personCard(rid)
    if (!card) { failed.push({ id: label, reason: 'No student or teacher has this ID' }); continue }
    if (same(rid, actor.id)) { failed.push({ id: label, name: card.name, reason: "That's you" }); continue }
    if (includesId(group.participants, rid) || toAdd.some(t => same(t.id, rid))) { failed.push({ id: label, name: card.name, reason: 'Already in the group' }); continue }
    if (toInvite.some(t => same(t.card.id, rid))) continue
    if ((group.invites || []).some(i => same(i.inviteeId, rid) && i.status === 'pending')) { failed.push({ id: label, name: card.name, reason: 'Already invited' }); continue }
    const blocked = await directMessageBlocked(actor.kind, rid)
    if (blocked) { failed.push({ id: label, name: card.name, reason: blocked }); continue }
    toInvite.push({ label, card })
  }

  if (toAdd.length) {
    const ids = toAdd.map(c => c.id)
    group.participants.push(...ids)
    // Newcomers see the history, already marked read so it isn't a wall of unread.
    group.messages.forEach(m => { m.readBy.push(...ids); m.deliveredTo.push(...ids) })
    added.push(...toAdd.map(c => ({ id: c.id, name: c.name })))
  }
  toInvite.forEach(({ card }) => {
    const existing = (group.invites || []).find(i => same(i.inviteeId, card.id))
    if (existing) { existing.status = 'pending'; existing.invitedBy = actor.id; existing.invitedAt = new Date() }
    else group.invites.push({ inviteeId: card.id, invitedBy: actor.id, invitedAt: new Date(), status: 'pending' })
  })
  if (!group.isNew && toAdd.length) {
    const names = toAdd.map(c => c.name.split(' ')[0])
    const list = names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} others` : names.join(', ').replace(/, ([^,]*)$/, ' and $1')
    group.messages.push(systemMessage(actor.id, actor.name, `${actor.name} added ${list}`, group.participants.map(String)))
  }
  await group.save()

  // Invite cards go into the direct chat between inviter and invitee.
  for (const { label, card } of toInvite) {
    let thread = await Message.findOne({ type: 'direct', participants: { $all: [actor.id, card.id], $size: 2 } })
    if (!thread) thread = new Message({ type: 'direct', participants: [actor.id, card.id], messages: [] })
    thread.messages.push({
      senderId: actor.id, senderName: actor.name, kind: 'invite',
      text: `${actor.name} invited you to join "${group.groupName}"`,
      sentAt: new Date(), readBy: [actor.id],
      deliveredTo: isUserOnline(card.id) ? [card.id] : [],
      invite: {
        groupId: group._id, groupName: group.groupName,
        groupAvatar: group.groupAvatar, groupDescription: group.groupDescription,
        status: 'pending',
      },
    })
    await thread.save()
    const saved = thread.messages[thread.messages.length - 1]
    emitToUser(card.id, 'new-message', {
      threadId: String(thread._id), type: 'direct',
      message: serializeMessage(saved, card.id, [actor.id]),
      senderName: actor.name,
    })
    invited.push({ id: label, name: card.name })
  }

  return { added, invited, failed, addedIds: toAdd.map(c => c.id) }
}

// The signed-in person as { id, name, kind }, or null.
async function actorFrom(rawUserId, kind) {
  const id = await resolveUserId(rawUserId)
  if (!id) return null
  const card = await personCard(id)
  return card ? { id: String(id), name: card.name, kind } : null
}

const listOf = (v, max) => (Array.isArray(v) ? v : []).slice(0, max)

// GET /api/messages/contacts/:userId — people you have a direct chat with
router.get('/contacts/:userId', requireUser('student', 'teacher'), mustBeSelf({ params: ['userId'] }), async (req, res) => {
  try {
    const uid = await resolveUserId(req.params.userId)
    if (!uid) return res.status(404).json({ error: 'User not found' })
    const cards = await Promise.all((await chatContactIds(uid)).map(personCard))
    res.json(cards.filter(Boolean))
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

// GET /api/messages/lookup/:userId?id=ACH-S-014 — who an ID belongs to (for invites)
router.get('/lookup/:userId', requireUser('student', 'teacher'), mustBeSelf({ params: ['userId'] }), lookupLimiter, async (req, res) => {
  try {
    const q = String(req.query.id || '').trim()
    if (!q || q.length > 64) return res.status(400).json({ error: 'Enter a student or teacher ID' })
    const rid = await resolveUserId(q)
    const card = rid && await personCard(rid)
    if (!card) return res.status(404).json({ error: 'No student or teacher has this ID' })
    const uid = await resolveUserId(req.params.userId)
    if (same(rid, uid)) return res.status(400).json({ error: "That's your own ID" })
    res.json({ ...card, inYourChats: (await chatContactIds(uid)).includes(String(rid)) })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

// POST /api/messages/groups — create a group
// body: { userId, name, description?, avatar?, members: [ids from your chats], invitees: [student/teacher IDs] }
router.post('/groups', requireUser('student', 'teacher'), mustBeSelf({ body: ['userId'] }), groupWriteLimiter, async (req, res) => {
  try {
    const actor = await actorFrom(req.body.userId, req.auth.kind)
    if (!actor) return res.status(404).json({ error: 'User not found' })
    const name = String(req.body.name || '').trim().replace(/\s+/g, ' ')
    const description = String(req.body.description || '').trim()
    if (!name) return res.status(400).json({ error: 'Give the group a name' })
    if (name.length > GROUP_NAME_MAX) return res.status(400).json({ error: `Group names can be up to ${GROUP_NAME_MAX} characters` })
    if (description.length > GROUP_DESC_MAX) return res.status(400).json({ error: `Descriptions can be up to ${GROUP_DESC_MAX} characters` })

    const group = new Message({
      type: 'group', groupType: 'general',
      groupName: name, groupDescription: description || undefined,
      groupAvatar: cleanAvatar(req.body.avatar),
      participants: [actor.id], createdBy: actor.id, admins: [actor.id],
      invites: [], messages: [],
    })
    group.messages.push(systemMessage(actor.id, actor.name, `${actor.name} created the group`, [actor.id]))

    const result = await addPeopleToGroup(
      group, actor,
      listOf(req.body.members, MAX_ADD_AT_ONCE),
      listOf(req.body.invitees, MAX_INVITES_AT_ONCE),
    )
    result.addedIds.forEach(id => emitToUser(id, 'group-added', { group: serializeGroup(group.toObject(), id) }))

    res.status(201).json({
      group: serializeGroup(group.toObject(), actor.id),
      added: result.added, invited: result.invited, failed: result.failed,
    })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

// POST /api/messages/groups/:groupId/members — add people to an existing group (admins)
router.post('/groups/:groupId/members', requireUser('student', 'teacher'), mustBeSelf({ body: ['userId'] }), groupWriteLimiter, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.groupId)) return res.status(404).json({ error: 'Group not found' })
    const actor = await actorFrom(req.body.userId, req.auth.kind)
    if (!actor) return res.status(404).json({ error: 'User not found' })
    const group = await Message.findOne({ _id: req.params.groupId, type: 'group' })
    if (!group) return res.status(404).json({ error: 'Group not found' })
    if (!includesId(group.admins, actor.id)) return res.status(403).json({ error: 'Only group admins can add people' })

    const before = group.participants.map(String)
    const msgCount = group.messages.length
    const result = await addPeopleToGroup(
      group, actor,
      listOf(req.body.members, MAX_ADD_AT_ONCE),
      listOf(req.body.invitees, MAX_INVITES_AT_ONCE),
    )
    if (group.messages.length > msgCount) {
      broadcastToGroup(group, group.messages[group.messages.length - 1], [actor.id, ...result.addedIds])
      before.filter(id => !same(id, actor.id)).forEach(id =>
        emitToUser(id, 'group-updated', { groupId: String(group._id), members: group.participants.length }))
    }
    result.addedIds.forEach(id => emitToUser(id, 'group-added', { group: serializeGroup(group.toObject(), id) }))

    res.json({
      group: serializeGroup(group.toObject(), actor.id),
      added: result.added, invited: result.invited, failed: result.failed,
    })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

// POST /api/messages/groups/:groupId/invite-response — { userId, accept: true|false }
router.post('/groups/:groupId/invite-response', requireUser('student', 'teacher'), mustBeSelf({ body: ['userId'] }), groupWriteLimiter, async (req, res) => {
  try {
    const uid = await resolveUserId(req.body.userId)
    if (!uid) return res.status(404).json({ error: 'User not found' })
    const accept = req.body.accept === true
    const gid = req.params.groupId
    if (!mongoose.isValidObjectId(gid)) return res.status(404).json({ error: 'Group not found' })

    // Invite cards about this group in the person's direct chats.
    const cardThreads = await Message.find({
      type: 'direct', participants: uid, 'messages.invite.groupId': gid,
    }).select('_id participants').lean()
    const setCardStatus = async (status) => {
      await Message.updateMany(
        { _id: { $in: cardThreads.map(t => t._id) } },
        { $set: { 'messages.$[m].invite.status': status } },
        { arrayFilters: [{ 'm.kind': 'invite', 'm.invite.groupId': new mongoose.Types.ObjectId(gid), 'm.senderId': { $ne: new mongoose.Types.ObjectId(uid) } }] },
      )
      const people = new Set(cardThreads.flatMap(t => t.participants.map(String)))
      people.forEach(p => emitToUser(p, 'invite-updated', {
        groupId: gid, status, threadIds: cardThreads.map(t => String(t._id)),
      }))
    }

    const group = await Message.findOne({ _id: gid, type: 'group' })
    if (!group) { await setCardStatus('expired'); return res.status(410).json({ error: 'This group no longer exists', status: 'expired' }) }

    if (includesId(group.participants, uid)) {
      await setCardStatus('accepted')
      return res.json({ status: 'accepted', group: serializeGroup(group.toObject(), uid) })
    }
    const invite = (group.invites || []).find(i => same(i.inviteeId, uid) && i.status === 'pending')
    if (!invite) return res.status(410).json({ error: 'This invite is no longer valid', status: 'expired' })

    if (!accept) {
      invite.status = 'declined'
      await group.save()
      await setCardStatus('declined')
      return res.json({ status: 'declined' })
    }

    const me = await personCard(uid)
    invite.status = 'accepted'
    group.participants.push(uid)
    group.messages.forEach(m => { m.readBy.push(uid); m.deliveredTo.push(uid) })
    group.messages.push(systemMessage(uid, me.name, `${me.name} joined`, group.participants.map(String)))
    await group.save()
    await setCardStatus('accepted')

    broadcastToGroup(group, group.messages[group.messages.length - 1], [uid])
    const serialized = serializeGroup(group.toObject(), uid)
    emitToUser(String(uid), 'group-added', { group: serialized })
    res.json({ status: 'accepted', group: serialized })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

module.exports = router
