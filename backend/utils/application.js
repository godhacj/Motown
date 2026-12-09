/**
 * application.js — checks an online admission application and returns only
 * the fields an applicant may set. Mirrors the per-step checks in
 * src/pages/Student/ProspectStudent.jsx (validateStage); this copy is the one
 * that counts.
 *
 * cleanApplication(body) → { data, errors }   errors: { field: message }
 */

const PROGRAMS = ['General Science', 'General Arts', 'Home Economics', 'Visual Arts', 'Agriculture']
const GENDERS = ['Male', 'Female', 'Prefer not to say']
const RELATIONS = ['Father', 'Mother', 'Uncle', 'Aunt', 'Sibling', 'Grandparent', 'Guardian', 'Other']
const GRADES = ['A1', 'B2', 'B3', 'C4', 'C5', 'C6', 'D7', 'E8', 'F9', '1', '2', '3', '4', '5', '6', '7', '8', '9']
const ESSAY_MIN = 150
const ESSAY_MAX = 500
const AGE_MIN = 10
const AGE_MAX = 25

const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length
const phoneOk = (s) => /^\+?[\d\s()-]{9,20}$/.test(s) && s.replace(/\D/g, '').length >= 9 && s.replace(/\D/g, '').length <= 15
const emailOk = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)
const fileOk = (s) => /^(\/media\/|https:\/\/)\S+$/i.test(s)

function ageOn(dob, when = new Date()) {
  let age = when.getFullYear() - dob.getFullYear()
  const m = when.getMonth() - dob.getMonth()
  if (m < 0 || (m === 0 && when.getDate() < dob.getDate())) age--
  return age
}

function cleanApplication(body = {}) {
  const errors = {}
  const text = (key, max, { required, label } = {}) => {
    const v = typeof body[key] === 'string' ? body[key].trim() : ''
    if (required && !v) errors[key] = 'Required'
    else if (v.length > max) errors[key] = `${label || 'This'} must be ${max} characters or fewer`
    return v
  }

  // ── Personal ──
  const data = {
    firstName:    text('firstName', 60, { required: true }),
    middleName:   text('middleName', 60),
    lastName:     text('lastName', 60, { required: true }),
    hometown:     text('hometown', 80, { required: true }),
    placeOfBirth: text('placeOfBirth', 80, { required: true }),
    nationality:  text('nationality', 60, { required: true }),
    ethnicGroup:  text('ethnicGroup', 60),
    denomination: text('denomination', 60),
    homeAddress:  text('homeAddress', 200, { required: true }),
    poBox:        text('poBox', 80),
    disability:   !!body.disability,
  }
  data.disabilityNote = data.disability ? text('disabilityNote', 500) : ''

  for (const k of ['firstName', 'middleName', 'lastName']) {
    if (data[k] && !errors[k] && !/^[\p{L}][\p{L}\p{M}' .-]*$/u.test(data[k])) errors[k] = 'Letters only, please'
  }

  if (!GENDERS.includes(body.gender)) errors.gender = 'Required'
  else data.gender = body.gender

  const dob = body.dob ? new Date(body.dob) : null
  if (!dob) errors.dob = 'Required'
  else if (Number.isNaN(dob.getTime())) errors.dob = 'Enter a valid date'
  else {
    const age = ageOn(dob)
    if (age < AGE_MIN || age > AGE_MAX) errors.dob = `Applicants must be between ${AGE_MIN} and ${AGE_MAX} years old`
    else data.dob = dob
  }

  // ── Guardians ──
  const guardians = Array.isArray(body.guardians) ? body.guardians.slice(0, 4) : []
  if (!guardians.length) errors.guardians = 'At least one guardian is required'
  data.guardians = guardians.map((g = {}, i) => {
    const s = (k, max) => (typeof g[k] === 'string' ? g[k].trim().slice(0, max) : '')
    const out = { name: s('name', 100), relation: s('relation', 20), address: s('address', 200), occupation: s('occupation', 80), phone: s('phone', 20), email: s('email', 120).toLowerCase() }
    if (!out.name) errors[`guardian_${i}_name`] = 'Required'
    if (!RELATIONS.includes(out.relation)) errors[`guardian_${i}_relation`] = 'Required'
    if (!out.address) errors[`guardian_${i}_address`] = 'Required'
    if (!out.phone) errors[`guardian_${i}_phone`] = 'Required'
    else if (!phoneOk(out.phone)) errors[`guardian_${i}_phone`] = 'Enter a valid phone number, e.g. +233 24 123 4567'
    if (out.email && !emailOk(out.email)) errors[`guardian_${i}_email`] = 'Enter a valid email address'
    return out
  })

  // ── Examination ──
  data.jhsIndex = text('jhsIndex', 20, { required: true }).replace(/\s+/g, '')
  if (data.jhsIndex && !errors.jhsIndex && !/^\d{8,14}$/.test(data.jhsIndex)) errors.jhsIndex = 'Your BECE index number is 8 to 14 digits'
  data.previousSchool = text('previousSchool', 120, { required: true })
  data.previousSchoolLocation = text('previousSchoolLocation', 120, { required: true })
  const results = (Array.isArray(body.beceResults) ? body.beceResults : [])
    .map((r = {}) => ({ subject: String(r.subject || '').trim().slice(0, 60), grade: String(r.grade || '').trim() }))
    .filter((r) => r.subject || r.grade)
  if (results.length > 12) errors.beceResults = 'Up to 12 subjects'
  results.forEach((r, i) => {
    if (!r.subject) errors[`bece_${i}_subject`] = 'Name the subject'
    if (!GRADES.includes(r.grade)) errors[`bece_${i}_grade`] = 'Pick a grade'
  })
  data.beceResults = results.slice(0, 12)

  // ── Programme & campus ──
  if (!PROGRAMS.includes(body.program)) errors.program = 'Please select a programme'
  else data.program = body.program
  if (!['Day', 'Boarding'].includes(body.campus)) errors.campus = 'Please select Day or Boarding'
  else data.campus = body.campus
  if (data.campus === 'Boarding' && data.gender === 'Prefer not to say') {
    if (!['Male', 'Female'].includes(body.housingGenderOverride)) errors.housingGenderOverride = 'Please choose a housing pool'
    else data.housingGenderOverride = body.housingGenderOverride
  }

  // ── Additional ──
  data.records = (Array.isArray(body.records) ? body.records : []).slice(0, 10).map((r = {}) => ({
    title: String(r.title || '').trim().slice(0, 100),
    description: String(r.description || '').trim().slice(0, 300),
    year: /^\d{4}$/.test(String(r.year || '').trim()) ? String(r.year).trim() : '',
  })).filter((r) => r.title)
  const docs = Array.isArray(body.documents) ? body.documents : []
  if (docs.length > 8) errors.documents = 'Up to 8 documents'
  data.documents = docs.slice(0, 8).map((d = {}) => ({
    name: String(d.name || 'Document').trim().slice(0, 120),
    url: String(d.url || '').trim(),
    type: String(d.type || '').trim().slice(0, 100),
  }))
  if (data.documents.some((d) => !fileOk(d.url))) errors.documents = 'One of the documents did not upload properly — remove it and add it again'

  // ── Essays ──
  for (const key of ['essayWhy', 'essayPersonality']) {
    const v = typeof body[key] === 'string' ? body[key].trim().slice(0, 4000) : ''
    const n = words(v)
    if (n < ESSAY_MIN) errors[key] = `Please write at least ${ESSAY_MIN} words (you have ${n})`
    else if (n > ESSAY_MAX) errors[key] = `Please keep it to ${ESSAY_MAX} words (you have ${n})`
    data[key] = v
  }

  // ── Photo ──
  const photo = typeof body.passportPhoto === 'string' ? body.passportPhoto.trim() : ''
  if (!photo) errors.passportPhoto = 'Passport photo is required'
  else if (!fileOk(photo)) errors.passportPhoto = 'Please upload your passport photo again'
  else data.passportPhoto = photo

  return { data, errors }
}

module.exports = { cleanApplication, PROGRAMS, GENDERS, RELATIONS, GRADES, ESSAY_MIN, ESSAY_MAX, AGE_MIN, AGE_MAX }
