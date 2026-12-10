const mongoose = require('mongoose')

// One row per rate-limit key and window, e.g. { _id: 'login:…|1.2.3.4|ama', count: 3, reset }.
// MongoDB deletes rows once `reset` has passed (TTL index), so counts survive
// restarts and are shared by every server process without growing forever.
const rateLimitHitSchema = new mongoose.Schema({
  _id:   { type: String, required: true },
  count: { type: Number, default: 0 },
  reset: { type: Date, required: true },
}, { versionKey: false })

rateLimitHitSchema.index({ reset: 1 }, { expireAfterSeconds: 0 })

module.exports = mongoose.models.RateLimitHit || mongoose.model('RateLimitHit', rateLimitHitSchema)
