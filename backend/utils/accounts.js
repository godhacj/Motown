/**
 * accounts.js — creating student and teacher sign-in accounts from the Data
 * portal, one at a time or from a spreadsheet (CSV) import.
 *
 * Each new account gets a temporary password, shown once to the office, and
 * must choose its own at first sign-in (see utils/password.js). The sign-in ID
 * is the student ID / staff ID: given by the office, or assigned from a
 * counter (ACH-S-0001…, ACH-T-001…) when left blank.
 */
const bcrypt = require('bcryptjs')
const Counter = require('../models/Counter')
const { tempPassword } = require('./password')

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Highest number among ids that look like <prefix><digits>.
async function maxExisting(Model, field, prefix) {
  const docs = await Model.find({ [field]: new RegExp(`^${escapeRegex(prefix)}\\d+$`) }).select(field).lean()
  return docs.reduce((m, d) => Math.max(m, Number(String(d[field]).slice(prefix.length)) || 0), 0)
}

// Next free id in a named sequence. The counter is first raised to the highest
// id already in use (seeded or typed in by hand), and ids someone has already
// taken are skipped.
async function nextId({ counterId, prefix, pad, Model, field }) {
  if (!(await Counter.exists({ _id: counterId }))) {
    const max = await maxExisting(Model, field, prefix)
    await Counter.updateOne({ _id: counterId }, { $max: { seq: max } }, { upsert: true }).catch((err) => {
      if (err.code !== 11000) throw err   // two first uses raced: the other created it
    })
  }
  for (;;) {
    const c = await Counter.findOneAndUpdate({ _id: counterId }, { $inc: { seq: 1 } }, { new: true, upsert: true }).lean()
    const id = `${prefix}${String(c.seq).padStart(pad, '0')}`
    if (!(await Model.exists({ $or: [{ [field]: id }, { username: id }] }))) return id
  }
}

// ── Field cleaning ────────────────────────────────────────────────────────────

class RowError extends Error {}

// Match an option case-insensitively ("shs 2" → "SHS 2"); '' → undefined.
function pick(value, options, label) {
  const v = String(value ?? '').trim()
  if (!v) return undefined
  const hit = options.find((o) => o.toLowerCase() === v.toLowerCase())
  if (!hit) throw new RowError(`${label} "${v}" isn't one of: ${options.join(', ')}`)
  return hit
}

const text = (v) => { const s = String(v ?? '').trim(); return s || undefined }
const list = (v) => (Array.isArray(v) ? v : String(v ?? '').split(/[;\n]/)).map((x) => String(x).trim()).filter(Boolean)

function yesNo(v) {
  if (typeof v === 'boolean') return v
  const s = String(v ?? '').trim().toLowerCase()
  if (!s) return undefined
  if (['yes', 'y', 'true', '1'].includes(s)) return true
  if (['no', 'n', 'false', '0'].includes(s)) return false
  throw new RowError(`"${v}" should be yes or no`)
}

function date(v) {
  const s = String(v ?? '').trim()
  if (!s) return undefined
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) throw new RowError(`"${s}" isn't a date (use YYYY-MM-DD)`)
  return d
}

function email(v) {
  const s = text(v)
  if (s && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw new RowError(`"${s}" isn't an email address`)
  return s?.toLowerCase()
}

function signInId(v, label) {
  const s = text(v)
  if (s && !/^[A-Za-z0-9][A-Za-z0-9._/-]{1,39}$/.test(s)) throw new RowError(`${label} "${s}" may use only letters, numbers and . _ / -`)
  return s
}

const PROGRAMS = ['General Science', 'General Arts', 'Home Economics', 'Visual Arts', 'Agriculture']
const FORMS = ['SHS 1', 'SHS 2', 'SHS 3']

const KINDS = {
  student: {
    label: 'Student',
    idField: 'studentId',
    idLabel: 'Student ID',
    sequence: { counterId: 'studentId', prefix: 'ACH-S-', pad: 4 },
    clean(b) {
      return {
        studentId:      signInId(b.studentId, 'Student ID'),
        firstName:      text(b.firstName),
        middleName:     text(b.middleName),
        lastName:       text(b.lastName),
        dob:            date(b.dob),
        gender:         pick(b.gender, ['Male', 'Female', 'Prefer not to say'], 'Gender'),
        nationality:    text(b.nationality),
        hometown:       text(b.hometown),
        denomination:   text(b.denomination),
        classLevel:     pick(b.classLevel, FORMS, 'Form'),
        program:        pick(b.program, PROGRAMS, 'Programme'),
        campus:         pick(b.campus, ['Boarding', 'Day'], 'Campus'),
        house:          text(b.house),
        status:         pick(b.status, ['Active', 'Inactive', 'Graduated', 'Suspended'], 'Status'),
        indexNumber:    text(b.indexNumber),
        jhsIndex:       text(b.jhsIndex),
        prefectPosition: text(b.prefectPosition),
        email:          email(b.email),
        homeAddress:    text(b.homeAddress),
        poBox:          text(b.poBox),
        disability:     yesNo(b.disability),
        disabilityNote: text(b.disabilityNote),
      }
    },
    required: ['firstName', 'lastName', 'classLevel'],
    defaults: { role: 'student', isProspect: false, status: 'Active' },
  },
  teacher: {
    label: 'Teacher',
    idField: 'staffId',
    idLabel: 'Staff ID',
    sequence: { counterId: 'staffId', prefix: 'ACH-T-', pad: 3 },
    clean(b) {
      return {
        staffId:        signInId(b.staffId, 'Staff ID'),
        firstName:      text(b.firstName),
        lastName:       text(b.lastName),
        gender:         pick(b.gender, ['Male', 'Female', 'Other'], 'Gender'),
        nationality:    text(b.nationality),
        email:          email(b.email),
        phone:          text(b.phone),
        address:        text(b.address),
        department:     pick(b.department, PROGRAMS, 'Department'),
        yearGroup:      pick(b.yearGroup, FORMS, 'Year group'),
        role:           pick(b.role, ['teacher', 'hod', 'hod_assistant'], 'Portal role'),
        position:       text(b.position),
        qualification:  text(b.qualification),
        yearsOfService: b.yearsOfService === '' || b.yearsOfService == null ? undefined : Number(b.yearsOfService),
        status:         pick(b.status, ['Active', 'On Leave', 'Retired', 'Resigned'], 'Status'),
        subjects:       b.subjects == null ? undefined : list(b.subjects),
      }
    },
    required: ['firstName', 'lastName'],
    defaults: { role: 'teacher', status: 'Active' },
  },
}

const LABELS = { firstName: 'First name', lastName: 'Last name', classLevel: 'Form' }

/**
 * Create one account. Returns { record, username, temporaryPassword }.
 * Throws RowError with a message for the office when the data is wrong.
 * canSetRole: only Management may make someone an HOD from here.
 */
async function createAccount(kind, Model, body, { canSetRole = false } = {}) {
  const k = KINDS[kind]
  const fields = k.clean(body || {})
  for (const f of k.required) if (!fields[f]) throw new RowError(`${LABELS[f]} is required`)
  if (Number.isNaN(fields.yearsOfService)) throw new RowError('Years of service should be a number')
  if (fields.role && fields.role !== 'teacher' && !canSetRole) throw new RowError('Only Management can make someone an HOD or HOD assistant')
  Object.keys(fields).forEach((key) => fields[key] === undefined && delete fields[key])

  if (fields.email && await Model.exists({ email: fields.email })) throw new RowError(`${fields.email} already belongs to another ${k.label.toLowerCase()}`)

  let id = fields[k.idField]
  if (id) {
    if (await Model.exists({ $or: [{ [k.idField]: id }, { username: id }] })) throw new RowError(`${k.idLabel} ${id} is already in use`)
  } else {
    id = await nextId({ ...k.sequence, Model, field: k.idField })
  }

  const temporaryPassword = tempPassword()
  try {
    const doc = await Model.create({
      ...k.defaults,
      ...fields,
      [k.idField]: id,
      username: id,
      password: await bcrypt.hash(temporaryPassword, 10),
      mustChangePassword: true,
    })
    const { password, tokenVersion, passkeys, fingerprint, ...record } = doc.toObject()
    return { record, username: id, temporaryPassword }
  } catch (err) {
    if (err.code === 11000) throw new RowError(`That ${Object.keys(err.keyPattern || {})[0] === 'email' ? 'email' : k.idLabel.toLowerCase()} is already in use`)
    if (err.name === 'ValidationError') throw new RowError(Object.values(err.errors).map((e) => e.message).join('; '))
    throw err
  }
}

const MAX_IMPORT = 500

module.exports = { createAccount, nextId, RowError, MAX_IMPORT, KINDS }
