const mongoose = require('mongoose')

// Named monotonic sequences, e.g. { _id: 'applicantId', seq: 1042 }.
// Incremented atomically with $inc so concurrent requests never get the same value.
const counterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 },
}, { versionKey: false })

module.exports = mongoose.models.Counter || mongoose.model('Counter', counterSchema)
