// Rate limits are kept in MongoDB, so they hold across restarts and processes.
const { test, before, after } = require('node:test')
const assert   = require('node:assert/strict')
const mongoose = require('mongoose')
const express  = require('express')
const { MongoMemoryServer } = require('mongodb-memory-server')
const { rateLimit } = require('../middleware/auth')
const RateLimitHit = require('../models/RateLimitHit')

let mongod

before(async () => {
  mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri())
  await RateLimitHit.syncIndexes()
})

after(async () => {
  await mongoose.disconnect()
  await mongod?.stop()
})

async function serve(limiter) {
  const app = express()
  app.post('/x', limiter, (req, res) => res.json({ ok: true }))
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)) })
  const url = `http://127.0.0.1:${server.address().port}/x`
  return { hit: async () => (await fetch(url, { method: 'POST' })).status, close: () => server.close() }
}

test('limit holds across a restart and resets after the window', async () => {
  const opts = { windowMs: 1500, max: 3, name: 'test-restart' }
  const a = await serve(rateLimit(opts))
  assert.deepEqual([await a.hit(), await a.hit(), await a.hit(), await a.hit()], [200, 200, 200, 429])
  a.close()

  // A new limiter (as after a server restart) sees the same count.
  const b = await serve(rateLimit(opts))
  assert.equal(await b.hit(), 429)
  await new Promise((r) => setTimeout(r, 1600))
  assert.equal(await b.hit(), 200)
  b.close()
})

test('concurrent first hits are all counted', async () => {
  const s = await serve(rateLimit({ windowMs: 60_000, max: 5, name: 'test-race' }))
  const codes = await Promise.all(Array.from({ length: 12 }, () => s.hit()))
  assert.equal(codes.filter((c) => c === 200).length, 5)
  s.close()
})

test('limiters with different names keep separate counts', async () => {
  const one = await serve(rateLimit({ windowMs: 60_000, max: 1, name: 'test-one' }))
  const two = await serve(rateLimit({ windowMs: 60_000, max: 1, name: 'test-two' }))
  assert.equal(await one.hit(), 200)
  assert.equal(await two.hit(), 200)
  assert.equal(await one.hit(), 429)
  one.close(); two.close()
})
