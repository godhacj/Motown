const express    = require('express')
const crypto     = require('crypto')
const bcrypt     = require('bcryptjs')
const Student    = require('../models/Student')
const { nextProspectStudentId, syncApplicantCounter } = require('../utils/applicantId')
const PlacedStudent = require('../models/PlacedStudent')
const { resolveTicket } = require('./admissions')
const { Assessment, Attendance, Achievement, Clearance, AchiHouse } = require('../schema')
const { requireUser, mustBeSelf, loginLimiter, rateLimit, signToken } = require('../middleware/auth')
const { checkNewPassword, mustChangeResponse } = require('../utils/password')
const passwordLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 8, key: (req) => `${req.ip}|pw` })
const applyLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 5, message: 'Too many applications from this connection. Please try again later.' })
const router     = express.Router()

// Mirrors the enum on clearanceSchema.departments.dept in backend/schema.js
const CLEARANCE_DEPTS = ['Library', 'House Master', 'PTA', 'Disciplinary Committee', 'Admin/Finance', 'ICT', 'Chapel']

// ─── Applicant credential + house-assignment helpers ───────────────────────

function randomPassword() {
  // 8-char alphanumeric, no ambiguous look-alike characters (0/O, 1/I/l)
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'
  return Array.from(crypto.randomFillSync(new Uint8Array(8)))
    .map(b => chars[b % chars.length])
    .join('')
}

async function assignRandomHouse(housingGender) {
  const query = housingGender === 'Male'
    ? { type: 'boarding', gender: 'boys' }
    : { type: 'boarding', gender: 'girls', name: { $ne: 'HOUSE_18_TBC' } }
  const houses = await AchiHouse.find(query).select('_id name')
  if (!houses.length) return null
  return houses[Math.floor(Math.random() * houses.length)]
}

// Mirrors the frontend's per-stage validateStage() in ProspectStudent.jsx —
// re-checked here so a direct API call can't bypass required fields.
function validateApplication(body) {
  const errs = {}

  if (!body.firstName?.trim())      errs.firstName      = 'Required'
  if (!body.lastName?.trim())       errs.lastName       = 'Required'
  if (!body.dob)                    errs.dob            = 'Required'
  if (!body.gender)                 errs.gender         = 'Required'
  if (!body.hometown?.trim())       errs.hometown       = 'Required'
  if (!body.placeOfBirth?.trim())   errs.placeOfBirth   = 'Required'
  if (!body.homeAddress?.trim())    errs.homeAddress    = 'Required'
  if (!body.nationality?.trim())    errs.nationality    = 'Required'

  const guardians = Array.isArray(body.guardians) ? body.guardians : []
  if (!guardians.length) errs.guardians = 'At least one guardian is required'
  guardians.forEach((g, i) => {
    if (!g.name?.trim())    errs[`guardian_${i}_name`]     = 'Required'
    if (!g.relation)        errs[`guardian_${i}_relation`] = 'Required'
    if (!g.address?.trim()) errs[`guardian_${i}_address`]  = 'Required'
    if (!g.phone?.trim())   errs[`guardian_${i}_phone`]    = 'Required'
  })

  if (!body.jhsIndex?.trim())               errs.jhsIndex               = 'Required'
  if (!body.previousSchool?.trim())         errs.previousSchool         = 'Required'
  if (!body.previousSchoolLocation?.trim()) errs.previousSchoolLocation = 'Required'

  if (!body.program) errs.program = 'Please select a programme'
  if (!body.campus)  errs.campus  = 'Please select Day or Boarding'

  if (body.campus === 'Boarding' && body.gender === 'Prefer not to say' && !body.housingGenderOverride) {
    errs.housingGenderOverride = 'Please choose a housing pool'
  }

  const wc = (s) => (s || '').trim().split(/\s+/).filter(Boolean).length
  if (wc(body.essayWhy) < 50)         errs.essayWhy         = 'Please write at least 50 words'
  if (wc(body.essayPersonality) < 50) errs.essayPersonality = 'Please write at least 50 words'

  if (!body.passportPhoto) errs.passportPhoto = 'Passport photo is required'

  return errs
}

// POST /api/students/apply — prospect student admission form submission.
// Needs the application ticket from POST /api/admissions/verify (the placed
// student's admission token). The placement list decides index number,
// programme, residence and gender; the form can't change those.
router.post('/apply', applyLimiter, async (req, res) => {
  const body = { ...(req.body || {}) }

  let gate
  try { gate = await resolveTicket(body.applicationTicket) } catch (err) {
    console.error(err)
    return res.status(500).json({ error: 'Server error' })
  }
  if (gate.error) return res.status(gate.status).json({ error: gate.error, needsToken: true })
  const placement = gate.placement

  body.jhsIndex = placement.jhsIndex
  if (placement.programme) body.program = placement.programme
  if (placement.residence) body.campus = placement.residence
  if (placement.gender) body.gender = placement.gender

  const errors = validateApplication(body)
  if (Object.keys(errors).length) {
    return res.status(400).json({ error: 'Please complete all required fields', errors })
  }

  // Claim the token before creating anything, so two submissions with the
  // same token can't both succeed.
  const claimed = await PlacedStudent.findOneAndUpdate(
    { _id: placement._id, status: 'token-issued', 'token.version': gate.ticketVersion },
    { $set: { status: 'used', 'application.submittedAt': new Date() } },
  ).catch(() => null)
  if (!claimed) return res.status(409).json({ error: 'This admission token has already been used or replaced.', needsToken: true })

  let student = null
  try {
    const studentId = await nextProspectStudentId()
    const plainPassword = randomPassword()
    const hashedPassword = await bcrypt.hash(plainPassword, 10)

    student = new Student({
      username: studentId,
      password: hashedPassword,

      passportPhoto: body.passportPhoto,
      fingerprint:   body.fingerprint || null,

      firstName:      body.firstName,
      middleName:     body.middleName,
      lastName:       body.lastName,
      dob:            body.dob,
      gender:         body.gender,
      hometown:       body.hometown,
      placeOfBirth:   body.placeOfBirth,
      nationality:    body.nationality,
      ethnicGroup:    body.ethnicGroup,
      denomination:   body.denomination,
      disability:     !!body.disability,
      disabilityNote: body.disabilityNote,
      homeAddress:    body.homeAddress,
      poBox:          body.poBox,

      guardians: body.guardians,

      jhsIndex:               body.jhsIndex,
      previousSchool:         body.previousSchool,
      previousSchoolLocation: body.previousSchoolLocation,
      beceResults:            body.beceResults,

      program: body.program,
      campus:  body.campus,

      records:   body.records,
      documents: body.documents,

      essayWhy:         body.essayWhy,
      essayPersonality: body.essayPersonality,

      studentId,
      indexNumber: placement.jhsIndex,
      isProspect: true,
      status:     'Active',
    })

    let assignedHouse = null
    if (body.campus === 'Boarding') {
      const housingGender = body.gender === 'Prefer not to say' ? body.housingGenderOverride : body.gender
      const house = await assignRandomHouse(housingGender)
      if (house) {
        student.house = house.name
        assignedHouse = { id: house._id, name: house.name }
      }
    }

    // The counter is atomic, but an ACH-P id inserted some other way (seed
    // script, manual import) can still clash: resync the counter and retry.
    for (let attempt = 0; ; attempt++) {
      try {
        await student.save()
        break
      } catch (err) {
        const idClash = err.code === 11000 && /studentId|username/.test(err.message)
        if (!idClash || attempt >= 4) throw err
        await syncApplicantCounter()
        const nextId = await nextProspectStudentId()
        student.studentId = nextId
        student.username  = nextId
      }
    }

    await PlacedStudent.updateOne(
      { _id: placement._id },
      { $set: { 'application.studentRef': student._id, 'application.studentId': student.studentId } },
    )

    if (assignedHouse) {
      await AchiHouse.updateOne({ _id: assignedHouse.id }, { $push: { students: student._id } })
    }

    // New admissions start with a clean slate — nothing outstanding yet.
    await Clearance.create({
      studentId: student._id,
      departments: CLEARANCE_DEPTS.map(dept => ({
        dept,
        cleared: true,
        detail: 'No outstanding items — newly admitted.',
      })),
      allCleared: true,
    })

    res.status(201).json({
      studentId: student.studentId,
      username:  student.username,
      password: plainPassword,
      assignedHouse: assignedHouse ? assignedHouse.name : null,
    })
  } catch (err) {
    console.error(err)
    // Nothing was saved: give the token back so the student can try again.
    if (!student || student.isNew) {
      await PlacedStudent.updateOne(
        { _id: placement._id, status: 'used' },
        { $set: { status: 'token-issued' }, $unset: { application: 1 } },
      ).catch((e) => console.error('could not release placement token', e.message))
    }
    res.status(500).json({ error: 'Server error' })
  }
})

// PATCH /api/students/:studentId/password — set a new password, right after
// account creation (auto-generated one is shown once and never stored in
// plaintext, so this is the applicant's one chance to swap it for something
// memorable). Requires the current password to prove it's really them.
router.patch('/:studentId/password', passwordLimiter, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {}

  if (!currentPassword || !newPassword)
    return res.status(400).json({ error: 'Current and new password are required' })
  const problem = checkNewPassword(newPassword, currentPassword)
  if (problem) return res.status(400).json({ error: problem })

  try {
    const student = await Student.findOne({ studentId: req.params.studentId })
    if (!student) return res.status(404).json({ error: 'Student not found' })

    const match = await bcrypt.compare(currentPassword, student.password)
    if (!match) return res.status(401).json({ error: 'Current password is incorrect' })

    student.password = await bcrypt.hash(newPassword, 10)
    student.mustChangePassword = false
    student.passwordResetRequestedAt = undefined
    // Signs out every other session; this device gets a fresh token.
    student.tokenVersion = (student.tokenVersion || 0) + 1
    await student.save()

    res.json({ message: 'Password updated', token: signToken('student', student) })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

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

    if (student.mustChangePassword) return res.json(mustChangeResponse('student', student))
    // They remembered it after all: drop a waiting "forgot password" request.
    if (student.passwordResetRequestedAt) await Student.updateOne({ _id: student._id }, { $unset: { passwordResetRequestedAt: 1 } })

    res.json({
      token:      signToken('student', student),
      username:   student.username,
      studentId:  student.studentId,
      name:       `${student.firstName} ${student.lastName}`,
      email:      student.email,
      photo:      student.passportPhoto || null,
      program:    student.program || null,
    })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

// GET /api/students/:studentId/profile
// Returns the full student profile including assessments, attendance,
// achievements, and clearance — used by the Student page.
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

    // Remove sensitive field before sending
    delete student.password

    res.json({ student, assessments, attendance, achievement, clearance })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

module.exports = router
