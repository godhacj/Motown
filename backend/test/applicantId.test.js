// Run: MONGO_TEST_URI=mongodb://127.0.0.1:27017/motown_test npm test
// The database named in MONGO_TEST_URI is dropped before and after the run.
const { test, before, after } = require('node:test')
const assert   = require('node:assert/strict')
const mongoose = require('mongoose')
const Student  = require('../models/Student')
const Counter  = require('../models/Counter')
const { nextProspectStudentId } = require('../utils/applicantId')

const uri  = process.env.MONGO_TEST_URI
const skip = uri ? false : 'set MONGO_TEST_URI to a throwaway MongoDB database'

before(async () => {
  if (skip) return
  await mongoose.connect(uri)
  await mongoose.connection.dropDatabase()
  await Student.syncIndexes()
})

after(async () => {
  if (skip) return
  await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
})

const seed = (studentId) => Student.create({ studentId, username: studentId, password: 'x', isProspect: true })

test('next id after ACH-P-999 and ACH-P-1000 is ACH-P-1001', { skip }, async () => {
  await Student.deleteMany({})
  await Counter.deleteMany({})
  await seed('ACH-P-999')
  await seed('ACH-P-1000')
  assert.equal(await nextProspectStudentId(), 'ACH-P-1001')
  assert.equal(await nextProspectStudentId(), 'ACH-P-1002')
})

test('ids stay unique and increasing past 999 under concurrency', { skip }, async () => {
  await Student.deleteMany({})
  await Counter.deleteMany({})
  await seed('ACH-P-990')
  const ids = await Promise.all(Array.from({ length: 30 }, () => nextProspectStudentId()))
  const nums = ids.map(id => Number(id.slice('ACH-P-'.length))).sort((a, b) => a - b)
  assert.equal(new Set(ids).size, 30)
  assert.deepEqual(nums, Array.from({ length: 30 }, (_, i) => 991 + i))
})

test('first applicant gets ACH-P-001', { skip }, async () => {
  await Student.deleteMany({})
  await Counter.deleteMany({})
  assert.equal(await nextProspectStudentId(), 'ACH-P-001')
})
