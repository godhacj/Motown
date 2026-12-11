/**
 * adminPlacements.js — /api/admin/placements/*
 *
 * Students posted to Achimota by the school placement system, and the
 * admission tokens they need to start the online application.
 * For the Student Data account (portal data, scope.mode student) and Management.
 *
 * GET    /summary                 counts + which delivery channels are live or demo
 * GET    /?q=&status=&programme=&residence=&contact=&year=&page=&limit=
 * GET    /:id                     one placement with its delivery history
 * POST   /                        add one placed student          { ...fields, generateToken? }
 * POST   /import                  bulk upsert from the placement list
 *                                  { rows: [...], placementYear?, generateTokens?, send?: ['sms','email'] }
 * PATCH  /:id                     edit details (not once the token has been used)
 * DELETE /:id                     remove (not once the token has been used)
 * POST   /tokens/generate         { ids?: [...] | all: true, regenerate?: bool }
 * POST   /tokens/reveal           { ids: [...] } → codes for printing slips (audited)
 * POST   /:id/collect             mark the token handed over at the office (audited)
 * POST   /send                    { ids?: [...] | all: true, channels: ['sms','email'], onlyUnsent?: bool }
 * GET    /outbox?channel=&page=   messages sent (or simulated, in demo mode)
 *
 * Token codes are never included in list or detail responses; they are
 * returned only by /tokens/generate, /tokens/reveal and /:id/collect, and
 * every reveal is written to the audit log.
 */
const express  = require('express')
const mongoose = require('mongoose')
const PlacedStudent = require('../models/PlacedStudent')
const OutboxMessage = require('../models/OutboxMessage')
const { AuditLog } = require('../schema')
const { requireAdminPortal } = require('../middleware/adminAuth')
const { parsePlacementRow, assignToken } = require('../utils/placement')
const { sendPlacementToken, deliveryStatus } = require('../utils/notify')

const router = express.Router()

router.use(requireAdminPortal('data'), (req, res, next) => {
  const u = req.adminUser
  if (u.portal === 'management' || u.scope?.mode === 'student') return next()
  res.status(403).json({ error: 'Placements are handled by the Student Data account or Management' })
})

const MAX_IMPORT = 5000
const MAX_BATCH = 2000
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const adminName = (req) => req.adminUser.displayName || req.adminUser.username
const fail = (status, message) => Object.assign(new Error(message), { status })

function sendError(res, err) {
  if (err.status) return res.status(err.status).json({ error: err.message })
  if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ error: err.message })
  if (err.code === 11000) return res.status(409).json({ error: 'A placed student with that JHS index number already exists' })
  console.error(err)
  res.status(500).json({ error: 'Server error' })
}

async function audit(req, entry) {
  const u = req.adminUser
  try {
    await AuditLog.create({ actor: { id: u._id, name: adminName(req), portal: u.portal }, collection: 'placements', ...entry })
  } catch (err) { console.error('audit log failed', err.message) }
}

// Hide the code; say only whether there is one.
function publicView(p) {
  const o = p.toObject ? p.toObject() : { ...p }
  const hasToken = !!o.token?.code
  o.token = { issued: hasToken, version: o.token?.version || 0, generatedAt: o.token?.generatedAt, generatedBy: o.token?.generatedBy, collectedAt: o.token?.collectedAt }
  const last = (ch) => [...(o.deliveries || [])].reverse().find((d) => d.channel === ch)
  o.lastSms = last('sms') || null
  o.lastEmail = last('email') || null
  return o
}

function listFilter(q) {
  const filter = {}
  if (q.status) filter.status = q.status
  if (q.programme) filter.programme = q.programme
  if (q.residence) filter.residence = q.residence
  if (q.gender) filter.gender = q.gender
  if (q.year) filter.placementYear = Number(q.year)
  if (q.contact === 'phone') filter.phone = { $nin: [null, ''] }
  if (q.contact === 'email') filter.email = { $nin: [null, ''] }
  if (q.contact === 'none') filter.$and = [{ $or: [{ phone: null }, { phone: '' }] }, { $or: [{ email: null }, { email: '' }] }]
  if (q.delivery === 'unsent') filter.deliveries = { $size: 0 }
  const text = String(q.q || '').trim()
  if (text) {
    const rx = new RegExp(escapeRegex(text), 'i')
    filter.$or = [{ fullName: rx }, { jhsIndex: rx }, { phone: rx }, { email: rx }, { jhsSchool: rx }]
  }
  return filter
}

// ids: [...] or all: true (+ the list filters, so "everyone I'm looking at").
function batchFilter(body) {
  if (Array.isArray(body.ids) && body.ids.length) {
    const ids = body.ids.filter((id) => mongoose.isValidObjectId(id))
    if (ids.length > MAX_BATCH) throw fail(400, `At most ${MAX_BATCH} at a time`)
    return { _id: { $in: ids } }
  }
  if (body.all) return listFilter(body.filters || {})
  throw fail(400, 'Choose some students first')
}

// ── Summary & list ────────────────────────────────────────────────────────────

router.get('/summary', async (req, res) => {
  try {
    const [byStatus, withPhone, withEmail, sentSms, sentEmail, collected, years] = await Promise.all([
      PlacedStudent.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
      PlacedStudent.countDocuments({ phone: { $nin: [null, ''] } }),
      PlacedStudent.countDocuments({ email: { $nin: [null, ''] } }),
      PlacedStudent.countDocuments({ 'deliveries.channel': 'sms', 'deliveries.status': { $in: ['sent', 'simulated'] } }),
      PlacedStudent.countDocuments({ 'deliveries.channel': 'email', 'deliveries.status': { $in: ['sent', 'simulated'] } }),
      PlacedStudent.countDocuments({ 'token.collectedAt': { $ne: null } }),
      PlacedStudent.distinct('placementYear'),
    ])
    const status = Object.fromEntries(byStatus.map((s) => [s._id, s.n]))
    const total = byStatus.reduce((n, s) => n + s.n, 0)
    res.json({
      total,
      awaitingToken: status['awaiting-token'] || 0,
      tokenIssued: status['token-issued'] || 0,
      applied: status.used || 0,
      withPhone, withEmail, sentSms, sentEmail, collected,
      years: years.filter(Boolean).sort((a, b) => b - a),
      delivery: deliveryStatus(),
    })
  } catch (err) { sendError(res, err) }
})

router.get('/outbox', async (req, res) => {
  try {
    const filter = {}
    if (['sms', 'email'].includes(req.query.channel)) filter.channel = req.query.channel
    if (mongoose.isValidObjectId(req.query.placement)) filter.placement = req.query.placement
    const limit = Math.min(Math.max(Number(req.query.limit) || 30, 1), 100)
    const page = Math.max(Number(req.query.page) || 1, 1)
    const [total, items] = await Promise.all([
      OutboxMessage.countDocuments(filter),
      OutboxMessage.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)
        .populate('placement', 'fullName jhsIndex').lean(),
    ])
    // Show the code in the outbox body only as **********: the outbox is a
    // record of what was sent, not a second place to read tokens from.
    const masked = items.map((m) => ({ ...m, body: m.body.replace(/\b[A-Z2-9]{5}-[A-Z2-9]{5}\b/g, '•••••-•••••') }))
    res.json({ total, page, pages: Math.max(1, Math.ceil(total / limit)), items: masked })
  } catch (err) { sendError(res, err) }
})

router.get('/', async (req, res) => {
  try {
    const filter = listFilter(req.query)
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200)
    const page = Math.max(Number(req.query.page) || 1, 1)
    const sort = req.query.sort === 'aggregate' ? { aggregate: 1, fullName: 1 } : { fullName: 1 }
    const [total, items] = await Promise.all([
      PlacedStudent.countDocuments(filter),
      PlacedStudent.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
    ])
    res.json({ total, page, pages: Math.max(1, Math.ceil(total / limit)), items: items.map(publicView) })
  } catch (err) { sendError(res, err) }
})

router.get('/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) throw fail(400, 'Invalid ID')
    const p = await PlacedStudent.findById(req.params.id).lean()
    if (!p) throw fail(404, 'Not found')
    res.json(publicView(p))
  } catch (err) { sendError(res, err) }
})

// ── Create / import / edit ────────────────────────────────────────────────────

router.post('/', async (req, res) => {
  try {
    const { value, error } = parsePlacementRow({ ...req.body, placementYear: req.body.placementYear || new Date().getFullYear() })
    if (error) throw fail(400, error)
    if (req.body.notes) value.notes = String(req.body.notes)
    let doc = await PlacedStudent.create({ ...value, importedBy: adminName(req) })
    let code = null
    if (req.body.generateToken !== false) {
      doc = await assignToken(PlacedStudent, doc._id, adminName(req))
      code = doc.token.code
      await audit(req, { action: 'token_generate', docId: String(doc._id), label: `${doc.fullName} (${doc.jhsIndex})` })
    }
    res.status(201).json({ placement: publicView(doc), code })
  } catch (err) { sendError(res, err) }
})

router.post('/import', async (req, res) => {
  try {
    const rows = Array.isArray(req.body.rows) ? req.body.rows : []
    if (!rows.length) throw fail(400, 'No rows to import')
    if (rows.length > MAX_IMPORT) throw fail(400, `At most ${MAX_IMPORT} rows per import`)
    const year = Number(req.body.placementYear) || new Date().getFullYear()
    const by = adminName(req)

    const errors = []
    const seen = new Set()
    const valid = []
    rows.forEach((row, i) => {
      const { value, error } = parsePlacementRow({ placementYear: year, ...row })
      if (error) return errors.push({ row: i + 1, error })
      if (seen.has(value.jhsIndex)) return errors.push({ row: i + 1, error: `Index ${value.jhsIndex} appears more than once in this file` })
      seen.add(value.jhsIndex)
      valid.push(value)
    })

    // Existing rows: update details, but never touch one whose token is used.
    const existing = await PlacedStudent.find({ jhsIndex: { $in: valid.map((v) => v.jhsIndex) } }).select('jhsIndex status').lean()
    const existingBy = new Map(existing.map((e) => [e.jhsIndex, e]))
    const ops = []
    let created = 0, updated = 0, skipped = 0
    for (const v of valid) {
      const cur = existingBy.get(v.jhsIndex)
      if (cur?.status === 'used') { skipped++; continue }
      if (cur) updated++; else created++
      ops.push({ updateOne: { filter: { jhsIndex: v.jhsIndex }, update: { $set: v, $setOnInsert: { importedBy: by, status: 'awaiting-token' } }, upsert: true } })
    }
    if (ops.length) await PlacedStudent.bulkWrite(ops, { ordered: false })

    // Optionally generate tokens for everyone in this file who has none.
    let generated = 0
    if (req.body.generateTokens !== false) {
      const need = await PlacedStudent.find({ jhsIndex: { $in: valid.map((v) => v.jhsIndex) }, status: 'awaiting-token' }).select('_id')
      for (const d of need) { await assignToken(PlacedStudent, d._id, by); generated++ }
    }

    // Optionally send right away to everyone in the file with contact details.
    const sent = { sms: 0, email: 0, failed: 0 }
    const channels = (req.body.send || []).filter((c) => ['sms', 'email'].includes(c))
    if (channels.length) {
      const toSend = await PlacedStudent.find({ jhsIndex: { $in: valid.map((v) => v.jhsIndex) }, status: 'token-issued' })
      for (const p of toSend) {
        for (const ch of channels) {
          const r = await deliver(p, ch, by)
          if (r === 'skip') continue
          if (r.status === 'failed') sent.failed++; else sent[ch]++
        }
      }
    }

    await audit(req, { action: 'placement_import', docId: String(year), label: `${created} added, ${updated} updated, ${generated} tokens` })
    res.json({ received: rows.length, created, updated, skipped, generated, sent, errors })
  } catch (err) { sendError(res, err) }
})

const EDITABLE = ['fullName', 'jhsIndex', 'gender', 'programme', 'residence', 'aggregate', 'jhsSchool', 'phone', 'email', 'placementYear']

router.patch('/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) throw fail(400, 'Invalid ID')
    const doc = await PlacedStudent.findById(req.params.id)
    if (!doc) throw fail(404, 'Not found')
    if (doc.status === 'used') throw fail(409, 'This student has already applied; edit their student record instead')
    const merged = Object.fromEntries(EDITABLE.map((k) => [k, k in req.body ? req.body[k] : doc[k]]))
    const { value, error } = parsePlacementRow(merged)
    if (error) throw fail(400, error)
    for (const k of EDITABLE) doc.set(k, value[k] ?? undefined)
    if ('notes' in req.body) doc.notes = String(req.body.notes || '')
    await doc.save()
    res.json(publicView(doc))
  } catch (err) { sendError(res, err) }
})

router.delete('/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) throw fail(400, 'Invalid ID')
    const doc = await PlacedStudent.findOneAndDelete({ _id: req.params.id, status: { $ne: 'used' } }).lean()
    if (!doc) throw fail(409, 'Not found, or this student has already applied')
    await audit(req, { action: 'delete', docId: String(doc._id), label: `${doc.fullName} (${doc.jhsIndex})`, before: { ...doc, token: undefined } })
    res.json({ deleted: true })
  } catch (err) { sendError(res, err) }
})

// ── Tokens ────────────────────────────────────────────────────────────────────

router.post('/tokens/generate', async (req, res) => {
  try {
    const filter = { ...batchFilter(req.body), status: req.body.regenerate ? { $ne: 'used' } : 'awaiting-token' }
    const docs = await PlacedStudent.find(filter).select('_id fullName jhsIndex').limit(MAX_BATCH).lean()
    const by = adminName(req)
    const out = []
    for (const d of docs) {
      const p = await assignToken(PlacedStudent, d._id, by)
      if (p) out.push({ _id: p._id, fullName: p.fullName, jhsIndex: p.jhsIndex, code: p.token.code })
    }
    if (out.length) await audit(req, { action: 'token_generate', docId: out.length === 1 ? String(out[0]._id) : `${out.length} students`, label: req.body.regenerate ? 'regenerated (old tokens revoked)' : 'generated' })
    res.json({ generated: out.length, tokens: out })
  } catch (err) { sendError(res, err) }
})

router.post('/tokens/reveal', async (req, res) => {
  try {
    const ids = (req.body.ids || []).filter((id) => mongoose.isValidObjectId(id))
    if (!ids.length) throw fail(400, 'Choose some students first')
    if (ids.length > MAX_BATCH) throw fail(400, `At most ${MAX_BATCH} at a time`)
    const docs = await PlacedStudent.find({ _id: { $in: ids }, status: 'token-issued' })
      .select('fullName jhsIndex programme residence gender token.code placementYear').sort({ fullName: 1 }).lean()
    await audit(req, { action: 'token_reveal', docId: docs.length === 1 ? String(docs[0]._id) : `${docs.length} students`, label: docs.length === 1 ? `${docs[0].fullName} (${docs[0].jhsIndex})` : 'printed slips' })
    res.json({ tokens: docs.map((d) => ({ _id: d._id, fullName: d.fullName, jhsIndex: d.jhsIndex, programme: d.programme, residence: d.residence, gender: d.gender, placementYear: d.placementYear, code: d.token.code })) })
  } catch (err) { sendError(res, err) }
})

// The student came to the admissions office. Check their identity there,
// then hand over the token shown here.
router.post('/:id/collect', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) throw fail(400, 'Invalid ID')
    let doc = await PlacedStudent.findById(req.params.id)
    if (!doc) throw fail(404, 'Not found')
    if (doc.status === 'used') throw fail(409, 'This token has already been used to apply')
    const by = adminName(req)
    if (!doc.token?.code) doc = await assignToken(PlacedStudent, doc._id, by)
    doc.token.collectedAt = new Date()
    doc.deliveries.push({ channel: 'office', status: 'collected', by, to: req.body.collectedBy ? String(req.body.collectedBy).slice(0, 120) : undefined })
    await doc.save()
    await audit(req, { action: 'token_collect', docId: String(doc._id), label: `${doc.fullName} (${doc.jhsIndex})` })
    res.json({ placement: publicView(doc), code: doc.token.code })
  } catch (err) { sendError(res, err) }
})

// ── Delivery ──────────────────────────────────────────────────────────────────

async function deliver(p, channel, by) {
  const has = channel === 'sms' ? p.phone : p.email
  if (!has) return 'skip'
  const r = await sendPlacementToken(channel, p, by)
  await PlacedStudent.updateOne({ _id: p._id }, { $push: { deliveries: { channel, to: r.to, status: r.status, by, error: r.error } } })
  return r
}

router.post('/send', async (req, res) => {
  try {
    const channels = (req.body.channels || []).filter((c) => ['sms', 'email'].includes(c))
    if (!channels.length) throw fail(400, 'Choose SMS, email or both')
    const filter = { ...batchFilter(req.body), status: 'token-issued' }
    const docs = await PlacedStudent.find(filter).limit(MAX_BATCH)
    const by = adminName(req)
    const result = { students: docs.length, sms: 0, email: 0, simulated: 0, failed: 0, noContact: 0, alreadySent: 0, errors: [] }
    for (const p of docs) {
      let reached = false
      for (const ch of channels) {
        if (req.body.onlyUnsent && p.deliveries.some((d) => d.channel === ch && d.status !== 'failed')) { result.alreadySent++; reached = true; continue }
        const r = await deliver(p, ch, by)
        if (r === 'skip') continue
        reached = true
        if (r.status === 'failed') { result.failed++; if (result.errors.length < 20) result.errors.push({ name: p.fullName, channel: ch, error: r.error }) }
        else { result[ch]++; if (r.status === 'simulated') result.simulated++ }
      }
      if (!reached) result.noContact++
    }
    if (result.sms + result.email) await audit(req, { action: 'token_send', docId: `${docs.length} students`, label: `${result.sms} SMS, ${result.email} email${result.simulated ? ' (demo — not actually sent)' : ''}` })
    res.json(result)
  } catch (err) { sendError(res, err) }
})

module.exports = router
