// Per-step checks for the online application (ProspectStudent.jsx).
// Mirrors backend/utils/application.js — keep the two in step; the server's
// copy is the one that counts.

export const ESSAY_MIN = 150
export const ESSAY_MAX = 500
export const AGE_MIN = 10
export const AGE_MAX = 25
export const PHOTO_MAX_MB = 5
export const DOC_MAX_MB = 10
export const DOC_MAX = 8

export const wordCount = (s = '') => s.trim().split(/\s+/).filter(Boolean).length
const phoneOk = (s) => /^\+?[\d\s()-]{9,20}$/.test(s) && s.replace(/\D/g, '').length >= 9 && s.replace(/\D/g, '').length <= 15
const emailOk = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)
const nameOk = (s) => /^[\p{L}][\p{L}\p{M}' .-]*$/u.test(s)

export function ageOn(dob, when = new Date()) {
  let age = when.getFullYear() - dob.getFullYear()
  const m = when.getMonth() - dob.getMonth()
  if (m < 0 || (m === 0 && when.getDate() < dob.getDate())) age--
  return age
}

/** Oldest and youngest allowed birth dates, for the date picker. */
export function dobBounds(today = new Date()) {
  const iso = (d) => d.toISOString().slice(0, 10)
  const y = today.getFullYear()
  return { min: iso(new Date(y - AGE_MAX - 1, today.getMonth(), today.getDate() + 1)), max: iso(new Date(y - AGE_MIN, today.getMonth(), today.getDate())) }
}

export function validateStage(stage, form) {
  const errs = {}
  const req = (key, label = 'Required') => { if (!String(form[key] || '').trim()) errs[key] = label }

  if (stage === 'biometric') {
    if (form.passportPhotoStatus === 'uploading') errs.passportPhoto = 'Your photo is still uploading — wait a moment'
    else if (!form.passportPhotoUrl) errs.passportPhoto = 'Please upload your passport photo'
  }
  if (stage === 'personal') {
    ;['firstName', 'lastName', 'hometown', 'placeOfBirth', 'homeAddress', 'nationality'].forEach((k) => req(k))
    ;['firstName', 'middleName', 'lastName'].forEach((k) => {
      if (form[k]?.trim() && !errs[k] && !nameOk(form[k].trim())) errs[k] = 'Letters only, please'
    })
    if (!form.gender) errs.gender = 'Required'
    if (!form.dob) errs.dob = 'Required'
    else {
      const d = new Date(form.dob)
      if (Number.isNaN(d.getTime())) errs.dob = 'Enter a valid date'
      else { const a = ageOn(d); if (a < AGE_MIN || a > AGE_MAX) errs.dob = `Applicants must be between ${AGE_MIN} and ${AGE_MAX} years old` }
    }
  }
  if (stage === 'guardian') {
    if (!form.guardians.length) errs.guardians = 'Add at least one parent or guardian'
    form.guardians.forEach((g, i) => {
      if (!g.name.trim()) errs[`guardian_${i}_name`] = 'Required'
      if (!g.relation) errs[`guardian_${i}_relation`] = 'Required'
      if (!g.address.trim()) errs[`guardian_${i}_address`] = 'Required'
      if (!g.phone.trim()) errs[`guardian_${i}_phone`] = 'Required'
      else if (!phoneOk(g.phone.trim())) errs[`guardian_${i}_phone`] = 'Enter a valid phone number, e.g. +233 24 123 4567'
      if (g.email.trim() && !emailOk(g.email.trim())) errs[`guardian_${i}_email`] = 'Enter a valid email address'
    })
  }
  if (stage === 'examination') {
    req('jhsIndex'); req('previousSchool'); req('previousSchoolLocation')
    const idx = form.jhsIndex.replace(/\s+/g, '')
    if (idx && !/^\d{8,14}$/.test(idx)) errs.jhsIndex = 'Your BECE index number is 8 to 14 digits'
    form.beceResults.forEach((r, i) => {
      if (!r.subject.trim() && !r.grade) return
      if (!r.subject.trim()) errs[`bece_${i}_subject`] = 'Name the subject'
      if (!r.grade) errs[`bece_${i}_grade`] = 'Pick a grade'
    })
  }
  if (stage === 'program' && !form.program) errs.program = 'Please select a programme'
  if (stage === 'campus') {
    if (!form.campus) errs.campus = 'Please select Day or Boarding'
    if (form.campus === 'Boarding' && form.gender === 'Prefer not to say' && !form.housingGenderOverride) errs.housingGenderOverride = 'Please choose a housing pool'
  }
  if (stage === 'additional') {
    if (form.files.some((f) => f.status === 'uploading')) errs.documents = 'Wait for your documents to finish uploading'
    else if (form.files.some((f) => f.status === 'error')) errs.documents = 'Remove the documents that failed to upload, or add them again'
  }
  if (stage === 'essay') {
    for (const key of ['essayWhy', 'essayPersonality']) {
      const n = wordCount(form[key])
      if (n < ESSAY_MIN) errs[key] = `Please write at least ${ESSAY_MIN} words (you have ${n})`
      else if (n > ESSAY_MAX) errs[key] = `Please keep it to ${ESSAY_MAX} words (you have ${n})`
    }
  }
  return errs
}

/** Which step a server error belongs to, so the applicant lands on it. */
export function stageOfField(key) {
  if (/^(passportPhoto|passkey)$/.test(key)) return 'biometric'
  if (/^guardian/.test(key)) return 'guardian'
  if (/^(jhsIndex|previousSchool|bece)/.test(key)) return 'examination'
  if (key === 'program') return 'program'
  if (/^(campus|housingGenderOverride)$/.test(key)) return 'campus'
  if (/^(documents|records)$/.test(key)) return 'additional'
  if (/^essay/.test(key)) return 'essay'
  return 'personal'
}
