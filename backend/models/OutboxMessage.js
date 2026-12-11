const mongoose = require('mongoose')

// Every SMS / email the system sends (or, in demo mode, would have sent).
// In demo mode nothing leaves the server: the message is stored here with
// status 'simulated' so the admissions office can see exactly what the
// student would receive.
const outboxSchema = new mongoose.Schema({
  channel:   { type: String, enum: ['sms', 'email'], required: true },
  to:        { type: String, required: true },
  subject:   { type: String },
  body:      { type: String, required: true },
  provider:  { type: String, default: 'demo' },
  status:    { type: String, enum: ['simulated', 'sent', 'failed'], required: true },
  error:     { type: String },
  purpose:   { type: String, default: 'placement-token' },
  placement: { type: mongoose.Schema.Types.ObjectId, ref: 'PlacedStudent' },
  sentBy:    { type: String },
}, { timestamps: { createdAt: true, updatedAt: false } })

outboxSchema.index({ createdAt: -1 })
outboxSchema.index({ placement: 1, createdAt: -1 })

module.exports = mongoose.models.OutboxMessage || mongoose.model('OutboxMessage', outboxSchema)
