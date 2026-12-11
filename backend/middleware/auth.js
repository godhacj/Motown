/**
 * auth.js — signed session tokens for every account type + request guards.
 *
 * Token format:  v1.<base64url(JSON payload)>.<base64url(HMAC-SHA256)>
 * Payload:       { k: 'admin'|'teacher'|'student', sub, ids: [...], name, tv, iat, exp }
 *   sub  — the account's MongoDB _id
 *   ids  — every identifier the account may legitimately send for itself
 *          (_id, username, studentId / staffId), used by mustBeSelf()
 *   tv   — the account's tokenVersion when the token was issued. Changing the
 *          password bumps tokenVersion, so every older token stops working.
 *
 * The secret comes from AUTH_SECRET. Without it the server refuses to start in
 * production; in development a random secret is used (sessions reset on restart).
 *
 * Exports
 *   signToken(kind, account)      → token string
 *   authenticate                  → global middleware: sets req.auth if a valid token is sent
 *   requireUser(...kinds)         → 401 unless req.auth is one of kinds
 *   mustBeSelf({ params, body, query }) → 403 if a listed identity field names someone else
 *   rateLimit({ windowMs, max, key, name }) → limiter backed by MongoDB (in-memory fallback)
 *   authSocket(io)                → socket.io middleware: socket.data.auth from handshake token
 *   signTicket / verifyTicket     → short-lived signed payloads bound to one purpose
 */

const crypto = require('crypto')

const TTL = {
  admin:   12 * 60 * 60,          // 12 hours
  teacher: 7 * 24 * 60 * 60,      // 7 days
  student: 7 * 24 * 60 * 60,
}

let SECRET = process.env.AUTH_SECRET
if (!SECRET || SECRET.length < 32) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('AUTH_SECRET must be set (32+ characters) in production')
  }
  SECRET = crypto.randomBytes(48).toString('hex')
  console.warn('[auth] AUTH_SECRET not set — using a random secret; everyone is signed out when the server restarts.')
}

const b64url = (buf) => Buffer.from(buf).toString('base64url')
const hmac = (data) => crypto.createHmac('sha256', SECRET).update(data).digest('base64url')

function identifiersOf(kind, a) {
  const ids = [a._id, a.username, a.studentId, a.staffId].filter(Boolean).map(String)
  return [...new Set(ids)]
}

function signToken(kind, account) {
  const now = Math.floor(Date.now() / 1000)
  const name = account.displayName || [account.firstName, account.lastName].filter(Boolean).join(' ') || account.username
  const payload = { k: kind, sub: String(account._id), ids: identifiersOf(kind, account), name, tv: account.tokenVersion || 0, iat: now, exp: now + TTL[kind] }
  const body = b64url(JSON.stringify(payload))
  return `v1.${body}.${hmac(`v1.${body}`)}`
}

function verifyToken(token) {
  if (typeof token !== 'string') return null
  const parts = token.split('.')
  if (parts.length !== 3 || parts[0] !== 'v1') return null
  const expected = hmac(`v1.${parts[1]}`)
  const given = parts[2]
  if (expected.length !== given.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(given))) return null
  let payload
  try { payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) } catch { return null }
  if (!payload?.sub || !TTL[payload.k] || !(payload.exp > Date.now() / 1000)) return null
  return { kind: payload.k, id: payload.sub, ids: new Set(payload.ids || [payload.sub]), name: payload.name, tv: payload.tv || 0 }
}

function bearer(req) {
  const h = req.headers.authorization || ''
  return h.startsWith('Bearer ') ? h.slice(7).trim() : null
}

// Signature + expiry are checked in verifyToken; this also confirms the
// account still exists and the token predates no password change.
const MODEL_FOR = { admin: 'AdminUser', teacher: 'Teacher', student: 'Student' }

async function currentDoc(auth) {
  if (!auth) return null
  const models = require('../schema') // lazy: schema.js doesn't depend on this file
  const fields = auth.kind === 'student' ? 'tokenVersion admission.status' : 'tokenVersion'
  const doc = await models[MODEL_FOR[auth.kind]].findById(auth.id).select(fields).lean()
  return doc && (doc.tokenVersion || 0) === auth.tv ? doc : null
}

// auth.applicant: an online applicant the admissions office hasn't admitted
// yet. They may only see their own application (see APPLICANT_PATHS).
async function verifySession(token) {
  const auth = verifyToken(token)
  try {
    const doc = await currentDoc(auth)
    if (!doc) return null
    auth.applicant = auth.kind === 'student' && !!doc.admission && doc.admission.status !== 'Admitted'
    return auth
  } catch { return null }
}

// What a not-yet-admitted applicant's session is good for: their application
// status, password, passkeys and settings. Everywhere else they're anonymous.
const APPLICANT_PATHS = /^\/api\/(students\/[^/]+\/(profile|password|passkeys?(\/[^/]+)?)|settings(\/.*)?)$/

// Sets req.auth for any valid, current token; never rejects (guards below do that).
async function authenticate(req, res, next) {
  const token = bearer(req)
  req.auth = token ? await verifySession(token) : null
  req.authTokenInvalid = !!token && !req.auth
  if (req.auth?.applicant && !APPLICANT_PATHS.test(req.originalUrl.split('?')[0])) req.auth = null
  next()
}

// X-Auth-Error tells the client its stored session is no longer usable, so it
// can sign the user out instead of showing a generic error.
function unauthorized(req, res, message) {
  res.set('X-Auth-Error', req.authTokenInvalid ? 'invalid' : 'missing')
  return res.status(401).json({ error: message })
}

const KIND_LABEL = { admin: 'an admin', teacher: 'a teacher', student: 'a student' }

function requireUser(...kinds) {
  const allowed = kinds.length ? kinds : ['admin', 'teacher', 'student']
  return (req, res, next) => {
    if (!req.auth) {
      return unauthorized(req, res, req.authTokenInvalid ? 'Your session has expired. Please sign in again.' : 'Please sign in first.')
    }
    if (!allowed.includes(req.auth.kind)) {
      return res.status(403).json({ error: `This needs ${allowed.map((k) => KIND_LABEL[k]).join(' or ')} account` })
    }
    next()
  }
}

/**
 * Identity fields the client sends about itself must match the token.
 * Usage: mustBeSelf({ params: ['userId'], body: ['senderId'], query: ['studentId'] })
 * Missing values are left for the route to handle; admins pass through.
 */
function mustBeSelf(spec) {
  return (req, res, next) => {
    if (!req.auth) return unauthorized(req, res, 'Please sign in first.')
    if (req.auth.kind === 'admin') return next()
    for (const [where, keys] of Object.entries(spec)) {
      const src = req[where] || {}
      for (const key of keys) {
        const v = src[key]
        if (v === undefined || v === null || v === '') continue
        if (!req.auth.ids.has(String(v))) {
          return res.status(403).json({ error: 'You can only do this for your own account' })
        }
      }
    }
    next()
  }
}

// ── Purpose-bound tickets ────────────────────────────────────────────────────
// Short-lived signed payloads that are not sign-in sessions, e.g. the
// application ticket issued once a placed student's token is verified.
// The purpose is part of the signed data, so a ticket for one purpose can
// never be accepted as another, nor as a session token (those start "v1.").
function signTicket(purpose, data, ttlSeconds) {
  const now = Math.floor(Date.now() / 1000)
  const body = b64url(JSON.stringify({ ...data, pur: purpose, iat: now, exp: now + ttlSeconds }))
  return `t1.${body}.${hmac(`t1.${purpose}.${body}`)}`
}

function verifyTicket(purpose, ticket) {
  if (typeof ticket !== 'string') return null
  const parts = ticket.split('.')
  if (parts.length !== 3 || parts[0] !== 't1') return null
  const expected = hmac(`t1.${purpose}.${parts[1]}`)
  if (expected.length !== parts[2].length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts[2]))) return null
  let payload
  try { payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) } catch { return null }
  if (payload?.pur !== purpose || !(payload.exp > Date.now() / 1000)) return null
  return payload
}

// ── Rate limiting ─────────────────────────────────────────────────────────────
// Counts live in MongoDB (models/RateLimitHit), so they survive restarts and
// are shared by every server process. If the database can't be reached the
// limiter falls back to counting in this process rather than letting
// everything through or blocking everyone.
function memoryCounter(windowMs) {
  const hits = new Map() // key -> { count, reset }
  const sweep = setInterval(() => {
    const now = Date.now()
    for (const [k, v] of hits) if (v.reset <= now) hits.delete(k)
  }, windowMs)
  sweep.unref?.()
  return (k, now) => {
    let entry = hits.get(k)
    if (!entry || entry.reset <= now) { entry = { count: 0, reset: now + windowMs }; hits.set(k, entry) }
    entry.count += 1
    return entry
  }
}

// One atomic update: start a new window if the old one has passed, else count.
async function storeCount(k, now, windowMs) {
  const mongoose = require('mongoose')
  if (mongoose.connection.readyState !== 1) throw new Error('database not connected')
  const RateLimitHit = require('../models/RateLimitHit')
  const nowDate = new Date(now)
  const live = { $gt: ['$reset', nowDate] }
  const doc = await RateLimitHit.collection.findOneAndUpdate(
    { _id: k },
    [{ $set: {
      count: { $cond: [live, { $add: ['$count', 1] }, 1] },
      reset: { $cond: [live, '$reset', new Date(now + windowMs)] },
    } }],
    { upsert: true, returnDocument: 'after' },
  )
  return { count: doc.count, reset: doc.reset.getTime() }
}

// name: keeps each limiter's counts apart in the shared store. Defaults to a
// fingerprint of the limiter's settings; give one when two limiters with the
// same settings must not share counts.
function rateLimit({ windowMs = 15 * 60 * 1000, max = 10, key = (req) => req.ip, message = 'Too many attempts. Please wait a few minutes and try again.', name } = {}) {
  const prefix = name || crypto.createHash('sha1').update(`${windowMs}|${max}|${message}|${key}`).digest('hex').slice(0, 10)
  const fallback = memoryCounter(windowMs)

  return async (req, res, next) => {
    const k = `${prefix}:${key(req)}`
    const now = Date.now()
    let entry
    try {
      entry = await storeCount(k, now, windowMs).catch((err) => {
        // Two first hits on the same key can race on the upsert; the second retries.
        if (err.code === 11000) return storeCount(k, now, windowMs)
        throw err
      })
    } catch {
      entry = fallback(k, now)
    }
    if (entry.count > max) {
      res.set('Retry-After', String(Math.max(1, Math.ceil((entry.reset - now) / 1000))))
      return res.status(429).json({ error: message })
    }
    next()
  }
}

// Logins: limit per IP + username so one person can't lock out everyone.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  key: (req) => `${req.ip}|${String(req.body?.username || '').toLowerCase().trim()}`,
  message: 'Too many sign-in attempts. Please wait 15 minutes and try again.',
})

// ── Socket.io ─────────────────────────────────────────────────────────────────
function authSocket(io) {
  io.use(async (socket, next) => {
    const auth = await verifySession(socket.handshake.auth?.token)
    socket.data.auth = auth?.applicant ? null : auth // applicants don't get chat / calls
    next() // anonymous sockets may connect; handlers check socket.data.auth
  })
}

/**
 * Short-lived signed state for multi-step flows (e.g. a passkey challenge):
 * sealState({ purpose, ... }, seconds) → opaque string; openState(str, purpose)
 * → the object, or null if tampered with, expired or for another purpose.
 * Prefixed 's1.' so it can never pass as a session token.
 */
function sealState(data, ttlSeconds = 300) {
  const body = b64url(JSON.stringify({ ...data, exp: Math.floor(Date.now() / 1000) + ttlSeconds }))
  return `s1.${body}.${hmac(`s1.${body}`)}`
}

function openState(sealed, purpose) {
  if (typeof sealed !== 'string') return null
  const [v, body, sig] = sealed.split('.')
  if (v !== 's1' || !body || !sig) return null
  const want = Buffer.from(hmac(`s1.${body}`))
  const got = Buffer.from(sig)
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    if (data.purpose !== purpose || !(data.exp > Date.now() / 1000)) return null
    return data
  } catch { return null }
}

module.exports = { signToken, verifyToken, signTicket, verifyTicket, verifySession, authenticate, requireUser, mustBeSelf, rateLimit, loginLimiter, authSocket, sealState, openState }
