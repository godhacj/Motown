// Badge key sounds: Media admins attach a Cloudinary clip to a key, can remove
// it again, and the public highlights feed carries it.  Run: npm test
const { test, before, after } = require('node:test')
const assert   = require('node:assert/strict')
const mongoose = require('mongoose')
const express  = require('express')
const { MongoMemoryServer } = require('mongodb-memory-server')

const { AdminUser, CampusHighlight } = require('../schema')
const { signToken, authenticate } = require('../middleware/auth')

let mongod, server, base, mediaToken, otherToken
const CLIP = 'https://res.cloudinary.com/demo/video/upload/v1/motown/badge-audio/key1.mp3'

before(async () => {
  mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri())
  await CampusHighlight.syncIndexes()

  const app = express()
  app.use(express.json())
  app.use(authenticate)
  app.use('/api/campus-highlights', require('../routes/campusHighlights'))
  app.use('/api/admin/media', require('../routes/adminMedia'))
  app.use('/api/media', require('../routes/media'))
  await new Promise((r) => { server = app.listen(0, r) })
  base = `http://127.0.0.1:${server.address().port}`

  mediaToken = signToken('admin', await AdminUser.create({ username: 'media', password: 'x', portal: 'media', displayName: 'Media' }))
  otherToken = signToken('admin', await AdminUser.create({ username: 'chapel', password: 'x', portal: 'chapel', displayName: 'Chapel' }))
})

after(async () => {
  server?.close()
  await mongoose.disconnect()
  await mongod?.stop()
})

async function call(method, path, body, token) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: res.status, body: await res.json().catch(() => null) }
}

const slot = { title: 'Main Campus', description: 'Historic campus', image: 'https://res.cloudinary.com/demo/image/upload/a.jpg' }

test('a Media admin can give a key its own sound', async () => {
  const r = await call('PUT', '/api/admin/media/highlights/1', { ...slot, sound: CLIP }, mediaToken)
  assert.equal(r.status, 200)
  assert.equal(r.body.sound, CLIP)
  const pub = await call('GET', '/api/campus-highlights')
  assert.equal(pub.body.find((h) => h.order === 1).sound, CLIP)
})

test('saving without a sound field leaves the sound alone', async () => {
  const r = await call('PUT', '/api/admin/media/highlights/1', { ...slot, title: 'Main Campus (new)' }, mediaToken)
  assert.equal(r.status, 200)
  assert.equal(r.body.sound, CLIP)
})

test('an empty sound removes it (the key falls back to its built-in note)', async () => {
  const r = await call('PUT', '/api/admin/media/highlights/1', { ...slot, sound: '' }, mediaToken)
  assert.equal(r.status, 200)
  assert.equal(r.body.sound, undefined)
})

test('only uploaded files are accepted as sounds', async () => {
  for (const sound of ['javascript:alert(1)', 'https://evil.example/x.mp3', `${CLIP} trailing`]) {
    const r = await call('PUT', '/api/admin/media/highlights/2', { ...slot, sound }, mediaToken)
    assert.equal(r.status, 400, sound)
  }
})

test('other admins and the public cannot change keys or upload key sounds', async () => {
  assert.equal((await call('PUT', '/api/admin/media/highlights/1', { ...slot, sound: CLIP }, otherToken)).status, 403)
  assert.equal((await call('PUT', '/api/admin/media/highlights/1', { ...slot, sound: CLIP })).status, 401)
  const anon = await fetch(`${base}/api/media/upload/badge-audio`, { method: 'POST' })
  assert.equal(anon.status, 401)
  const other = await fetch(`${base}/api/media/upload/badge-audio`, { method: 'POST', headers: { Authorization: `Bearer ${otherToken}` } })
  assert.equal(other.status, 403)
})

test('the file library sees a key sound as in use, so it is not deleted by accident', async () => {
  await call('PUT', '/api/admin/media/highlights/2', { ...slot, sound: CLIP }, mediaToken)
  const files = express()
  files.use(express.json()); files.use(authenticate)
  files.use('/api/admin/files', require('../routes/adminFiles'))
  const srv = await new Promise((r) => { const s = files.listen(0, () => r(s)) })
  try {
    const res = await fetch(`http://127.0.0.1:${srv.address().port}/api/admin/files/usage?publicId=motown/badge-audio/key1`, { headers: { Authorization: `Bearer ${mediaToken}` } })
    const body = await res.json()
    assert.equal(res.status, 200)
    assert.ok(body.usedBy.some((u) => u.model === 'CampusHighlight' && u.field === 'sound'), JSON.stringify(body))
  } finally { srv.close() }
})
