/**
 * password.js — /api/password (public)
 *
 * POST /forgot  { role: 'student'|'teacher', id }
 *   Records a "forgot password" request on the account so the Student Data or
 *   Staff Data office sees it. The answer is the same whether or not the
 *   account exists, so it can't be used to discover IDs. Resetting is done in
 *   person by the office (there is no live SMS/email yet).
 *
 * POST /set  { ticket, newPassword }
 *   Sets a new password after an office reset. The ticket comes from the
 *   sign-in response (see utils/password.js); it is tied to the account's
 *   tokenVersion, so it stops working once used or after another reset.
 */
const express = require('express')
const bcrypt = require('bcryptjs')
const mongoose = require('mongoose')
const { Student, Teacher, AdminUser } = require('../schema')
const { rateLimit, verifyTicket } = require('../middleware/auth')
const { TICKET_PURPOSE, checkNewPassword } = require('../utils/password')

const router = express.Router()

const forgotLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5, key: (req) => `forgot|${req.ip}`, message: 'Too many requests. Please wait 15 minutes and try again.' })
const setLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, key: (req) => `pwset|${req.ip}` })

const OFFICE = { student: 'the Student Data office (Administration block)', teacher: 'the Staff Data office' }

router.post('/forgot', forgotLimiter, async (req, res) => {
  const role = String(req.body?.role || '')
  const id = String(req.body?.id || '').trim()
  if (!OFFICE[role]) return res.status(400).json({ error: 'Unknown account type' })
  if (!id || id.length > 60) return res.status(400).json({ error: role === 'student' ? 'Enter your Student ID' : 'Enter your Employee ID' })

  try {
    const filter = role === 'student'
      ? { $or: [{ studentId: id }, { username: id }] }
      : { $or: [{ username: id }, { staffId: id }] }
    const Model = role === 'student' ? Student : Teacher
    // Keep the first request time so the office sees how long it has waited.
    await Model.updateOne({ ...filter, passwordResetRequestedAt: { $exists: false } }, { $set: { passwordResetRequestedAt: new Date() } })
  } catch (err) {
    console.error('forgot-password request failed', err.message)
  }
  res.json({
    message: `Request noted. Visit ${OFFICE[role]} with your ID card to get a temporary password. You will choose a new password the first time you sign in with it.`,
  })
})

const MODELS = { student: Student, teacher: Teacher, admin: AdminUser }

router.post('/set', setLimiter, async (req, res) => {
  const t = verifyTicket(TICKET_PURPOSE, req.body?.ticket)
  if (!t || !MODELS[t.k] || !mongoose.isValidObjectId(t.id)) {
    return res.status(401).json({ error: 'This step has expired. Sign in again with your temporary password.' })
  }
  const problem = checkNewPassword(req.body?.newPassword)
  if (problem) return res.status(400).json({ error: problem })

  try {
    const Model = MODELS[t.k]
    const doc = await Model.findById(t.id)
    if (!doc || !doc.mustChangePassword || (doc.tokenVersion || 0) !== t.v) {
      return res.status(401).json({ error: 'This step has expired. Sign in again with your temporary password.' })
    }
    if (await bcrypt.compare(String(req.body.newPassword), doc.password)) {
      return res.status(400).json({ error: 'Choose a password different from the temporary one' })
    }
    // Conditional on the same version, so a ticket can only be used once.
    const r = await Model.updateOne(
      { _id: doc._id, tokenVersion: doc.tokenVersion ? doc.tokenVersion : { $in: [0, null] }, mustChangePassword: true },
      {
        $set: { password: await bcrypt.hash(String(req.body.newPassword), 10), mustChangePassword: false },
        $unset: { passwordResetRequestedAt: 1 },
        $inc: { tokenVersion: 1 },
      },
    )
    if (!r.modifiedCount) return res.status(401).json({ error: 'This step has expired. Sign in again with your temporary password.' })
    res.json({ message: 'Password updated', username: doc.username })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

module.exports = router
