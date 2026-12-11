/**
 * placement.js — helpers for placement tokens.
 *
 *   normalizeIndex('0010 2030 4522') → '001020304522'
 *   normalizePhone('024 123 4567')   → '+233241234567'
 *   normalizeToken('abcde fghjk')    → 'ABCDE-FGHJK'
 *   nameMatches('MENSAH Kwame Ofori', 'mensah') → true
 *   parsePlacementRow({ ... })       → { value, error }
 *   assignTokens(Model, docs, by)    → generates unique codes
 */
const crypto = require('crypto')

// No look-alikes (0/O, 1/I/L) so codes can be read out over the phone.
const TOKEN_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const TOKEN_LENGTH = 10

function generateTokenCode() {
  // Rejection sampling keeps every character equally likely.
  const out = []
  const limit = 256 - (256 % TOKEN_ALPHABET.length)
  while (out.length < TOKEN_LENGTH) {
    for (const b of crypto.randomBytes(16)) {
      if (b < limit && out.length < TOKEN_LENGTH) out.push(TOKEN_ALPHABET[b % TOKEN_ALPHABET.length])
    }
  }
  return `${out.slice(0, 5).join('')}-${out.slice(5).join('')}`
}

function normalizeToken(s) {
  const raw = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (raw.length !== TOKEN_LENGTH) return null
  return `${raw.slice(0, 5)}-${raw.slice(5)}`
}

function normalizeIndex(s) {
  return String(s ?? '').replace(/[\s\-/]/g, '').toUpperCase()
}

// Ghana numbers: 0XXXXXXXXX, 233XXXXXXXXX or +233XXXXXXXXX → +233XXXXXXXXX.
// Other international numbers are kept if they start with + and look valid.
function normalizePhone(s) {
  const raw = String(s ?? '').replace(/[\s\-().]/g, '')
  if (!raw) return null
  if (/^0\d{9}$/.test(raw)) return `+233${raw.slice(1)}`
  if (/^233\d{9}$/.test(raw)) return `+${raw}`
  if (/^\+233\d{9}$/.test(raw)) return raw
  if (/^\d{9}$/.test(raw)) return `+233${raw}`
  if (/^\+\d{8,15}$/.test(raw)) return raw
  return undefined // present but not a phone number
}

const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

const words = (s) => String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^A-Z]+/).filter(Boolean)

// The applicant types their surname (or several names); every word they type
// must appear in the placement name. Order doesn't matter, since lists vary
// between "SURNAME Firstname" and "Firstname SURNAME".
function nameMatches(fullName, typed) {
  const have = new Set(words(fullName))
  const given = words(typed)
  return given.length > 0 && given.some((w) => w.length >= 2) && given.every((w) => have.has(w))
}

const PROGRAMME_ALIASES = {
  'GENERAL SCIENCE': 'General Science', 'SCIENCE': 'General Science', 'GEN SCIENCE': 'General Science', 'GEN SCI': 'General Science',
  'GENERAL ARTS': 'General Arts', 'ARTS': 'General Arts', 'GEN ARTS': 'General Arts',
  'HOME ECONOMICS': 'Home Economics', 'HOME ECONS': 'Home Economics', 'HOME ECON': 'Home Economics',
  'VISUAL ARTS': 'Visual Arts', 'VISUAL ART': 'Visual Arts',
  'AGRICULTURE': 'Agriculture', 'AGRIC': 'Agriculture', 'AGRICULTURAL SCIENCE': 'Agriculture', 'GENERAL AGRICULTURE': 'Agriculture',
}

function normalizeProgramme(s) {
  const key = String(s || '').toUpperCase().replace(/[^A-Z ]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!key) return null
  return PROGRAMME_ALIASES[key] || undefined
}

function normalizeResidence(s) {
  const v = String(s || '').trim().toLowerCase()
  if (!v) return null
  if (/^(boarding|boarder|b)$/.test(v)) return 'Boarding'
  if (/^(day|day student|d)$/.test(v)) return 'Day'
  return undefined
}

function normalizeGender(s) {
  const v = String(s || '').trim().toLowerCase()
  if (!v) return null
  if (/^(m|male|boy)$/.test(v)) return 'Male'
  if (/^(f|female|girl)$/.test(v)) return 'Female'
  return undefined
}

/**
 * Validate one imported row (keys already mapped to our field names).
 * Returns { value } or { error }. Optional fields that are present but
 * unreadable are errors, so a bad column mapping is noticed early.
 */
function parsePlacementRow(row) {
  const jhsIndex = normalizeIndex(row.jhsIndex)
  const fullName = String(row.fullName || '').replace(/\s+/g, ' ').trim()
  if (!jhsIndex) return { error: 'Missing JHS index number' }
  if (!/^[A-Z0-9]{6,20}$/.test(jhsIndex)) return { error: `"${row.jhsIndex}" is not a valid index number` }
  if (!fullName) return { error: 'Missing name' }

  const value = { jhsIndex, fullName }
  const checks = [
    ['gender', normalizeGender, 'gender'],
    ['programme', normalizeProgramme, 'programme'],
    ['residence', normalizeResidence, 'residential status'],
    ['phone', normalizePhone, 'phone number'],
  ]
  for (const [key, fn, label] of checks) {
    if (row[key] == null || String(row[key]).trim() === '') continue
    const v = fn(row[key])
    if (v === undefined) return { error: `Unrecognised ${label} "${row[key]}"` }
    if (v) value[key] = v
  }
  if (row.email != null && String(row.email).trim()) {
    const e = String(row.email).trim().toLowerCase()
    if (!EMAIL_RX.test(e)) return { error: `Invalid email "${row.email}"` }
    value.email = e
  }
  if (row.aggregate != null && String(row.aggregate).trim() !== '') {
    const n = Number(row.aggregate)
    if (!Number.isInteger(n) || n < 6 || n > 54) return { error: `Aggregate "${row.aggregate}" must be a whole number from 6 to 54` }
    value.aggregate = n
  }
  if (row.jhsSchool) value.jhsSchool = String(row.jhsSchool).trim()
  if (row.placementYear) {
    const y = Number(row.placementYear)
    if (!Number.isInteger(y) || y < 2000 || y > 2100) return { error: `Invalid placement year "${row.placementYear}"` }
    value.placementYear = y
  }
  return { value }
}

/**
 * Give each placement doc a fresh token (unique across the collection).
 * Works through updateOne so a rare code collision is retried, not fatal.
 */
async function assignToken(Model, id, by) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateTokenCode()
    try {
      return await Model.findOneAndUpdate(
        { _id: id, status: { $ne: 'used' } },
        {
          $set: { 'token.code': code, 'token.generatedAt': new Date(), 'token.generatedBy': by, status: 'token-issued' },
          $unset: { 'token.collectedAt': 1 },
          $inc: { 'token.version': 1 },
        },
        { new: true },
      )
    } catch (err) {
      if (err.code !== 11000) throw err
    }
  }
  throw new Error('Could not generate a unique token; please try again')
}

module.exports = {
  generateTokenCode, normalizeToken, normalizeIndex, normalizePhone, nameMatches,
  normalizeProgramme, normalizeResidence, normalizeGender, parsePlacementRow, assignToken,
  TOKEN_ALPHABET,
}
