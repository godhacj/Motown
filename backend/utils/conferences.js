/**
 * conferences.js — who may create a live conference, who it is for, and who
 * may join it. Used by routes/conferences.js and socket.js.
 *
 * Audience types
 *   everyone  — all students, teachers and admins
 *   students  — all students
 *   classes   — the students of one or more classes (and their class teachers)
 *   teachers  — all teachers           (management, academics or data admins only)
 *   admins    — all admins             (management, academics or data admins only)
 *   invite    — nobody by default; people join with the code
 *
 * Every conference has a join code, so the host can also invite anyone else.
 * A conference counts as over once it is ended, or MAX_LIVE_MS after it
 * started (nobody remembered to end it), or a scheduled one STALE_MS after its
 * planned start without starting.
 */
const crypto = require('crypto')
const { AchiClass, AdminUser, Student, Teacher } = require('../schema')

const AUDIENCES = ['everyone', 'students', 'classes', 'teachers', 'admins', 'invite']
const STAFF_AUDIENCES = ['teachers', 'admins']
const STAFF_AUDIENCE_PORTALS = ['management', 'academics', 'data']
const MANAGER_PORTALS = ['management']   // may end anyone's conference
const MODES = ['audio', 'video']
const MAX_LIVE_MS = 6 * 60 * 60 * 1000
const STALE_MS = 24 * 60 * 60 * 1000
const MAX_CLASSES = 30

// Readable codes: no 0/O, 1/I/L. "K7QM-4XR2"
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
function newJoinCode() {
  const bytes = crypto.randomBytes(8)
  const s = [...bytes].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join('')
  return `${s.slice(0, 4)}-${s.slice(4)}`
}
const normaliseCode = (c) => {
  const s = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4)}` : null
}

// Everything about the caller the rules need, loaded once per request.
async function whoIs(auth) {
  if (!auth) return null
  const base = { kind: auth.kind, id: String(auth.id), name: auth.name }
  if (auth.kind === 'admin') {
    const u = await AdminUser.findById(auth.id).select('portal displayName username').lean()
    if (!u) return null
    return { ...base, portal: u.portal, name: u.displayName || u.username || auth.name }
  }
  if (auth.kind === 'student') {
    const classes = await AchiClass.find({ students: auth.id }).select('_id').lean()
    return { ...base, classIds: classes.map((c) => String(c._id)) }
  }
  if (auth.kind === 'teacher') {
    const classes = await AchiClass.find({ classTeacher: auth.id }).select('_id').lean()
    return { ...base, classIds: classes.map((c) => String(c._id)) }
  }
  return null
}

const canCreate = (me) => !!me && (me.kind === 'teacher' || me.kind === 'admin')
const audiencesFor = (me) => {
  if (!canCreate(me)) return []
  const staff = me.kind === 'admin' && STAFF_AUDIENCE_PORTALS.includes(me.portal)
  return AUDIENCES.filter((a) => staff || !STAFF_AUDIENCES.includes(a))
}

const isHost = (conf, me) => !!me && String(conf.hostId) === me.id
const canManage = (conf, me) => isHost(conf, me) || (me?.kind === 'admin' && MANAGER_PORTALS.includes(me.portal))

// Is `me` someone this conference is for (code holders aside)?
function inAudience(conf, me) {
  if (!me) return false
  const type = conf.audience?.type || 'invite'
  switch (type) {
    case 'everyone': return true
    case 'students': return me.kind === 'student'
    case 'teachers': return me.kind === 'teacher'
    case 'admins':   return me.kind === 'admin'
    case 'classes': {
      const ids = new Set((conf.audience.classIds || []).map(String))
      return (me.kind === 'student' || me.kind === 'teacher') && (me.classIds || []).some((c) => ids.has(c))
    }
    default: return false
  }
}

const wasInvited = (conf, me) => !!me && (conf.invited || []).some((i) => String(i) === me.id)
const canSee = (conf, me) => isHost(conf, me) || canManage(conf, me) || inAudience(conf, me) || wasInvited(conf, me)

function isOver(conf, now = new Date()) {
  if (['ended', 'cancelled'].includes(conf.status)) return true
  if (conf.status === 'live') return now - new Date(conf.startedAt || conf.createdAt) > MAX_LIVE_MS
  if (conf.status === 'scheduled') return now - new Date(conf.startsAt || conf.createdAt) > STALE_MS
  return false
}

// Can join right now: open to them, not over, and started (or they host it).
function joinState(conf, me, now = new Date()) {
  if (!canSee(conf, me)) return { ok: false, reason: 'This conference isn’t open to you. Ask the host for the join code.' }
  if (isOver(conf, now)) return { ok: false, reason: 'This conference has ended.' }
  if (conf.status === 'scheduled' && !canManage(conf, me)) {
    return { ok: false, reason: 'The host hasn’t started this conference yet.' }
  }
  return { ok: true }
}

// Validate a create request into the fields to save, or { error }.
async function readCreate(body, me) {
  const b = body || {}
  const title = String(b.title || '').trim().slice(0, 120)
  if (!title) return { error: 'Give the conference a title' }
  const mode = MODES.includes(b.mode) ? b.mode : 'video'
  const type = String(b.audience?.type || b.audienceType || 'invite')
  if (!AUDIENCES.includes(type)) return { error: 'Unknown audience' }
  if (!audiencesFor(me).includes(type)) {
    return { error: 'Only management, academics or data admins can invite all teachers or all admins' }
  }
  const audience = { type, classIds: [], classNames: [] }
  if (type === 'classes') {
    const ids = [...new Set([].concat(b.audience?.classIds || b.classIds || []).map(String))].slice(0, MAX_CLASSES + 1)
    if (!ids.length) return { error: 'Choose at least one class' }
    if (ids.length > MAX_CLASSES) return { error: `Choose at most ${MAX_CLASSES} classes` }
    const classes = await AchiClass.find({ _id: { $in: ids.filter((i) => /^[a-f0-9]{24}$/i.test(i)) } }).select('name').lean()
    if (classes.length !== ids.length) return { error: 'One of those classes no longer exists' }
    audience.classIds = classes.map((c) => c._id)
    audience.classNames = classes.map((c) => c.name).sort()
  }
  let startsAt = null
  if (b.startsAt) {
    startsAt = new Date(b.startsAt)
    if (Number.isNaN(startsAt.getTime())) return { error: 'That start time isn’t a valid date' }
    if (startsAt - Date.now() > 60 * 24 * 60 * 60 * 1000) return { error: 'Schedule it within the next 60 days' }
  }
  const later = startsAt && startsAt - Date.now() > 60 * 1000
  return {
    title,
    description: String(b.description || '').trim().slice(0, 1000) || undefined,
    mode,
    audience,
    type: type === 'teachers' || type === 'admins' ? 'staff' : type === 'classes' ? 'class' : 'general',
    hostId: me.id,
    hostName: me.name,
    hostKind: me.kind,
    status: later ? 'scheduled' : 'live',
    startsAt: later ? startsAt : undefined,
    startedAt: later ? undefined : new Date(),
  }
}

// What a client is shown. The join code only goes to those who manage it.
function view(conf, me, now = new Date()) {
  const c = conf.toObject ? conf.toObject() : conf
  const present = new Map()
  for (const p of c.participants || []) if (!p.leftAt) present.set(String(p.userId), p.name)
  const manage = canManage(c, me)
  return {
    _id: String(c._id),
    title: c.title,
    description: c.description || '',
    mode: c.mode || 'video',
    audience: { type: c.audience?.type || 'invite', classNames: c.audience?.classNames || [] },
    hostName: c.hostName,
    hostKind: c.hostKind,
    status: isOver(c, now) ? 'ended' : c.status,
    startsAt: c.startsAt || null,
    startedAt: c.startedAt || null,
    endedAt: c.endedAt || null,
    createdAt: c.createdAt,
    inRoom: [...present.values()],
    isHost: isHost(c, me),
    canManage: manage,
    joinCode: manage ? c.joinCode || null : undefined,
  }
}

// The audience's live rooms (socket.js), to tell them a conference changed.
function roomsFor(conf) {
  const type = conf.audience?.type
  if (type === 'everyone') return ['role:student', 'role:teacher']
  if (type === 'students') return ['role:student']
  if (type === 'teachers') return ['role:teacher']
  return []
}
async function classMemberRooms(conf) {
  if (conf.audience?.type !== 'classes') return []
  const classes = await AchiClass.find({ _id: { $in: conf.audience.classIds } }).select('students classTeacher').lean()
  const ids = new Set()
  for (const c of classes) {
    for (const s of c.students || []) ids.add(String(s))
    if (c.classTeacher) ids.add(String(c.classTeacher))
  }
  return [...ids].map((id) => `user:${id}`)
}

// Name shown in the room for a socket's signed-in user.
async function displayName(auth) {
  if (auth.kind === 'admin') {
    const u = await AdminUser.findById(auth.id).select('displayName username').lean()
    return u ? u.displayName || u.username : null
  }
  const M = auth.kind === 'student' ? Student : auth.kind === 'teacher' ? Teacher : null
  if (!M) return null
  const u = await M.findById(auth.id).select('firstName lastName').lean()
  return u ? [u.firstName, u.lastName].filter(Boolean).join(' ') : null
}

module.exports = {
  AUDIENCES, MODES, MAX_LIVE_MS, newJoinCode, normaliseCode, whoIs, canCreate, audiencesFor,
  canManage, canSee, inAudience, isOver, joinState, readCreate, view, roomsFor, classMemberRooms, displayName,
}
