const mongoose = require('mongoose')

/**
 * A student placed in Achimota by the school placement system (CSSPS).
 * One row per JHS index number. The admissions office imports the placement
 * list, a token is generated for each student, and the student needs that
 * token (with their index number and name) before the online application
 * opens. A token is single-use: once an application is submitted with it,
 * the placement is marked `used` and linked to the new Student record.
 *
 * status:  awaiting-token → token-issued → used
 */
const PROGRAMMES = ['General Science', 'General Arts', 'Home Economics', 'Visual Arts', 'Agriculture']

const deliverySchema = new mongoose.Schema({
  channel: { type: String, enum: ['sms', 'email', 'office'], required: true },
  to:      { type: String },
  status:  { type: String, enum: ['simulated', 'sent', 'failed', 'collected'], required: true },
  by:      { type: String },              // admin display name
  at:      { type: Date, default: Date.now },
  error:   { type: String },
}, { _id: false })

const placedStudentSchema = new mongoose.Schema({
  jhsIndex:      { type: String, required: true, trim: true },
  fullName:      { type: String, required: true, trim: true },
  gender:        { type: String, enum: ['Male', 'Female'] },
  programme:     { type: String, enum: PROGRAMMES },
  residence:     { type: String, enum: ['Boarding', 'Day'] },
  aggregate:     { type: Number, min: 6, max: 54 },
  jhsSchool:     { type: String, trim: true },
  phone:         { type: String, trim: true },   // stored as +233XXXXXXXXX
  email:         { type: String, trim: true, lowercase: true },
  placementYear: { type: Number },
  notes:         { type: String },

  status: { type: String, enum: ['awaiting-token', 'token-issued', 'used'], default: 'awaiting-token' },

  token: {
    code:        { type: String },             // XXXXX-XXXXX, shown to admins on request only
    version:     { type: Number, default: 0 }, // bumped on regenerate; older tickets stop working
    generatedAt: { type: Date },
    generatedBy: { type: String },
    collectedAt: { type: Date },               // handed over at the admissions office
  },

  deliveries: [deliverySchema],

  application: {
    studentRef:  { type: mongoose.Schema.Types.ObjectId, ref: 'Student' },
    studentId:   { type: String },
    submittedAt: { type: Date },
  },

  importedBy: { type: String },
}, { timestamps: true })

placedStudentSchema.index({ jhsIndex: 1 }, { unique: true })
placedStudentSchema.index({ 'token.code': 1 }, { unique: true, sparse: true })
placedStudentSchema.index({ status: 1, placementYear: -1 })
placedStudentSchema.index({ fullName: 'text', jhsIndex: 'text' })

placedStudentSchema.statics.PROGRAMMES = PROGRAMMES

module.exports = mongoose.models.PlacedStudent || mongoose.model('PlacedStudent', placedStudentSchema)
