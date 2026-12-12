/**
 * /api/conferences — live group calls and video calls (Chat → Live Conference)
 *
 * GET    /             — conferences open to me (my audience, ones I host, ones
 *                        I joined with a code), newest first; ?ended=1 adds the
 *                        recently ended ones
 * GET    /options      — what I may create: { canCreate, audiences, classes }
 * POST   /             — teachers and admins: { title, description, mode:
 *                        'audio'|'video', audience: { type, classIds },
 *                        startsAt? } → 201 with its join code
 * POST   /join         — { code } → the conference, and I'm added to its
 *                        invited list (so it stays in my list)
 * GET    /:id          — one conference, if it's open to me
 * POST   /:id/start    — host: start a scheduled conference now
 * POST   /:id/end      — host (or management): end it for everyone
 * POST   /:id/code     — host: new join code (the old one stops working)
 *
 * Who may pick which audience, and who may join, lives in utils/conferences.js.
 * Live audio/video itself is not built yet (the app shows "Coming soon");
 * socket.js keeps the room presence and in-room text chat.
 */
const express  = require('express')
const mongoose = require('mongoose')
const { Conference, AchiClass } = require('../schema')
const { requireUser, rateLimit } = require('../middleware/auth')
const C = require('../utils/conferences')
const router   = express.Router()

const send500 = (res, err) => { console.error('conferences:', err.message); res.status(500).json({ error: 'Server error' }) }

// Every route needs a signed-in person; load what the rules need about them.
router.use(requireUser(), async (req, res, next) => {
  try {
    req.me = await C.whoIs(req.auth)
    if (!req.me) return res.status(401).json({ error: 'Please sign in again.' })
    next()
  } catch (err) { send500(res, err) }
})

// Tell the audience (and anyone in it right now) that the list changed.
async function notify(conf) {
  try {
    const { emitToRoom } = require('../socket')
    const rooms = [...C.roomsFor(conf), ...(await C.classMemberRooms(conf)), `user:${conf.hostId}`]
    for (const r of new Set(rooms)) emitToRoom(r, 'conferences-changed', { _id: String(conf._id) })
  } catch (err) { console.error('conference notify failed:', err.message) }
}

async function withCode(fields) {
  for (let i = 0; i < 5; i++) {
    try { return await Conference.create({ ...fields, joinCode: C.newJoinCode() }) } catch (err) {
      if (err?.code !== 11000) throw err   // a code clash: try another
    }
  }
  throw new Error('Could not make a join code')
}

router.get('/', async (req, res) => {
  try {
    const since = new Date(Date.now() - (req.query.ended ? 7 * 24 : 30) * 60 * 60 * 1000)
    const list = await Conference.find({
      $or: [{ status: { $in: ['live', 'scheduled'] } }, { endedAt: { $gte: since } }],
    }).sort({ startedAt: -1, createdAt: -1 }).limit(300).lean()
    const now = new Date()
    const mine = list.filter((c) => C.canSee(c, req.me)).map((c) => C.view(c, req.me, now))
    res.json(req.query.ended ? mine : mine.filter((c) => c.status !== 'ended'))
  } catch (err) { send500(res, err) }
})

router.get('/options', async (req, res) => {
  try {
    const audiences = C.audiencesFor(req.me)
    const classes = audiences.includes('classes')
      ? (await AchiClass.find().select('name yearGroup department students').sort({ yearGroup: 1, name: 1 }).lean())
        .map((c) => ({ _id: String(c._id), name: c.name, yearGroup: c.yearGroup, department: c.department, size: (c.students || []).length }))
      : []
    res.json({ canCreate: C.canCreate(req.me), audiences, classes, modes: C.MODES })
  } catch (err) { send500(res, err) }
})

router.post('/', rateLimit({ windowMs: 60 * 60 * 1000, max: 30, name: 'conference-create', key: (req) => `conf:${req.auth?.id}` }), async (req, res) => {
  try {
    if (!C.canCreate(req.me)) return res.status(403).json({ error: 'Only teachers and admins can start a conference' })
    const fields = await C.readCreate(req.body, req.me)
    if (fields.error) return res.status(400).json({ error: fields.error })
    const conf = await withCode(fields)
    notify(conf)
    res.status(201).json(C.view(conf, req.me))
  } catch (err) { send500(res, err) }
})

// Codes are short, so guessing is slowed down.
router.post('/join', rateLimit({ windowMs: 15 * 60 * 1000, max: 20, name: 'conference-join', key: (req) => `confjoin:${req.auth?.id}` }), async (req, res) => {
  try {
    const code = C.normaliseCode(req.body?.code)
    if (!code) return res.status(400).json({ error: 'A join code has 8 letters and numbers, like K7QM-4XR2' })
    const conf = await Conference.findOne({ joinCode: code })
    if (!conf || C.isOver(conf)) return res.status(404).json({ error: 'No conference uses that code. Check it with the host.' })
    if (!conf.invited.some((i) => String(i) === req.me.id)) {
      conf.invited.push(req.me.id)
      await conf.save()
    }
    res.json(C.view(conf, req.me))
  } catch (err) { send500(res, err) }
})

async function load(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) { res.status(400).json({ error: 'Invalid ID' }); return null }
  const conf = await Conference.findById(req.params.id)
  if (!conf || !C.canSee(conf, req.me)) { res.status(404).json({ error: 'Conference not found' }); return null }
  return conf
}

router.get('/:id', async (req, res) => {
  try {
    const conf = await load(req, res)
    if (conf) res.json(C.view(conf, req.me))
  } catch (err) { send500(res, err) }
})

router.post('/:id/start', async (req, res) => {
  try {
    const conf = await load(req, res)
    if (!conf) return
    if (!C.canManage(conf, req.me)) return res.status(403).json({ error: 'Only the host can start it' })
    if (C.isOver(conf)) return res.status(409).json({ error: 'This conference has ended' })
    if (conf.status !== 'live') {
      conf.status = 'live'
      conf.startedAt = new Date()
      await conf.save()
      notify(conf)
    }
    res.json(C.view(conf, req.me))
  } catch (err) { send500(res, err) }
})

router.post('/:id/end', async (req, res) => {
  try {
    const conf = await load(req, res)
    if (!conf) return
    if (!C.canManage(conf, req.me)) return res.status(403).json({ error: 'Only the host can end it' })
    if (!['ended', 'cancelled'].includes(conf.status)) {
      const now = new Date()
      conf.status = conf.status === 'scheduled' ? 'cancelled' : 'ended'
      conf.endedAt = now
      conf.endedBy = req.me.name
      if (conf.startedAt) conf.duration = Math.round((now - conf.startedAt) / 1000)
      for (const p of conf.participants) if (!p.leftAt) { p.leftAt = now; p.duration = Math.round((now - p.joinedAt) / 1000) }
      conf.joinCode = undefined
      await conf.save()
      try { require('../socket').closeConference(String(conf._id), req.me.name) } catch { /* no socket server in tests */ }
      notify(conf)
    }
    res.json(C.view(conf, req.me))
  } catch (err) { send500(res, err) }
})

router.post('/:id/code', async (req, res) => {
  try {
    const conf = await load(req, res)
    if (!conf) return
    if (!C.canManage(conf, req.me)) return res.status(403).json({ error: 'Only the host can change the code' })
    if (C.isOver(conf)) return res.status(409).json({ error: 'This conference has ended' })
    for (let i = 0; i < 5; i++) {
      conf.joinCode = C.newJoinCode()
      try { await conf.save(); break } catch (err) { if (err?.code !== 11000 || i === 4) throw err }
    }
    res.json(C.view(conf, req.me))
  } catch (err) { send500(res, err) }
})

module.exports = router
