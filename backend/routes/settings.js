/**
 * /api/settings — the signed-in account's Settings page preferences.
 *
 *   GET    /                  → { settings, saved, updatedAt }   (defaults filled in)
 *   PATCH  /                  { settings: { key: value, … } } → same shape
 *   DELETE /                  reset to defaults → same shape
 *   POST   /sign-out-others   end every other session; returns { token } for this device
 *
 * The account comes from the session token (req.auth), never from the body,
 * so nobody can read or change someone else's preferences.
 */
const express = require('express')
const router = express.Router()
const models = require('../schema')
const { requireUser, rateLimit, signToken } = require('../middleware/auth')
const { validateSettings, withDefaults } = require('../utils/settingsSchema')

const { UserSettings } = models
const ACCOUNT_MODEL = { student: 'Student', teacher: 'Teacher', admin: 'AdminUser' }

const writeLimiter = rateLimit({ windowMs: 60 * 1000, max: 60, key: (req) => `settings|${req.auth?.id || req.ip}`, message: 'Too many changes at once. Please wait a moment.' })
const signOutLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5, key: (req) => `signout|${req.auth?.id || req.ip}` })

const owner = (req) => ({ userKind: req.auth.kind, userId: req.auth.id })
const shape = (doc) => ({
  settings: withDefaults(doc?.settings),
  saved: !!doc,
  updatedAt: doc?.updatedAt || null,
})

router.use(requireUser())

router.get('/', async (req, res) => {
  try {
    const doc = await UserSettings.findOne(owner(req)).lean()
    res.json(shape(doc))
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Could not load your settings' })
  }
})

router.patch('/', writeLimiter, async (req, res) => {
  const { clean, errors } = validateSettings(req.body?.settings)
  if (errors.length) return res.status(400).json({ error: errors[0], errors })
  if (!Object.keys(clean).length) return res.status(400).json({ error: 'No settings to save' })
  try {
    const $set = Object.fromEntries(Object.entries(clean).map(([k, v]) => [`settings.${k}`, v]))
    const doc = await UserSettings.findOneAndUpdate(
      owner(req),
      { $set },   // an upsert copies userKind/userId from the filter
      { upsert: true, returnDocument: 'after' },
    ).lean()
    res.json(shape(doc))
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Could not save your settings' })
  }
})

router.delete('/', writeLimiter, async (req, res) => {
  try {
    await UserSettings.deleteOne(owner(req))
    res.json(shape(null))
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Could not reset your settings' })
  }
})

// Bumping tokenVersion invalidates every token issued before now (see
// middleware/auth.js); this device carries on with the fresh one returned.
router.post('/sign-out-others', signOutLimiter, async (req, res) => {
  try {
    const Model = models[ACCOUNT_MODEL[req.auth.kind]]
    const account = await Model.findByIdAndUpdate(req.auth.id, { $inc: { tokenVersion: 1 } }, { new: true })
    if (!account) return res.status(404).json({ error: 'Account not found' })
    res.json({ token: signToken(req.auth.kind, account) })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Could not sign out your other devices' })
  }
})

module.exports = router
