const express = require('express')
const { SchoolProfile } = require('../schema')
const router  = express.Router()

// Public: the About page's content. Edited only by Media admins
// (PUT /api/admin/media/about) — there is deliberately no write route here.
router.get('/', async (req, res) => {
  try {
    const profile = await SchoolProfile.findOne().select('-updatedBy -__v').lean()
    res.json(profile || {})
  } catch (err) { res.status(500).json({ error: err.message }) }
})

module.exports = router
