// Run: npm test   (starts a throwaway in-memory MongoDB; no setup needed)
const { test, before, after } = require('node:test')
const assert   = require('node:assert/strict')
const mongoose = require('mongoose')
const { MongoMemoryServer } = require('mongodb-memory-server')
const Student  = require('../models/Student')
const Counter  = require('../models/Counter')
const { nextProspectStudentId } = require('../utils/applicantId')

let mongod

before(async () => {
  mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri())
  await Student.syncIndexes()
})

after(async () => {
  await mongoose.disconnect()
  await mongod?.stop()
})

const seed = (studentId) => Student.create({ studentId, username: studentId, password: 'x', firstName: 'Test', lastName: 'Applicant', isProspect: true })

test('next id after ACH-P-999 and ACH-P-1000 is ACH-P-1001', async () => {
  await Student.deleteMany({})
  await Counter.deleteMany({})
  await seed('ACH-P-999')
  await seed('ACH-P-1000')
  assert.equal(await nextProspectStudentId(), 'ACH-P-1001')
  assert.equal(await nextProspectStudentId(), 'ACH-P-1002')
})

test('ids stay unique and increasing past 999 under concurrency', async () => {
  await Student.deleteMany({})
  await Counter.deleteMany({})
  await seed('ACH-P-990')
  const ids = await Promise.all(Array.from({ length: 30 }, () => nextProspectStudentId()))
  const nums = ids.map(id => Number(id.slice('ACH-P-'.length))).sort((a, b) => a - b)
  assert.equal(new Set(ids).size, 30)
  assert.deepEqual(nums, Array.from({ length: 30 }, (_, i) => 991 + i))
})

test('first applicant gets ACH-P-001', async () => {
  await Student.deleteMany({})
  await Counter.deleteMany({})
  assert.equal(await nextProspectStudentId(), 'ACH-P-001')
})
