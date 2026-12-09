const express    = require('express')
const crypto     = require('crypto')
const bcrypt     = require('bcryptjs')
const Student    = require('../models/Student')
const { Assessment, Attendance, Achievement, Clearance, Counter } = require('../schema')
const { cleanApplication } = require('../utils/application')
const {
  PasskeyError, registrationOptions, verifyRegistration, sealPasskey, openPasskey,
  authenticationOptions, verifyAuthentication, publicPasskeys,
} = require('../utils/passkeys')
const { requireUser, mustBeSelf, loginLimiter, rateLimit, signToken } = require('../middleware/auth')
const passwordLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 8, key: (req) => `${req.ip}|pw` })
// Generous enough for a school computer lab sharing one IP address.
const applyLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 30, message: 'Too many applications from this connection. Please try again later.' })
const router     = express.Router()

// ─── Applicant credential + house-assignment helpers ───────────────────────

// Atomic counter. The first time it runs (or if the counter was lost) it is
// seeded from the highest *numeric* ACH-P id already in use, so ids keep going
// past ACH-P-999 instead of colliding (a text sort puts 999 after 1000).
const PROSPECT_PREFIX = 'ACH-P-'
async function nextProspectStudentId() {
  const exists = await Counter.findOne({ _id: 'prospectStudentId' }).lean()
  if (!exists) {
    const rows = await Student.find({ studentId: /^ACH-P-\d+$/ }).select('studentId').lean()
    const max = rows.reduce((m, r) => Math.max(m, parseInt(r.studentId.slice(PROSPECT_PREFIX.length), 10) || 0), 0)
    await Counter.findOneAndUpdate({ _id: 'prospectStudentId' }, { $max: { seq: max } }, { upsert: true })
  }
  const c = await Counter.findOneAndUpdate({ _id: 'prospectStudentId' }, { $inc: { seq: 1 } }, { new: true, upsert: true }).lean()
  return `${PROSPECT_PREFIX}${String(c.seq).padStart(3, '0')}`
}

function randomPassword() {
  // 8-char alphanumeric, no ambiguous look-alike characters (0/O, 1/I/l)
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'
  return Array.from(crypto.randomFillSync(new Uint8Array(8)))
    .map(b => chars[b % chars.length])
    .join('')
}

// POST /api/students/apply — online admission application.
// Creates the applicant's account (they sign in to follow their application)
// with admission.status 'Pending'; the admissions office decides in
// Admin → Data → Student data → Applications.
router.post('/apply', applyLimiter, async (req, res) => {
  const body = req.body || {}
  const { data, errors } = cleanApplication(body)
  if (Object.keys(errors).length) {
    return res.status(400).json({ error: 'Please complete all required fields', errors })
  }

  try {
    // One application per BECE index number.
    const dup = await Student.findOne({ jhsIndex: data.jhsIndex, admission: { $exists: true } }).select('studentId').lean()
    if (dup) {
      return res.status(409).json({
        error: 'An application with this BECE index number has already been submitted. Sign in with the Applicant ID you were given to follow it.',
        errors: { jhsIndex: 'Already used for an application' },
      })
    }

    let passkey = null
    if (body.passkey) {
      passkey = openPasskey(body.passkey)
      if (await Student.exists({ 'passkeys.credentialId': passkey.credentialId })) {
        throw new PasskeyError('This fingerprint is already linked to another account. Register it again on the Biometric step.')
      }
    }

    const plainPassword = randomPassword()
    const hashedPassword = await bcrypt.hash(plainPassword, 10)
    const { housingGenderOverride, ...fields } = data

    // IDs are sequential; retry if two applications grab the same one.
    let student
    for (let attempt = 0; ; attempt++) {
      const studentId = await nextProspectStudentId()
      student = new Student({
        ...fields,
        username: studentId,
        password: hashedPassword,
        studentId,
        fingerprint: passkey ? 'passkey' : null,
        passkeys: passkey ? [passkey] : undefined,
        isProspect: true,
        status: 'Inactive',
        admission: { status: 'Pending', submittedAt: new Date(), housingPool: housingGenderOverride },
      })
      try { await student.save(); break } catch (e) {
        if (e?.code === 11000 && attempt < 4) continue
        throw e
      }
    }

    res.status(201).json({
      studentId: student.studentId,
      username: student.studentId,
      password: plainPassword,
      admission: { status: 'Pending' },
      passkey: !!passkey,
    })
  } catch (err) {
    if (err instanceof PasskeyError) return res.status(400).json({ error: err.message, errors: { passkey: err.message } })
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

// ─── Passkeys ("digital fingerprint") ──────────────────────────────────────
const passkeyLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, key: (req) => `${req.ip}|pk` })
const passkeyError = (res, err) => {
  if (err instanceof PasskeyError) return res.status(400).json({ error: err.message })
  console.error(err)
  return res.status(500).json({ error: 'Server error' })
}

// Applicants: register before the account exists. The verified passkey comes
// back sealed and is redeemed by POST /apply.
router.post('/passkey/register-options', passkeyLimiter, async (req, res) => {
  const name = [req.body?.firstName, req.body?.lastName].map((s) => String(s || '').trim().slice(0, 40)).filter(Boolean).join(' ')
  try {
    const { options, state } = await registrationOptions({ userName: name || 'Achimota applicant', displayName: name ? `${name} (Achimota applicant)` : 'Achimota applicant' })
    res.json({ options, state })
  } catch (err) { passkeyError(res, err) }
})

router.post('/passkey/register-verify', passkeyLimiter, async (req, res) => {
  try {
    const pk = await verifyRegistration(req.body?.response, req.body?.state, 'Registered with the application')
    if (await Student.exists({ 'passkeys.credentialId': pk.credentialId })) throw new PasskeyError('This fingerprint is already linked to an account.')
    res.json({ passkey: sealPasskey(pk) })
  } catch (err) { passkeyError(res, err) }
})

// Sign in with a passkey (no ID needed — the device knows whose it is).
router.post('/passkey/login-options', passkeyLimiter, async (req, res) => {
  try { res.json(await authenticationOptions()) } catch (err) { passkeyError(res, err) }
})

router.post('/passkey/login', passkeyLimiter, async (req, res) => {
  const response = req.body?.response
  if (!response?.id) return res.status(400).json({ error: 'Missing fingerprint response' })
  try {
    const student = await Student.findOne({ 'passkeys.credentialId': response.id })
    if (!student) return res.status(401).json({ error: 'This fingerprint is not linked to any student account. Sign in with your ID and password, then set it up in your profile.' })
    const pk = student.passkeys.find((p) => p.credentialId === response.id)
    pk.counter = await verifyAuthentication(response, req.body?.state, pk)
    pk.lastUsedAt = new Date()
    await student.save()
    res.json(loginPayload(student))
  } catch (err) {
    if (err instanceof PasskeyError) return res.status(401).json({ error: err.message })
    passkeyError(res, err)
  }
})

// Signed-in students (and applicants) adding / removing a passkey.
router.post('/:studentId/passkey/register-options', requireUser('student'), mustBeSelf({ params: ['studentId'] }), passkeyLimiter, async (req, res) => {
  try {
    const student = await Student.findOne({ studentId: req.params.studentId }).select('studentId firstName lastName passkeys').lean()
    if (!student) return res.status(404).json({ error: 'Student not found' })
    if ((student.passkeys || []).length >= 5) return res.status(400).json({ error: 'You can register up to 5 devices. Remove one first.' })
    res.json(await registrationOptions({ userName: student.studentId, displayName: `${student.firstName} ${student.lastName}`, exclude: student.passkeys || [] }))
  } catch (err) { passkeyError(res, err) }
})

router.post('/:studentId/passkeys', requireUser('student'), mustBeSelf({ params: ['studentId'] }), passkeyLimiter, async (req, res) => {
  try {
    const student = await Student.findOne({ studentId: req.params.studentId })
    if (!student) return res.status(404).json({ error: 'Student not found' })
    const label = String(req.body?.label || '').trim().slice(0, 60) || 'This device'
    const pk = await verifyRegistration(req.body?.response, req.body?.state, label)
    if (await Student.exists({ 'passkeys.credentialId': pk.credentialId })) throw new PasskeyError('This fingerprint is already registered.')
    student.passkeys = [...(student.passkeys || []), pk].slice(-5)
    student.fingerprint = 'passkey'
    await student.save()
    res.status(201).json({ passkeys: publicPasskeys(student.passkeys) })
  } catch (err) { passkeyError(res, err) }
})

router.delete('/:studentId/passkeys/:credentialId', requireUser('student'), mustBeSelf({ params: ['studentId'] }), async (req, res) => {
  try {
    const student = await Student.findOne({ studentId: req.params.studentId })
    if (!student) return res.status(404).json({ error: 'Student not found' })
    const before = (student.passkeys || []).length
    student.passkeys = (student.passkeys || []).filter((p) => p.credentialId !== req.params.credentialId)
    if (student.passkeys.length === before) return res.status(404).json({ error: 'No such fingerprint on your account' })
    if (!student.passkeys.length) student.fingerprint = null
    await student.save()
    res.json({ passkeys: publicPasskeys(student.passkeys) })
  } catch (err) { passkeyError(res, err) }
})

// PATCH /api/students/:studentId/password — set a new password, right after
// account creation (auto-generated one is shown once and never stored in
// plaintext, so this is the applicant's one chance to swap it for something
// memorable). Requires the current password to prove it's really them.
router.patch('/:studentId/password', passwordLimiter, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {}

  if (!currentPassword || !newPassword)
    return res.status(400).json({ error: 'Current and new password are required' })
  if (newPassword.length < 6)
    return res.status(400).json({ error: 'New password must be at least 6 characters' })

  try {
    const student = await Student.findOne({ studentId: req.params.studentId })
    if (!student) return res.status(404).json({ error: 'Student not found' })

    const match = await bcrypt.compare(currentPassword, student.password)
    if (!match) return res.status(401).json({ error: 'Current password is incorrect' })

    student.password = await bcrypt.hash(newPassword, 10)
    // Signs out every other session; this device gets a fresh token.
    student.tokenVersion = (student.tokenVersion || 0) + 1
    await student.save()

    res.json({ message: 'Password updated', token: signToken('student', student) })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

// What the browser keeps after signing in (password or passkey).
function loginPayload(student) {
  return {
    token:      signToken('student', student),
    username:   student.username,
    studentId:  student.studentId,
    name:       `${student.firstName} ${student.lastName}`,
    email:      student.email,
    photo:      student.passportPhoto || null,
    program:    student.program || null,
    applicant:  student.admission && student.admission.status !== 'Admitted' ? student.admission.status : null,
  }
}

// POST /api/students/login
router.post('/login', loginLimiter, async (req, res) => {
  const { username, password } = req.body
  if (!username || !password)
    return res.status(400).json({ error: 'Username and password are required' })

  try {
    const student = await Student.findOne({ username: username.trim() })
    if (!student)
      return res.status(401).json({ error: 'Invalid username or password' })

    const match = await bcrypt.compare(password, student.password)
    if (!match)
      return res.status(401).json({ error: 'Invalid username or password' })

    res.json(loginPayload(student))
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

// GET /api/students/:studentId/profile
// Returns the full student profile including assessments, attendance,
// achievements, and clearance — used by the Student page.
// PATCH /api/students/:studentId/profile — the student updates their own
// photo and contact details. Everything else on the record (name, programme,
// class, house, guardians, results) stays with the school.
const profileLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, key: (req) => `${req.auth?.id || req.ip}|profile` })
const PHOTO_URL = /^(https:\/\/res\.cloudinary\.com\/|\/media\/)[^\s"'<>]+$/
router.patch('/:studentId/profile', requireUser('student', 'admin'), mustBeSelf({ params: ['studentId'] }), profileLimiter, async (req, res) => {
  const body = req.body || {}
  const set = {}
  const unset = {}
  const text = (key, max) => {
    if (!(key in body)) return null
    const v = typeof body[key] === 'string' ? body[key].trim() : ''
    if (v.length > max) return `${key} is too long`
    if (v) set[key] = v; else unset[key] = 1
    return null
  }
  const err = text('homeAddress', 200) || text('poBox', 60)
  if (err) return res.status(400).json({ error: err })

  if ('email' in body) {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    if (email && !/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address' })
    if (email) set.email = email; else unset.email = 1
  }
  if ('avatar' in body) {
    const url = typeof body.avatar === 'string' ? body.avatar.trim() : ''
    if (url && (!PHOTO_URL.test(url) || url.length > 500)) return res.status(400).json({ error: 'Upload the photo first, then save' })
    if (url) set.avatar = url; else unset.avatar = 1
  }
  if (!Object.keys(set).length && !Object.keys(unset).length) return res.status(400).json({ error: 'Nothing to update' })

  try {
    if (set.email) {
      const taken = await Student.findOne({ email: set.email, studentId: { $ne: req.params.studentId } }).select('_id').lean()
      if (taken) return res.status(409).json({ error: 'That email is already used by another account' })
    }
    const update = {}
    if (Object.keys(set).length) update.$set = set
    if (Object.keys(unset).length) update.$unset = unset
    const student = await Student.findOneAndUpdate({ studentId: req.params.studentId }, update, { new: true, runValidators: true })
      .select('avatar email homeAddress poBox').lean()
    if (!student) return res.status(404).json({ error: 'Student not found' })
    res.json({ avatar: student.avatar || null, email: student.email || null, homeAddress: student.homeAddress || null, poBox: student.poBox || null })
  } catch (e) {
    if (e?.code === 11000) return res.status(409).json({ error: 'That email is already used by another account' })
    console.error(e)
    res.status(500).json({ error: 'Server error' })
  }
})

router.get('/:studentId/profile', requireUser('student', 'admin'), mustBeSelf({ params: ['studentId'] }), async (req, res) => {
  try {
    const student = await Student.findOne({ studentId: req.params.studentId }).lean()
    if (!student) return res.status(404).json({ error: 'Student not found' })

    const sid = student._id

    const [assessments, attendance, achievement, clearance] = await Promise.all([
      Assessment.find({ studentId: sid }).lean(),
      Attendance.find({ studentId: sid }).lean(),
      Achievement.findOne({ studentId: sid }).lean(),
      Clearance.findOne({ studentId: sid }).lean(),
    ])

    // Remove sensitive fields before sending
    delete student.password
    delete student.tokenVersion
    student.passkeys = publicPasskeys(student.passkeys || [])

    res.json({ student, assessments, attendance, achievement, clearance })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

module.exports = router
