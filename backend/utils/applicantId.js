const Student = require('../models/Student')
const Counter = require('../models/Counter')

const PREFIX     = 'ACH-P-'
const COUNTER_ID = 'applicantId'

function formatApplicantId(n) {
  return `${PREFIX}${String(n).padStart(3, '0')}`
}

// Highest numeric suffix among existing ACH-P-<digits> ids. Compared as numbers,
// not strings: a string sort puts ACH-P-999 after ACH-P-1000.
async function maxExistingApplicantNumber() {
  const [row] = await Student.aggregate([
    { $match: { studentId: /^ACH-P-\d+$/ } },
    { $project: { n: { $convert: {
      input: { $substrCP: ['$studentId', PREFIX.length, 32] },
      to: 'long', onError: 0, onNull: 0,
    } } } },
    { $group: { _id: null, max: { $max: '$n' } } },
  ])
  return row ? Number(row.max) : 0
}

// Raise the counter to at least the current max id. $max never lowers it, so
// this is safe to call at any time (first use, or after a duplicate-key clash
// caused by ids inserted outside this generator, e.g. by a seed script).
async function syncApplicantCounter() {
  const max = await maxExistingApplicantNumber()
  try {
    await Counter.updateOne({ _id: COUNTER_ID }, { $max: { seq: max } }, { upsert: true })
  } catch (err) {
    // Two first-time upserts raced; the other one created the doc. Apply $max again.
    if (err.code !== 11000) throw err
    await Counter.updateOne({ _id: COUNTER_ID }, { $max: { seq: max } })
  }
}

async function nextProspectStudentId() {
  const exists = await Counter.exists({ _id: COUNTER_ID })
  if (!exists) await syncApplicantCounter()
  const counter = await Counter.findOneAndUpdate(
    { _id: COUNTER_ID },
    { $inc: { seq: 1 } },
    { upsert: true, new: true },
  ).lean()
  return formatApplicantId(counter.seq)
}

module.exports = { nextProspectStudentId, syncApplicantCounter, formatApplicantId }
