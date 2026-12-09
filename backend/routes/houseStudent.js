/**
 * houseStudent.js — /api/house/*  (signed-in students)
 *
 * GET   /me                       my house: info, dorm and bed, prefects, merits, notices, exeats
 * POST  /me/exeats                ask to leave campus { from, to, reason, destination, guardianName, guardianPhone }
 * PATCH /me/exeats/:exeatId/cancel  withdraw a request that hasn't started
 */

const express  = require('express')
const mongoose = require('mongoose')
const { AchiHouse, Student, Exeat, MeritEntry, HouseNotice } = require('../schema')
const { requireUser } = require('../middleware/auth')
const { emitToUser } = require('../socket')

const router = express.Router()
const same = (a, b) => a != null && b != null && String(a) === String(b)
const text = (v) => (typeof v === 'string' ? v.trim() : '')
const DAY = 864e5

router.use(requireUser('student'))

async function myHouse(req) {
  const studentId = req.auth.id
  if (!mongoose.isValidObjectId(studentId)) return null
  return AchiHouse.findOne({ students: studentId })
}

router.get('/me', async (req, res) => {
  try {
    const house = await myHouse(req)
    if (!house) return res.json({ house: null })
    const me = req.auth.id
    const prefectIds = (house.prefects || []).map((p) => p.student)
    const [merits, notices, exeats, prefectStudents] = await Promise.all([
      MeritEntry.find({ student: me }).sort({ date: -1 }).limit(100).lean(),
      HouseNotice.find({ house: house._id }).sort({ createdAt: -1 }).limit(30).lean(),
      Exeat.find({ student: me }).sort({ createdAt: -1 }).limit(30).lean(),
      prefectIds.length ? Student.find({ _id: { $in: prefectIds } }).select('firstName lastName classLevel').lean() : [],
    ])
    const alloc = (house.allocations || []).find((a) => same(a.student, me))
    const dorm = alloc ? (house.dorms || []).find((d) => same(d._id, alloc.dorm)) : null
    const mine = (house.prefects || []).filter((p) => same(p.student, me)).map((p) => p.role)
    res.json({
      house: {
        _id: house._id,
        name: house.name,
        type: house.type,
        gender: house.gender,
        compound: house.compound || null,
        housemaster: house.housemaster || null,
        points: house.points || 0,
        students: (house.students || []).length,
      },
      dorm: dorm ? { name: dorm.name, bed: alloc.bed || null } : null,
      myRoles: mine,
      prefects: (house.prefects || []).map((p) => {
        const s = prefectStudents.find((x) => same(x._id, p.student))
        return { role: p.role, name: s ? `${s.firstName} ${s.lastName}` : 'Student', classLevel: s?.classLevel || null }
      }),
      merits: {
        total: merits.reduce((n, m) => n + (m.points || 0), 0),
        entries: merits.map((m) => ({ _id: m._id, points: m.points, reason: m.reason, date: m.date, awardedByName: m.awardedByName })),
      },
      notices: notices.map((n) => ({ _id: n._id, title: n.title, body: n.body, priority: n.priority, createdAt: n.createdAt, createdByName: n.createdByName })),
      exeats,
    })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

router.post('/me/exeats', async (req, res) => {
  try {
    const house = await myHouse(req)
    if (!house) return res.status(400).json({ error: 'You are not assigned to a house yet' })
    const b = req.body || {}
    const from = new Date(b.from)
    const to = new Date(b.to)
    const reason = text(b.reason)
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return res.status(400).json({ error: 'Give the day and time you leave and return' })
    if (to <= from) return res.status(400).json({ error: 'You must return after you leave' })
    if (from.getTime() < Date.now() - 2 * 3600e3) return res.status(400).json({ error: 'The leaving time has already passed' })
    if (to.getTime() - from.getTime() > 21 * DAY) return res.status(400).json({ error: 'An exeat can be at most 3 weeks' })
    if (!reason) return res.status(400).json({ error: 'Say why you need to leave' })
    if (reason.length > 500) return res.status(400).json({ error: 'Keep the reason under 500 characters' })
    const destination = text(b.destination).slice(0, 120)
    const guardianName = text(b.guardianName).slice(0, 80)
    const guardianPhone = text(b.guardianPhone).slice(0, 30)
    if (!guardianName || !guardianPhone) return res.status(400).json({ error: 'Give the guardian who will receive you and their phone number' })
    if (!/^[+\d][\d\s-]{6,}$/.test(guardianPhone)) return res.status(400).json({ error: 'The guardian’s phone number doesn’t look right' })

    const open = await Exeat.find({ student: req.auth.id, status: { $in: ['pending', 'approved', 'out'] } }).lean()
    if (open.some((e) => new Date(e.from) < to && new Date(e.to) > from)) return res.status(409).json({ error: 'You already have an exeat for those days' })
    if (open.filter((e) => e.status === 'pending').length >= 3) return res.status(429).json({ error: 'Wait for your other requests to be answered first' })

    const exeat = await Exeat.create({
      student: req.auth.id, house: house._id, from, to, reason,
      destination: destination || undefined, guardianName, guardianPhone, status: 'pending',
    })
    res.status(201).json(exeat)
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

router.patch('/me/exeats/:exeatId/cancel', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.exeatId)) return res.status(404).json({ error: 'Exeat not found' })
    const exeat = await Exeat.findById(req.params.exeatId)
    if (!exeat || !same(exeat.student, req.auth.id)) return res.status(404).json({ error: 'Exeat not found' })
    if (!['pending', 'approved'].includes(exeat.status)) return res.status(409).json({ error: `This exeat is already ${exeat.status}` })
    exeat.status = 'cancelled'
    await exeat.save()
    const plain = typeof exeat.toObject === 'function' ? exeat.toObject() : { ...exeat }
    emitToUser(String(req.auth.id), 'exeat-updated', plain)
    res.json(plain)
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

module.exports = router
