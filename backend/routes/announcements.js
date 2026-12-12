/**
 * /api/announcements
 *
 * GET    /          — published announcements. Private notices (clearance
 *                      reminders, tagged "private:<studentObjectId>") are only
 *                      returned to that student, or to admins.
 * GET    /mine      — the caller's own submissions and their review state
 * GET    /:id       — one announcement (same visibility rule)
 * POST   /          — teachers, students and admins; JSON or multipart (title,
 *                      content, priority, audience, media[] images). Only the
 *                      Media portal (and management) publish straight away;
 *                      anyone else's goes to Media for approval first
 *                      (/api/admin/media/submissions) and is answered 202.
 *                      Students send requests: for everyone or for students
 *                      only, low or medium priority, at most
 *                      STUDENT_OPEN_LIMIT waiting at once.
 * PATCH  /:id       — Media, or the poster while it is still awaiting review
 *                      or has changes requested (an edit sends it back for review)
 * PATCH  /:id/pin   — Media: toggle pinned
 * DELETE /:id       — Media, or the poster while it isn't published
 */
const express = require('express')
const mongoose = require('mongoose')
const { Announcement, AdminUser, Approval, Student } = require('../schema')
const upload = require('../middleware/upload')
const { requireUser } = require('../middleware/auth')
const { announceLater } = require('../utils/announce')
const router  = express.Router()

const PRIORITY_ALIAS = { low: 'low', medium: 'medium', normal: 'medium', high: 'high', urgent: 'high' }
const AUDIENCES = ['all', 'students', 'teachers', 'admins', 'parents']
// Students may ask to announce to the whole school or to students, never
// higher than medium priority (Media can raise it once it's published).
const STUDENT_AUDIENCES = ['all', 'students']
const STUDENT_PRIORITIES = ['low', 'medium']
const STUDENT_OPEN_LIMIT = 3
const privateOwner = (a) => (a.attachments || []).map((x) => x?.name || '').find((n) => n.startsWith('private:'))?.slice(8)

function visibleTo(req) {
  return (a) => {
    const owner = privateOwner(a)
    if (!owner) return true
    return req.auth?.kind === 'admin' || (req.auth?.kind === 'student' && req.auth.id === owner)
  }
}

router.get('/', async (req, res) => {
  try {
    const now = new Date()
    const filter = {
      isPublished: true,
      publishedAt: { $lte: now },                                       // not scheduled for later
      $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }], // not expired
    }
    if (req.query.audience) filter.audience = { $in: [req.query.audience, 'all'] }
    if (req.query.priority) filter.priority = req.query.priority
    const items = await Announcement.find(filter).sort({ isPinned: -1, publishedAt: -1 }).lean()
    res.json(items.filter(visibleTo(req)))
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// Media (or management) publish directly; everyone else is reviewed by Media.
const PUBLISHER_PORTALS = ['media', 'management']
async function isPublisher(req) {
  if (req.auth?.kind !== 'admin') return false
  const u = await AdminUser.findById(req.auth.id).select('portal').lean()
  return !!u && PUBLISHER_PORTALS.includes(u.portal)
}
const requirePublisher = async (req, res, next) => {
  try {
    if (await isPublisher(req)) return next()
    res.status(403).json({ error: 'Only the Media team can do this' })
  } catch (err) { res.status(500).json({ error: err.message }) }
}

const USER_TYPE = { teacher: 'teacher', student: 'student', admin: 'adminUser' }

function openApproval(item, req) {
  return Approval.create({
    kind: 'media_post',
    approverPortal: 'media',
    payload: { type: 'announcements', itemId: item._id, title: item.title },
    requestedBy: { userType: USER_TYPE[req.auth.kind] || 'adminUser', id: req.auth.id, name: req.auth.name },
    chain: [{ portal: 'media', status: 'pending' }],
  })
}

// The caller's own submissions (newest first), so they can follow the review.
router.get('/mine', requireUser('teacher', 'student', 'admin'), async (req, res) => {
  try {
    const items = await Announcement.find({ authorId: req.auth.id, submission: { $exists: true } })
      .sort({ 'submission.submittedAt': -1 }).limit(50).lean()
    res.json(items)
  } catch (err) { res.status(500).json({ error: err.message }) }
})

router.get('/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' })
    const item = await Announcement.findById(req.params.id).lean()
    if (!item || !visibleTo(req)(item)) return res.status(404).json({ error: 'Not found' })
    res.json(item)
  } catch (err) { res.status(500).json({ error: err.message }) }
})

const media = (req, res, next) => {
  if (!req.is('multipart/form-data')) return next()
  req.uploadFolder = 'announcements'
  upload.array('media', 4)(req, res, (err) => (err ? res.status(400).json({ error: err.message }) : next()))
}

// A student's audience and priority, or an error message.
function studentChoices(audience, priority) {
  if (audience.some((a) => !STUDENT_AUDIENCES.includes(a))) return { error: 'Students can only announce to everyone or to students' }
  return { audience, priority: STUDENT_PRIORITIES.includes(priority) ? priority : 'medium' }
}

async function studentClassOf(id) {
  const s = await Student.findById(id).select('classLevel house').lean()
  return [s?.classLevel, s?.house].filter(Boolean).join(' · ') || undefined
}

router.post('/', requireUser('teacher', 'student', 'admin'), media, async (req, res) => {
  try {
    const b = req.body || {}
    const title = String(b.title || '').trim().slice(0, 160)
    const content = String(b.content || '').trim().slice(0, 20000)
    if (!title || !content) return res.status(400).json({ error: 'Title and content are required' })
    let audience = [].concat(b.audience || 'all').flatMap((x) => String(x).split(',')).map((x) => x.trim().toLowerCase()).filter((x) => AUDIENCES.includes(x))
    let priority = PRIORITY_ALIAS[String(b.priority || '').toLowerCase()] || 'medium'
    const isStudent = req.auth.kind === 'student'
    if (isStudent) {
      const pick = studentChoices(audience, priority)
      if (pick.error) return res.status(400).json({ error: pick.error })
      ;({ audience, priority } = pick)
      const open = await Announcement.countDocuments({ authorId: req.auth.id, 'submission.state': { $in: ['pending', 'rejected'] } })
      if (open >= STUDENT_OPEN_LIMIT) {
        return res.status(429).json({ error: `You already have ${open} requests with the Media team. Wait for a reply, or withdraw one, before sending another.` })
      }
    }
    const attachments = (req.files || []).map((f) => ({ name: f.originalname, url: f.path, type: 'image' }))
    const direct = await isPublisher(req)
    const now = new Date()
    const item = new Announcement({
      title, content,
      priority,
      audience: audience.length ? audience : ['all'],
      authorId: req.auth.id,
      authorName: req.auth.name,
      isPublished: direct,
      publishedAt: now,
      attachments,
      ...(direct ? {} : {
        submission: {
          teacherId: req.auth.kind === 'teacher' ? req.auth.id : undefined,
          teacherName: req.auth.name,
          fromKind: isStudent ? 'student' : req.auth.kind === 'teacher' ? 'teacher' : 'office',
          ...(isStudent ? { studentId: req.auth.id, studentClass: await studentClassOf(req.auth.id) } : {}),
          state: 'pending',
          submittedAt: now,
        },
      }),
    })
    await item.validate()
    if (direct) {
      await item.save()
      announceLater(item)
      return res.status(201).json(item)
    }
    const approval = await openApproval(item, req)
    item.submission.approvalId = approval._id
    await item.save()
    res.status(202).json({ ...item.toObject(), pending: true })
  } catch (err) { res.status(400).json({ error: err.message }) }
})

// Media may change anything; a poster only their own item that isn't published yet.
async function ownOrMedia(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) { res.status(400).json({ error: 'Invalid ID' }); return null }
  const item = await Announcement.findById(req.params.id)
  if (!item) { res.status(404).json({ error: 'Not found' }); return null }
  if (await isPublisher(req)) return { item, media: true }
  if (String(item.authorId) !== req.auth.id) {
    res.status(403).json({ error: 'You can only change announcements you posted' }); return null
  }
  if (!item.submission || item.submission.state === 'approved') {
    res.status(409).json({ error: 'This is already published. Ask the Media team to change it.' }); return null
  }
  return { item, media: false }
}

router.patch('/:id/pin', requireUser('admin'), requirePublisher, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' })
    const item = await Announcement.findById(req.params.id)
    if (!item || privateOwner(item)) return res.status(404).json({ error: 'Not found' })
    item.isPinned = !item.isPinned
    await item.save()
    res.json(item)
  } catch (err) { res.status(400).json({ error: err.message }) }
})

router.patch('/:id', requireUser('teacher', 'student', 'admin'), async (req, res) => {
  try {
    const own = await ownOrMedia(req, res)
    if (!own) return
    const { item, media } = own
    // Publishing and pinning are Media's call.
    const keys = media ? ['title', 'content', 'priority', 'audience', 'isPublished', 'isPinned', 'expiresAt'] : ['title', 'content', 'priority', 'audience', 'expiresAt']
    for (const k of keys) {
      if (req.body[k] !== undefined) item[k] = req.body[k]
    }
    if (req.body.priority !== undefined) item.priority = PRIORITY_ALIAS[String(req.body.priority).toLowerCase()] || item.priority
    if (req.body.audience !== undefined) {
      const aud = [].concat(req.body.audience).map((x) => String(x).toLowerCase()).filter((x) => AUDIENCES.includes(x))
      item.audience = aud.length ? aud : ['all']
    }
    if (!media && req.auth.kind === 'student') {
      const pick = studentChoices(item.audience, item.priority)
      if (pick.error) return res.status(400).json({ error: pick.error })
      item.priority = pick.priority
    }
    if (!media && (!String(item.title || '').trim() || !String(item.content || '').trim())) {
      return res.status(400).json({ error: 'Title and content are required' })
    }
    if (!media && item.submission.state === 'rejected') {
      // Edited after changes were requested: back into the review queue.
      const approval = await openApproval(item, req)
      Object.assign(item.submission, { state: 'pending', submittedAt: new Date(), approvalId: approval._id })
      item.markModified('submission')
    }
    await item.save()
    if (media) announceLater(item)   // a draft just published, if it hasn't been announced
    res.json(item)
  } catch (err) { res.status(400).json({ error: err.message }) }
})

router.delete('/:id', requireUser('teacher', 'student', 'admin'), async (req, res) => {
  try {
    const own = await ownOrMedia(req, res)
    if (!own) return
    const { item } = own
    if (item.submission?.approvalId) {
      await Approval.updateOne(
        { _id: item.submission.approvalId, status: 'pending' },
        { $set: { status: 'rejected', note: 'Withdrawn by the poster', decidedAt: new Date() } }
      )
    }
    await item.deleteOne()
    res.json({ message: 'Deleted' })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

module.exports = router
