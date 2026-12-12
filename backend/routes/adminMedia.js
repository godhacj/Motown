/**
 * adminMedia.js — /api/admin/media/*
 *
 * The Media portal owns all public-facing content: Gallery, Page posts,
 * campus Map locations and the Badge (campus highlights).
 *
 * Gallery
 *   GET    /gallery                       — list (?category=&published=&q=)
 *   POST   /gallery                       — create
 *   PATCH  /gallery/:id                   — update
 *   DELETE /gallery/:id                   — unpublish; ?hard=true deletes permanently
 *   DELETE /gallery/:id/comments/:cid     — remove one comment
 * Page posts
 *   GET    /posts                         — list (?category=&published=&q=)
 *   POST   /posts                         — create
 *   PATCH  /posts/:id                     — update
 *   DELETE /posts/:id                     — unpublish; ?hard=true deletes permanently
 *   DELETE /posts/:id/comments/:cid       — remove one comment
 * Teacher submissions
 *   GET    /submissions?state=pending|approved|rejected
 *   POST   /submissions/:kind/:id/review      — { decision, note }  (kind: posts|gallery|announcements)
 *   Announcements from teachers and other offices wait here too; approving
 *   one publishes it at once and sends the usual notifications.
 * Map
 *   GET    /map                           — list all locations (incl. hidden)
 *   POST   /map                           — create
 *   PATCH  /map/:id                       — update
 *   DELETE /map/:id                       — delete permanently
 * About page
 *   GET    /about                         — { profile } (null until first saved)
 *   PUT    /about                         — replace the whole page (utils/aboutProfile.js)
 * Announcements (school-wide notices; private clearance notices are left to
 * the Domestic / Accounts portals and never appear here)
 *   GET    /announcements                  — all, newest first
 *   POST   /announcements                  — create
 *   PATCH  /announcements/:id              — update
 *   DELETE /announcements/:id              — delete
 * Badge (campus highlights — 8 fixed key slots, order 0–7)
 *   GET    /highlights                    — list all 8 slots
 *   PUT    /highlights/:order             — create or replace the slot
 *                                            (body: title, description, image, sound?)
 */

const express  = require('express')
const mongoose = require('mongoose')
const { GalleryItem, PagePost, MapLocation, CampusHighlight, Approval, Reaction, Announcement, SchoolProfile } = require('../schema')
const { cleanAbout } = require('../utils/aboutProfile')
const { announceLater } = require('../utils/announce')

// Let a teacher or student who is online know Media has answered their
// announcement (the Announcements page and the app-wide alert pick it up).
function tellSender(doc, decision, note) {
  if (!doc.authorId || !['teacher', 'student'].includes(doc.submission?.fromKind || (doc.submission?.teacherId ? 'teacher' : ''))) return
  try {
    require('../socket').emitToRoom(`user:${doc.authorId}`, 'announcement-review', {
      _id: String(doc._id), title: doc.title, decision, note: note || '',
    })
  } catch (err) { console.error('review notice failed:', err.message) }
}
const { requireAdminPortal } = require('../middleware/adminAuth')

const router = express.Router()
router.use(requireAdminPortal('media'))

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Strip fields clients must never set directly.
function clean(body = {}) {
  const { _id, __v, createdAt, updatedAt, comments, likeCount, saveCount, shareCount, ...safe } = body
  return safe
}

function validId(req, res, next) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' })
  next()
}

// Mongoose validation / duplicate-key errors are the client's fault → 400.
function sendError(res, err) {
  if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ error: err.message })
  if (err.code === 11000) return res.status(409).json({ error: 'A record with that unique value already exists' })
  console.error(err)
  res.status(500).json({ error: err.message })
}

// Shared list/create/update/delete for Gallery and Page posts.
function contentRoutes(path, Model, { sortField, searchFields, label }) {
  router.get(`/${path}`, async (req, res) => {
    try {
      // Teacher submissions still in review live in the Submissions queue.
      const filter = { 'submission.state': { $nin: ['pending', 'rejected'] } }
      if (req.query.category) filter.category = req.query.category
      if (req.query.published !== undefined && req.query.published !== '') filter.isPublished = req.query.published === 'true'
      if (req.query.q) {
        const rx = new RegExp(escapeRegex(String(req.query.q)), 'i')
        filter.$or = searchFields.map((f) => ({ [f]: rx }))
      }
      const items = await Model.find(filter).sort({ [sortField]: -1 }).limit(500).lean()
      res.json({ count: items.length, items })
    } catch (err) { sendError(res, err) }
  })

  router.post(`/${path}`, async (req, res) => {
    try {
      const item = await Model.create(clean(req.body))
      res.status(201).json(item)
    } catch (err) { sendError(res, err) }
  })

  router.patch(`/${path}/:id`, validId, async (req, res) => {
    try {
      const item = await Model.findByIdAndUpdate(req.params.id, { $set: clean(req.body) }, { new: true, runValidators: true }).lean()
      if (!item) return res.status(404).json({ error: `${label} not found` })
      res.json(item)
    } catch (err) { sendError(res, err) }
  })

  router.delete(`/${path}/:id`, validId, async (req, res) => {
    try {
      if (req.query.hard === 'true') {
        const item = await Model.findByIdAndDelete(req.params.id).lean()
        if (!item) return res.status(404).json({ error: `${label} not found` })
        await Reaction.deleteMany({ targetId: item._id })
        return res.json({ message: `${label} deleted`, id: req.params.id })
      }
      const item = await Model.findByIdAndUpdate(req.params.id, { $set: { isPublished: false } }, { new: true }).lean()
      if (!item) return res.status(404).json({ error: `${label} not found` })
      res.json({ message: `${label} unpublished`, item })
    } catch (err) { sendError(res, err) }
  })

  router.delete(`/${path}/:id/comments/:cid`, validId, async (req, res) => {
    try {
      const item = await Model.findByIdAndUpdate(
        req.params.id,
        { $pull: { comments: { _id: req.params.cid } } },
        { new: true }
      ).lean()
      if (!item) return res.status(404).json({ error: `${label} not found` })
      res.json(item)
    } catch (err) { sendError(res, err) }
  })
}

contentRoutes('gallery', GalleryItem, { sortField: 'createdAt',   searchFields: ['title', 'description', 'publisher', 'location'], label: 'Gallery item' })
contentRoutes('posts',   PagePost,    { sortField: 'publishedAt', searchFields: ['title', 'body', 'author', 'excerpt'],           label: 'Post' })

// ── Teacher submissions ───────────────────────────────────────────────────────

const SUBMISSION_MODELS = { posts: PagePost, gallery: GalleryItem, announcements: Announcement }

router.get('/submissions', async (req, res) => {
  try {
    const state = ['pending', 'approved', 'rejected'].includes(req.query.state) ? req.query.state : 'pending'
    const filter = { 'submission.state': state }
    const pendingOnly = { 'submission.state': 'pending' }
    const [posts, gallery, announcements, pendingPosts, pendingGallery, pendingAnn] = await Promise.all([
      PagePost.find(filter).select('-comments').sort({ 'submission.submittedAt': -1 }).limit(200).lean(),
      GalleryItem.find(filter).select('-comments').sort({ 'submission.submittedAt': -1 }).limit(200).lean(),
      Announcement.find(filter).sort({ 'submission.submittedAt': -1 }).limit(200).lean(),
      PagePost.countDocuments(pendingOnly),
      GalleryItem.countDocuments(pendingOnly),
      Announcement.countDocuments(pendingOnly),
    ])
    const items = [
      ...posts.map((p) => ({ ...p, kind: 'posts' })),
      ...gallery.map((g) => ({ ...g, kind: 'gallery' })),
      ...announcements.map((a) => ({ ...a, kind: 'announcements' })),
    ].sort((a, b) => new Date(b.submission?.submittedAt || 0) - new Date(a.submission?.submittedAt || 0))
    res.json({ state, count: items.length, pending: pendingPosts + pendingGallery + pendingAnn, items })
  } catch (err) { sendError(res, err) }
})

router.post('/submissions/:kind/:id/review', validId, async (req, res) => {
  try {
    const Model = SUBMISSION_MODELS[req.params.kind]
    if (!Model) return res.status(404).json({ error: 'Unknown content type' })
    const { decision } = req.body
    const note = String(req.body.note || '').trim()
    if (!['approved', 'rejected'].includes(decision)) return res.status(400).json({ error: 'decision must be "approved" or "rejected"' })
    if (decision === 'rejected' && !note) return res.status(400).json({ error: 'Tell the sender what to change' })

    const doc = await Model.findById(req.params.id)
    if (!doc?.submission) return res.status(404).json({ error: 'Submission not found' })
    if (doc.submission.state !== 'pending') return res.status(409).json({ error: `Already ${doc.submission.state}` })

    const user = req.adminUser
    const now = new Date()
    const approvalId = doc.submission.approvalId
    doc.submission.state = decision
    doc.submission.reviewNote = note || undefined
    doc.submission.reviewedAt = now
    doc.submission.reviewedBy = user.displayName || user.username
    doc.markModified('submission')
    if (decision === 'approved') {
      doc.isPublished = true
      if (req.params.kind === 'posts' || req.params.kind === 'announcements') doc.publishedAt = now
    }
    await doc.save()
    if (decision === 'approved' && req.params.kind === 'announcements') announceLater(doc)
    if (req.params.kind === 'announcements') tellSender(doc, decision, note)

    if (approvalId) {
      const approval = await Approval.findById(approvalId)
      if (approval?.status === 'pending') {
        Object.assign(approval, { status: decision, decidedBy: user._id, decidedAt: now, note })
        const step = approval.chain?.find((s) => s.status === 'pending')
        if (step) Object.assign(step, { status: decision, decidedBy: user._id, decidedAt: now, note })
        approval.markModified('chain')
        await approval.save()
      }
    }
    res.json({ ...doc.toObject(), kind: req.params.kind })
  } catch (err) { sendError(res, err) }
})

// ── Map ───────────────────────────────────────────────────────────────────────

const slugify = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)

function cleanLocation(body) {
  const data = clean(body)
  if (data.coords !== undefined) {
    const coords = Array.isArray(data.coords) ? data.coords.map(Number) : []
    if (coords.length !== 2 || coords.some((n) => !Number.isFinite(n)) || Math.abs(coords[0]) > 90 || Math.abs(coords[1]) > 180) {
      const e = new Error('Coordinates must be [latitude, longitude]'); e.name = 'ValidationError'; throw e
    }
    data.coords = coords
  }
  if (data.images !== undefined) {
    if (!Array.isArray(data.images) || data.images.length > MAX_PLACE_PHOTOS || data.images.some((u) => typeof u !== 'string' || !u.trim() || u.length > 500)) {
      throw invalid(`Up to ${MAX_PLACE_PHOTOS} photos per place`)
    }
    data.images = data.images.map((u) => u.trim())
  }
  if (data.hours !== undefined) data.hours = cleanHours(data.hours)
  for (const k of ['hoursNote', 'contact']) {
    if (data[k] === undefined) continue
    data[k] = String(data[k] ?? '').trim()
    if (data[k].length > 200) throw invalid(`${k === 'contact' ? 'Contact' : 'Hours note'} must be 200 characters or fewer`)
  }
  return data
}

const MAX_PLACE_PHOTOS = 8
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
const invalid = (msg) => Object.assign(new Error(msg), { name: 'ValidationError' })

// Opening hours: [{ days: [0-6], open: 'HH:MM', close: 'HH:MM' }], close after open.
function cleanHours(hours) {
  if (!Array.isArray(hours)) throw invalid('Opening hours must be a list of rows')
  if (hours.length > 14) throw invalid('Up to 14 opening-hours rows')
  return hours.map((h) => {
    const days = [...new Set((Array.isArray(h?.days) ? h.days : []).map(Number))].sort()
    if (!days.length) throw invalid('Each opening-hours row needs at least one day')
    if (days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw invalid('Days must be 0 (Sunday) to 6 (Saturday)')
    if (!HHMM.test(h.open || '') || !HHMM.test(h.close || '')) throw invalid('Opening hours must be times like 07:30')
    if (h.close <= h.open) throw invalid('Closing time must be after opening time')
    return { days, open: h.open, close: h.close }
  })
}

router.get('/map', async (req, res) => {
  try {
    const items = await MapLocation.find({}).sort({ name: 1 }).lean()
    res.json({ count: items.length, items })
  } catch (err) { sendError(res, err) }
})

router.post('/map', async (req, res) => {
  try {
    const data = cleanLocation(req.body)
    if (!data.locationId) data.locationId = `${slugify(data.name) || 'location'}-${Date.now().toString(36)}`
    const item = await MapLocation.create(data)
    res.status(201).json(item)
  } catch (err) { sendError(res, err) }
})

router.patch('/map/:id', validId, async (req, res) => {
  try {
    const { locationId, ...data } = cleanLocation(req.body) // locationId is a stable public key
    const item = await MapLocation.findByIdAndUpdate(req.params.id, { $set: data }, { new: true, runValidators: true }).lean()
    if (!item) return res.status(404).json({ error: 'Location not found' })
    res.json(item)
  } catch (err) { sendError(res, err) }
})

router.delete('/map/:id', validId, async (req, res) => {
  try {
    const item = await MapLocation.findByIdAndDelete(req.params.id).lean()
    if (!item) return res.status(404).json({ error: 'Location not found' })
    res.json({ message: 'Location deleted', id: req.params.id })
  } catch (err) { sendError(res, err) }
})

// ── About page ────────────────────────────────────────────────────────────────
// One SchoolProfile document holds the whole page; saving replaces it.

router.get('/about', async (req, res) => {
  try {
    const profile = await SchoolProfile.findOne().select('-__v').lean()
    res.json({ profile: profile || null })
  } catch (err) { sendError(res, err) }
})

router.put('/about', async (req, res) => {
  try {
    const data = cleanAbout(req.body)
    data.updatedBy = req.adminUser?.displayName || req.adminUser?.username || 'Media'
    const profile = await SchoolProfile.findOneAndUpdate({}, { $set: data }, { upsert: true, new: true, runValidators: true }).select('-__v').lean()
    res.json({ profile })
  } catch (err) { sendError(res, err) }
})

// ── Announcements ─────────────────────────────────────────────────────────────

const ANN_PRIORITIES = Announcement.schema.path('priority').enumValues
const ANN_AUDIENCES = Announcement.schema.path('audience').caster.enumValues
// Clearance reminders carry a "private:<studentId>" attachment; Media never touches them.
const NOT_PRIVATE = { 'attachments.name': { $not: /^private:/ } }
// Submissions still under review (or sent back) live in the Submissions tab, not here.
const REVIEWED = { 'submission.state': { $nin: ['pending', 'rejected'] } }

function announcementFields(body, { partial }) {
  const out = {}
  const has = (k) => !partial || body[k] !== undefined
  const fail = (m) => { const e = new Error(m); e.name = 'ValidationError'; throw e }
  if (has('title')) { out.title = String(body.title || '').trim().slice(0, 160); if (!out.title) fail('Give the announcement a title') }
  if (has('content')) { out.content = String(body.content || '').trim().slice(0, 5000); if (!out.content) fail('Write the announcement text') }
  if (body.priority !== undefined) { if (!ANN_PRIORITIES.includes(body.priority)) fail(`Priority must be ${ANN_PRIORITIES.join(', ')}`); out.priority = body.priority }
  if (body.audience !== undefined) {
    const list = [].concat(body.audience).filter((a) => ANN_AUDIENCES.includes(a))
    out.audience = list.length ? [...new Set(list)] : ['all']
  }
  for (const k of ['publishedAt', 'expiresAt']) {
    if (body[k] === undefined) continue
    if (!body[k]) { out[k] = k === 'publishedAt' ? new Date() : null; continue }
    const d = new Date(body[k])
    if (isNaN(d)) fail(`${k === 'publishedAt' ? 'Publish' : 'Expiry'} date is not valid`)
    out[k] = d
  }
  if (out.expiresAt && out.publishedAt && out.expiresAt <= out.publishedAt) fail('Expiry must be after the publish date')
  if (body.isPublished !== undefined) out.isPublished = !!body.isPublished
  if (body.isPinned !== undefined) out.isPinned = !!body.isPinned
  if (body.image !== undefined) {
    if (body.image && !/^(https?:\/\/|\/)/.test(body.image)) fail('Upload an image or paste an image URL')
    out.attachments = body.image ? [{ name: 'image', url: body.image, type: 'image' }] : []
  }
  return out
}

router.get('/announcements', async (req, res) => {
  try {
    const [items, privateCount] = await Promise.all([
      Announcement.find({ ...NOT_PRIVATE, ...REVIEWED }).sort({ isPinned: -1, publishedAt: -1 }).limit(500).lean(),
      Announcement.countDocuments({ 'attachments.name': /^private:/ }),
    ])
    res.json({ count: items.length, privateCount, priorities: ANN_PRIORITIES, audiences: ANN_AUDIENCES, items })
  } catch (err) { sendError(res, err) }
})

router.post('/announcements', async (req, res) => {
  try {
    const u = req.adminUser
    const data = announcementFields(req.body, { partial: false })
    const item = await Announcement.create({
      priority: 'medium', audience: ['all'], publishedAt: new Date(), isPublished: true,
      ...data,
      authorName: String(req.body.authorName || '').trim().slice(0, 120) || u.displayName || u.username,
    })
    announceLater(item)   // scheduled ones are announced by the sweep when they go live
    res.status(201).json(item)
  } catch (err) { sendError(res, err) }
})

router.patch('/announcements/:id', validId, async (req, res) => {
  try {
    const item = await Announcement.findOne({ _id: req.params.id, ...NOT_PRIVATE, ...REVIEWED })
    if (!item) return res.status(404).json({ error: 'Announcement not found' })
    const data = announcementFields(req.body, { partial: true })
    if (req.body.authorName !== undefined) data.authorName = String(req.body.authorName || '').trim().slice(0, 120) || item.authorName
    Object.assign(item, data)
    if (item.expiresAt && item.publishedAt && item.expiresAt <= item.publishedAt) {
      return res.status(400).json({ error: 'Expiry must be after the publish date' })
    }
    await item.save()
    announceLater(item)
    res.json(item.toObject())
  } catch (err) { sendError(res, err) }
})

router.delete('/announcements/:id', validId, async (req, res) => {
  try {
    const item = await Announcement.findOneAndDelete({ _id: req.params.id, ...NOT_PRIVATE }).lean()
    if (!item) return res.status(404).json({ error: 'Announcement not found' })
    res.json({ deleted: true, id: req.params.id })
  } catch (err) { sendError(res, err) }
})

// ── Badge highlights ──────────────────────────────────────────────────────────

router.get('/highlights', async (req, res) => {
  try {
    const items = await CampusHighlight.find({}).sort({ order: 1 }).lean()
    res.json({ count: items.length, items })
  } catch (err) { sendError(res, err) }
})

router.put('/highlights/:order', async (req, res) => {
  try {
    const order = Number(req.params.order)
    if (!Number.isInteger(order) || order < 0 || order > 7) return res.status(400).json({ error: 'Slot must be 0–7' })
    const { title, description = '', image } = req.body
    if (!title?.trim()) return res.status(400).json({ error: 'Title is required' })
    if (!image) return res.status(400).json({ error: 'An image is required' })
    // sound: a URL from POST /api/media/upload/badge-audio; '' or null removes
    // it (the key goes back to its built-in note); left out, it's unchanged.
    const update = { $set: { order, title: title.trim(), description, image } }
    if ('sound' in req.body) {
      const sound = typeof req.body.sound === 'string' ? req.body.sound.trim() : ''
      if (sound && (sound.length > 500 || !/^(https:\/\/res\.cloudinary\.com\/|\/media\/)\S+$/.test(sound)))
        return res.status(400).json({ error: 'Upload the sound first, then save' })
      if (sound) update.$set.sound = sound
      else update.$unset = { sound: 1 }
    }
    const item = await CampusHighlight.findOneAndUpdate(
      { order },
      update,
      { new: true, upsert: true, runValidators: true }
    ).lean()
    res.json(item)
  } catch (err) { sendError(res, err) }
})

module.exports = router
