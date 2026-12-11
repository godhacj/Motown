/**
 * admissions.js — /api/admissions/*  (public)
 *
 * The gate in front of the online application. A placed student enters
 * their JHS index number, their name as it appears on the placement list,
 * and the admission token the school gave them. If all three match an
 * unused token they get an application ticket: a signed, 12-hour pass that
 * POST /api/students/apply requires.
 *
 * POST /verify   { jhsIndex, name, token } → { ticket, placement }
 * POST /ticket   { ticket }                → { placement }   (page reload)
 */
const express = require('express')
const crypto  = require('crypto')
const PlacedStudent = require('../models/PlacedStudent')
const { rateLimit, signTicket, verifyTicket } = require('../middleware/auth')
const { normalizeIndex, normalizeToken, nameMatches } = require('../utils/placement')

const router = express.Router()

const TICKET_PURPOSE = 'application'
const TICKET_TTL = 12 * 60 * 60

// Per connection, and per index number so one student can't be guessed at
// from many addresses.
const ipLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, message: 'Too many attempts. Please wait 15 minutes and try again.' })
const indexLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 8,
  key: (req) => `idx|${normalizeIndex(req.body?.jhsIndex)}`,
  message: 'Too many attempts for this index number. Please wait an hour or visit the admissions office.',
})

const NO_MATCH = 'These details do not match a placement token. Check your index number, name and token, or visit the admissions office.'

function sameToken(a, b) {
  if (!a || !b) return false
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && crypto.timingSafeEqual(x, y)
}

function placementView(p) {
  return {
    fullName: p.fullName, jhsIndex: p.jhsIndex, gender: p.gender || null, programme: p.programme || null,
    residence: p.residence || null, jhsSchool: p.jhsSchool || null, aggregate: p.aggregate ?? null, placementYear: p.placementYear || null,
  }
}

router.post('/verify', ipLimiter, indexLimiter, async (req, res) => {
  const jhsIndex = normalizeIndex(req.body?.jhsIndex)
  const token = normalizeToken(req.body?.token)
  const name = String(req.body?.name || '').trim()
  if (!jhsIndex || !name || !req.body?.token) return res.status(400).json({ error: 'Enter your index number, name and admission token' })
  if (!token) return res.status(400).json({ error: 'An admission token has 10 letters and numbers, like ABCDE-23456' })

  try {
    const p = await PlacedStudent.findOne({ jhsIndex }).lean()
    if (!p || !sameToken(p.token?.code, token) || !nameMatches(p.fullName, name)) {
      return res.status(401).json({ error: NO_MATCH })
    }
    if (p.status === 'used') {
      return res.status(409).json({ error: 'This token has already been used to submit an application. If that was not you, contact the admissions office.' })
    }
    const ticket = signTicket(TICKET_PURPOSE, { p: String(p._id), v: p.token.version }, TICKET_TTL)
    res.json({ ticket, expiresIn: TICKET_TTL, placement: placementView(p) })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

/**
 * Resolve a ticket to its placement. Returns { placement } or { error, status }.
 * Used by /ticket below and by POST /api/students/apply.
 */
async function resolveTicket(ticket) {
  const t = verifyTicket(TICKET_PURPOSE, ticket)
  if (!t) return { status: 401, error: 'Your verification has expired. Please enter your admission token again.' }
  const p = await PlacedStudent.findById(t.p).lean()
  if (!p || p.token?.version !== t.v) return { status: 401, error: 'This admission token has been replaced. Please use the newest token from the admissions office.' }
  if (p.status === 'used') return { status: 409, error: 'This token has already been used to submit an application.' }
  return { placement: p, ticketVersion: t.v }
}

router.post('/ticket', ipLimiter, async (req, res) => {
  try {
    const r = await resolveTicket(req.body?.ticket)
    if (r.error) return res.status(r.status).json({ error: r.error })
    res.json({ placement: placementView(r.placement) })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

module.exports = router
module.exports.resolveTicket = resolveTicket
