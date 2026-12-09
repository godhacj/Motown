/**
 * admission.js — what happens when the admissions office decides on an
 * online application (Admin → Data → Student data → Applications).
 *
 * decide(student, { status, note, classLevel }, adminName) mutates and saves
 * the student, and on admission: activates the account, places a boarder in a
 * house and opens their clearance record. Returns { assignedHouse }.
 */
const { AchiHouse, Clearance } = require('../schema')

const DECISIONS = ['Pending', 'Admitted', 'Waitlisted', 'Rejected']

// Mirrors the enum on clearanceSchema.departments.dept in backend/schema.js
const CLEARANCE_DEPTS = ['Library', 'House Master', 'PTA', 'Disciplinary Committee', 'Admin/Finance', 'ICT', 'Chapel']

class DecisionError extends Error {
  constructor(message, status = 400) { super(message); this.name = 'DecisionError'; this.status = status }
}

async function assignRandomHouse(housingGender) {
  const query = housingGender === 'Male'
    ? { type: 'boarding', gender: 'boys' }
    : { type: 'boarding', gender: 'girls', name: { $ne: 'HOUSE_18_TBC' } }
  const houses = await AchiHouse.find(query).select('_id name')
  if (!houses.length) return null
  return houses[Math.floor(Math.random() * houses.length)]
}

async function decide(student, { status, note, classLevel, housingGender } = {}, adminName = 'Admissions') {
  if (!student.admission) throw new DecisionError('This student did not apply online', 409)
  if (!DECISIONS.includes(status)) throw new DecisionError('Pick a decision')
  const current = student.admission.status
  if (current === 'Admitted' && status !== 'Admitted') {
    throw new DecisionError('This applicant has already been admitted. Change their record in Student data instead.', 409)
  }
  if (typeof note === 'string' && note.trim().length > 1000) throw new DecisionError('Keep the note to 1000 characters')

  student.admission.status = status
  if (typeof note === 'string') student.admission.note = note.trim()
  student.admission.decidedAt = new Date()
  student.admission.decidedBy = adminName

  let assignedHouse = null
  if (status === 'Admitted' && current !== 'Admitted') {
    student.status = 'Active'
    if (['SHS 1', 'SHS 2', 'SHS 3'].includes(classLevel)) student.classLevel = classLevel
    else if (!student.classLevel) student.classLevel = 'SHS 1'

    if (student.campus === 'Boarding' && !student.house) {
      const pool = student.gender === 'Prefer not to say' ? (housingGender || student.admission.housingPool) : student.gender
      if (student.gender === 'Prefer not to say' && !['Male', 'Female'].includes(pool)) {
        throw new DecisionError('Choose the boarding pool (Male or Female) for this applicant')
      }
      const house = await assignRandomHouse(pool)
      if (house) {
        student.house = house.name
        assignedHouse = house
      }
    }
  }

  await student.save()

  if (assignedHouse) await AchiHouse.updateOne({ _id: assignedHouse._id }, { $addToSet: { students: student._id } })
  if (status === 'Admitted' && current !== 'Admitted' && !(await Clearance.findOne({ studentId: student._id }))) {
    // New admissions start with a clean slate — nothing outstanding yet.
    await Clearance.create({
      studentId: student._id,
      departments: CLEARANCE_DEPTS.map((dept) => ({ dept, cleared: true, detail: 'No outstanding items — newly admitted.' })),
      allCleared: true,
    })
  }
  return { assignedHouse: assignedHouse ? assignedHouse.name : null }
}

module.exports = { decide, DecisionError, DECISIONS, CLEARANCE_DEPTS }
