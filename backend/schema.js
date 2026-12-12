/**
 * schema.js — Achimota School (Motown)
 * Master Mongoose schema definitions for all 22 collections.
 *
 * Push schemas + indexes to MongoDB (no data):
 *   node backend/schema.js
 *
 * Import models anywhere in the backend:
 *   const { Student, GalleryItem, Product, ... } = require('./schema')
 */

require('dotenv').config()
const mongoose = require('mongoose')

// Money is stored in cedis, rounded to the pesewa on every write, so sums
// like 0.1 + 0.2 never leave 0.30000000000000004 in the database.
const money = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? v : Math.round(Number(v) * 100) / 100)

// ─────────────────────────────────────────────────────────────────────────────
// SHARED SUB-SCHEMAS
// ─────────────────────────────────────────────────────────────────────────────

const commentSchema = new mongoose.Schema({
  authorId:     { type: mongoose.Schema.Types.ObjectId },
  authorName:   { type: String, required: true },
  authorAvatar: { type: String },
  text:         { type: String, required: true },
}, { timestamps: true })

const attachmentSchema = new mongoose.Schema({
  name: { type: String },
  url:  { type: String },
  type: { type: String, enum: ['pdf','image','doc','link','video','audio'] },
  // Voice notes carry their length in seconds so the player can draw a
  // duration before the audio element has loaded any metadata.
  duration: { type: Number },
}, { _id: false })

// ─────────────────────────────────────────────────────────────────────────────
// 1. STUDENTS
// ─────────────────────────────────────────────────────────────────────────────

const guardianSchema = new mongoose.Schema({
  name:       { type: String },
  relation:   { type: String, enum: ['Father','Mother','Uncle','Aunt','Sibling','Grandparent','Guardian','Other'] },
  occupation: { type: String },
  phone:      { type: String },
  email:      { type: String },
  address:    { type: String },
}, { _id: false })

const beceResultSchema = new mongoose.Schema({
  subject: { type: String },
  // WASSCE-style letters (older certificates) or the current BECE 1–9 scale
  grade:   { type: String, enum: ['A1','B2','B3','C4','C5','C6','D7','E8','F9','1','2','3','4','5','6','7','8','9'] },
}, { _id: false })

const additionalRecordSchema = new mongoose.Schema({
  title:       { type: String },
  description: { type: String },
  year:        { type: String },
}, { _id: false })

const applicantDocumentSchema = new mongoose.Schema({
  name: { type: String },
  url:  { type: String },
  type: { type: String },
}, { _id: false })

// A passkey the student registered with their device's fingerprint / face
// unlock (WebAuthn). Public key only — nothing secret is stored.
const passkeySchema = new mongoose.Schema({
  credentialId: { type: String, required: true },   // base64url
  publicKey:    { type: String, required: true },   // base64url COSE key
  counter:      { type: Number, default: 0 },
  transports:   [{ type: String }],
  deviceType:   { type: String },                    // 'singleDevice' | 'multiDevice'
  backedUp:     { type: Boolean },
  label:        { type: String },                    // e.g. "Registered during application"
  createdAt:    { type: Date, default: Date.now },
  lastUsedAt:   { type: Date },
}, { _id: false })

// Online applications: Pending until the admissions office decides.
// Absent on students who were never applicants (seeded / admitted earlier).
const admissionSchema = new mongoose.Schema({
  status:      { type: String, enum: ['Pending', 'Admitted', 'Waitlisted', 'Rejected'], default: 'Pending' },
  note:        { type: String },          // message shown to the applicant
  submittedAt: { type: Date, default: Date.now },
  decidedAt:   { type: Date },
  decidedBy:   { type: String },
  housingPool: { type: String, enum: ['Male', 'Female'] }, // boarders who chose 'Prefer not to say'
}, { _id: false })

const studentSchema = new mongoose.Schema({
  // Auth
  username: { type: String, required: true, unique: true, trim: true },
  password: { type: String, required: true },
  tokenVersion: { type: Number, default: 0 },  // see teacherSchema
  mustChangePassword: { type: Boolean, default: false },  // see teacherSchema
  passwordResetRequestedAt: { type: Date },
  role:     { type: String, default: 'student' },

  // Stage 1 — Biometric
  passportPhoto: { type: String },   // /media/avatars/<file>
  fingerprint:   { type: String },   // 'passkey' once a passkey is registered (legacy: 'captured')
  passkeys:      { type: [passkeySchema], default: undefined },

  // Stage 2 — Personal
  firstName:      { type: String, required: true, trim: true },
  middleName:     { type: String, trim: true },
  lastName:       { type: String, required: true, trim: true },
  dob:            { type: Date },
  gender:         { type: String, enum: ['Male','Female','Prefer not to say'] },
  hometown:       { type: String },
  placeOfBirth:   { type: String },
  nationality:    { type: String, default: 'Ghanaian' },
  ethnicGroup:    { type: String },
  denomination:   { type: String },   // free text on the application form, not a fixed enum
  disability:     { type: Boolean, default: false },
  disabilityNote: { type: String },
  homeAddress:    { type: String },
  poBox:          { type: String },
  email:          { type: String, lowercase: true },
  avatar:         { type: String },  // /media/avatars/<file>

  // Stage 3 — Guardians
  guardians: [guardianSchema],

  // Stage 4 — Examination
  jhsIndex:               { type: String },
  previousSchool:         { type: String },
  previousSchoolLocation: { type: String },
  beceResults:            [beceResultSchema],

  // Stage 5 — Programme
  program: { type: String, enum: ['General Science','General Arts','Home Economics','Visual Arts','Agriculture'] },

  // Syllabus → Track Completion: the class and electives the student picked.
  // Their teachers' ticks for that class are read from TopicCompletion.
  tracking: {
    type: new mongoose.Schema({
      program:   { type: String },
      class:     { type: mongoose.Schema.Types.ObjectId, ref: 'AchiClass' },
      electives: [{ type: String }],
      savedAt:   { type: Date },
    }, { _id: false }),
    default: undefined,
  },

  // Stage 6 — Campus
  campus: { type: String, enum: ['Boarding','Day'] },

  // Stage 7 — Additional records
  records:   [additionalRecordSchema],
  documents: [applicantDocumentSchema],   // applicant-supplied attachments (certs, medical reports, etc.)

  // Stage 8 — Essays
  essayWhy:         { type: String },
  essayPersonality: { type: String },

  // School-assigned
  studentId:       { type: String },
  classLevel:      { type: String, enum: ['SHS 1','SHS 2','SHS 3'] },
  house:           { type: String },
  indexNumber:     { type: String },
  prefectPosition: { type: String, default: 'None' },
  extracurricular: [{ type: String }],
  status:          { type: String, enum: ['Active','Inactive','Graduated','Suspended'], default: 'Active' },
  isProspect:      { type: Boolean, default: true },
  admission:       { type: admissionSchema, default: undefined },
}, { timestamps: true })

// All uniqueness + sparse handled here only — not on field definitions
studentSchema.index({ email:     1 }, { unique: true, sparse: true })
studentSchema.index({ studentId: 1 }, { unique: true, sparse: true })
studentSchema.index({ indexNumber: 1 }, { sparse: true })
studentSchema.index({ jhsIndex: 1 }, { sparse: true })
studentSchema.index({ 'passkeys.credentialId': 1 }, { sparse: true })
studentSchema.index({ 'admission.status': 1, 'admission.submittedAt': -1 }, { sparse: true })

const Student = mongoose.models.Student || mongoose.model('Student', studentSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 2. TEACHERS  (extended for Teacher Portal)
// ─────────────────────────────────────────────────────────────────────────────

const DEPT_ENUM = ['General Science','General Arts','Visual Arts','Home Economics','Agriculture']
const YEAR_ENUM = ['SHS 1','SHS 2','SHS 3']

const teacherSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true, trim: true },
  password: { type: String, required: true },
  // Bumped on password change; tokens carrying an older value stop working.
  tokenVersion: { type: Number, default: 0 },
  // Set when an office resets the password to a temporary one: sign-in then
  // gives no session until the person chooses a new password.
  mustChangePassword: { type: Boolean, default: false },
  passwordResetRequestedAt: { type: Date },   // "Forgot password?" request waiting for the office
  role:     { type: String, enum: ['teacher','hod','hod_assistant'], default: 'teacher' },

  firstName:      { type: String, required: true },
  lastName:       { type: String, required: true },
  email:          { type: String, lowercase: true },
  phone:          { type: String },
  photo:          { type: String },
  gender:         { type: String, enum: ['Male','Female','Other'] },
  nationality:    { type: String, default: 'Ghanaian' },
  address:        { type: String },

  staffId:        { type: String },
  // Achimota-specific department enum
  department:     { type: String, enum: DEPT_ENUM },
  yearGroup:      { type: String, enum: YEAR_ENUM },
  // Teacher Portal references (set by seed / admin)
  classTeacherOf: { type: mongoose.Schema.Types.ObjectId, ref: 'AchiClass' },
  subject:        { type: mongoose.Schema.Types.ObjectId, ref: 'Subject' },
  // Legacy / admin fields
  subjects:       [{ type: String }],
  classesHandled: [{ type: String }],
  position:       { type: String },
  qualification:  { type: String },
  yearsOfService: { type: Number, default: 0 },
  status:         { type: String, enum: ['Active','On Leave','Retired','Resigned'], default: 'Active' },
}, { timestamps: true })

teacherSchema.index({ email:   1 }, { unique: true, sparse: true })
teacherSchema.index({ staffId: 1 }, { unique: true, sparse: true })

const Teacher = mongoose.models.Teacher || mongoose.model('Teacher', teacherSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 3. ADMINS
// ─────────────────────────────────────────────────────────────────────────────

const adminSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  role:     { type: String, default: 'admin' },

  name:        { type: String, required: true },
  email:       { type: String, lowercase: true },
  phone:       { type: String },
  photo:       { type: String },  // /media/avatars/<file>

  adminId:     { type: String },
  adminType:   { type: String, required: true,
                 enum: ['Headmaster','Deputy','Academic','Finance','House','Domestic',
                        'ICT','Club','Chapel','Infrastructure','Records'] },
  department:  { type: String },
  permissions: [{ type: String }],
  status:      { type: String, enum: ['Active','Inactive'], default: 'Active' },
}, { timestamps: true })

adminSchema.index({ email:   1 }, { unique: true, sparse: true })
adminSchema.index({ adminId: 1 }, { unique: true, sparse: true })

const Admin = mongoose.models.Admin || mongoose.model('Admin', adminSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 4. GALLERY ITEMS
// ─────────────────────────────────────────────────────────────────────────────

// Teacher-submitted content awaiting / after Media review (absent = created by Media).
const submissionSchema = new mongoose.Schema({
  teacherId:   { type: mongoose.Schema.Types.ObjectId, ref: 'Teacher' },
  // The sender's name, whoever sent it (kept under this name for older records)
  teacherName: { type: String },
  // Who sent it: a teacher, a student (announcement requests) or another office
  fromKind:    { type: String, enum: ['teacher','student','office'] },
  studentId:   { type: mongoose.Schema.Types.ObjectId, ref: 'Student' },
  studentClass:{ type: String },   // e.g. "SHS 2 · Aggrey" — helps Media know who's asking
  state:       { type: String, enum: ['pending','approved','rejected'], default: 'pending' },
  submittedAt: { type: Date },
  reviewNote:  { type: String },
  reviewedAt:  { type: Date },
  reviewedBy:  { type: String },
  approvalId:  { type: mongoose.Schema.Types.ObjectId, ref: 'Approval' },
}, { _id: false })

const galleryItemSchema = new mongoose.Schema({
  src:             { type: String, required: true }, // /media/gallery/<file>
  type:            { type: String, enum: ['image','video'], default: 'image' },
  title:           { type: String, required: true, trim: true },
  description:     { type: String },
  category:        { type: String },
  aspectRatio:     { type: Number, default: 1.0 },
  date:            { type: String },
  publisher:       { type: String },
  publisherAvatar: { type: String },  // /media/avatars/<file>
  location:        { type: String },
  tags:            [{ type: String }],
  comments:        [commentSchema],
  likeCount:       { type: Number, default: 0 },
  saveCount:       { type: Number, default: 0 },
  shareCount:      { type: Number, default: 0 },
  isPublished:     { type: Boolean, default: true },
  submission:      { type: submissionSchema, default: undefined },
}, { timestamps: true })

galleryItemSchema.index({ 'submission.teacherId': 1, 'submission.state': 1 })
galleryItemSchema.index({ category: 1, isPublished: 1, createdAt: -1 })

const GalleryItem = mongoose.models.GalleryItem || mongoose.model('GalleryItem', galleryItemSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 5. PAGE POSTS  (school news / article feed)
// ─────────────────────────────────────────────────────────────────────────────

const pagePostSchema = new mongoose.Schema({
  title:        { type: String, required: true },
  body:         { type: String, required: true },
  excerpt:      { type: String },
  coverImage:   { type: String },  // /media/page/<file>
  category:     { type: String, enum: ['News','Event','Achievement','Notice','Sports','Academic'] },
  tags:         [{ type: String }],
  author:       { type: String },
  authorAvatar: { type: String },
  publishedAt:  { type: Date, default: Date.now },
  isPublished:  { type: Boolean, default: true },
  likeCount:    { type: Number, default: 0 },
  saveCount:    { type: Number, default: 0 },
  shareCount:   { type: Number, default: 0 },
  comments:     [commentSchema],
  submission:   { type: submissionSchema, default: undefined },
}, { timestamps: true })

pagePostSchema.index({ 'submission.teacherId': 1, 'submission.state': 1 })
pagePostSchema.index({ category: 1, isPublished: 1, publishedAt: -1 })

const PagePost = mongoose.models.PagePost || mongoose.model('PagePost', pagePostSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 6. PRODUCTS  (PTA Shop)
// ─────────────────────────────────────────────────────────────────────────────

const productSchema = new mongoose.Schema({
  name:        { type: String, required: true, trim: true },
  category:    { type: String, required: true,
                 enum: ['Apparel','Accessories','Stationery','Drinkware','House Items'] },
  price:       { type: Number, required: true, min: 0, set: money },
  image:       { type: String },  // /media/products/<file>
  description: { type: String },
  stock:       { type: Number, default: 0, min: 0 },
  sku:         { type: String, sparse: true },
  isAvailable: { type: Boolean, default: true },

  // Admin-only (never sent to the public shop): who supplies the item and the
  // paperwork for it — invoices, quality certificates, registration documents.
  supplier: {
    name:           { type: String, trim: true },
    contactPerson:  { type: String, trim: true },
    phone:          { type: String, trim: true },
    email:          { type: String, trim: true, lowercase: true },
    address:        { type: String },
    registrationNo: { type: String, trim: true },  // business / GRA registration
    notes:          { type: String },
  },
  supplierDocuments: [{
    name:       { type: String },
    url:        { type: String },
    type:       { type: String, enum: ['pdf', 'image', 'doc', 'link'] },
    label:      { type: String },   // e.g. "Invoice", "Quality certificate"
    uploadedAt: { type: Date, default: Date.now },
  }],
}, { timestamps: true })

productSchema.index({ category: 1, isAvailable: 1 })

// Billboard slides at the top of the PTA shop.
const shopBannerSchema = new mongoose.Schema({
  image:    { type: String, required: true },
  title:    { type: String, trim: true },
  subtitle: { type: String, trim: true },
  order:    { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
}, { timestamps: true })

const ShopBanner = mongoose.models.ShopBanner || mongoose.model('ShopBanner', shopBannerSchema)

const Product = mongoose.models.Product || mongoose.model('Product', productSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 7. ORDERS  (PTA Shop checkout)
// ─────────────────────────────────────────────────────────────────────────────

const orderItemSchema = new mongoose.Schema({
  productId:   { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  productName: { type: String },
  qty:         { type: Number, required: true, min: 1 },
  unitPrice:   { type: Number, required: true, set: money },
  subtotal:    { type: Number, set: money },
}, { _id: false })

const orderSchema = new mongoose.Schema({
  buyerName:     { type: String, required: true },
  buyerEmail:    { type: String, required: true },
  buyerPhone:    { type: String },
  deliveryNote:  { type: String },
  // Legacy: orders placed before deliveryMethod/deliveryFee/deliveryAddress
  // (below) stored delivery here. Kept so those orders still read back.
  delivery: {
    option:  { type: String, enum: ['school','standard','express'], default: 'school' },
    fee:     { type: Number, default: 0 },
    address: { type: String },
    city:    { type: String },
    region:  { type: String },
  },
  items:         [orderItemSchema],
  total:         { type: Number, required: true, set: money },
  paymentMethod: { type: String, enum: ['Mobile Money','Cash','Card','Bank Transfer'] },
  // Set by the server from DELIVERY_OPTIONS in routes/orders.js; never trusted from the client.
  deliveryMethod:  { type: String, enum: ['school','standard','express'], default: 'school' },
  deliveryFee:     { type: Number, default: 0, min: 0, set: money },
  deliveryAddress: { type: String },
  paymentStatus: { type: String, enum: ['Pending','Paid','Failed','Refunded'], default: 'Pending' },
  orderStatus:   { type: String, enum: ['Pending','Processing','Fulfilled','Cancelled'], default: 'Pending' },
  reference:     { type: String, sparse: true },
  placedAt:      { type: Date, default: Date.now },
  // Set once a cancelled order's items are back in stock, so it never happens twice.
  stockReturned: { type: Boolean, default: false },
  // Online payment (utils/payments.js). provider 'demo' takes no money.
  payment: {
    provider:  { type: String, enum: ['demo', 'paystack'] },
    status:    { type: String, enum: ['awaiting', 'paid', 'failed', 'abandoned'] },
    channel:   { type: String },        // e.g. mobile_money, card
    paidAt:    { type: Date },
    amount:    { type: Number, set: money },   // what the provider confirmed, in cedis
    lastError: { type: String },
  },
}, { timestamps: true })

orderSchema.index({ paymentStatus: 1, orderStatus: 1, placedAt: -1 })

const Order = mongoose.models.Order || mongoose.model('Order', orderSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 8. ACADEMIC ASSESSMENTS
// ─────────────────────────────────────────────────────────────────────────────

const subjectScoreSchema = new mongoose.Schema({
  name:            { type: String, required: true },
  type:            { type: String, enum: ['core','elective'] },
  exerciseScore:   { type: Number, default: 0 },   // weight 20 %
  assignmentScore: { type: Number, default: 0 },   // weight 15 %
  projectScore:    { type: Number, default: 0 },   // weight 15 %
  groupWorkScore:  { type: Number, default: 0 },   // weight 10 %
  examScore:       { type: Number, default: 0 },   // weight 40 %
  noExam:          { type: Boolean, default: false },
  total:           { type: Number },
  grade:           { type: String },
  remark:          { type: String },
}, { _id: false })

const assessmentSchema = new mongoose.Schema({
  studentId:         { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
  academicYear:      { type: String, required: true },
  form:              { type: String, required: true, enum: ['SHS 1','SHS 2','SHS 3'] },
  term:              { type: String, required: true, enum: ['Term 1','Term 2','Term 3'] },
  subjects:          [subjectScoreSchema],
  classPosition:     { type: Number },
  overallTotal:      { type: Number },
  overallGrade:      { type: String },
  classMasterRemark: { type: String },
  headmasterRemark:  { type: String },
}, { timestamps: true })

assessmentSchema.index(
  { studentId: 1, academicYear: 1, form: 1, term: 1 },
  { unique: true }
)

const Assessment = mongoose.models.Assessment || mongoose.model('Assessment', assessmentSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 9. ATTENDANCE RECORDS
// ─────────────────────────────────────────────────────────────────────────────

const weekAttendanceSchema = new mongoose.Schema({
  week: { type: Number },            // 1–13
  days: [{ type: Boolean }],         // [Mon, Tue, Wed, Thu, Fri]
}, { _id: false })

const attendanceSchema = new mongoose.Schema({
  studentId:     { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
  academicYear:  { type: String, required: true },
  form:          { type: String, required: true, enum: ['SHS 1','SHS 2','SHS 3'] },
  term:          { type: String, required: true, enum: ['Term 1','Term 2','Term 3'] },
  weeks:         [weekAttendanceSchema],
  totalDays:     { type: Number, default: 65 },
  daysPresent:   { type: Number, default: 0 },
  daysAbsent:    { type: Number, default: 0 },
  attendancePct: { type: Number, default: 0 },
}, { timestamps: true })

attendanceSchema.index(
  { studentId: 1, academicYear: 1, form: 1, term: 1 },
  { unique: true }
)

const Attendance = mongoose.models.Attendance || mongoose.model('Attendance', attendanceSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 10. ACHIEVEMENTS
// ─────────────────────────────────────────────────────────────────────────────

const achievementSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, unique: true },

  awards: [{
    title:       { type: String },
    year:        { type: String },
    description: { type: String },
    issuedBy:    { type: String },
  }],

  merits: [{
    title:       { type: String },
    year:        { type: String },
    description: { type: String },
  }],

  disciplinaryCases: [{
    title:      { type: String },
    date:       { type: Date },
    detail:     { type: String },
    resolution: { type: String },
    severity:   { type: String, enum: ['Minor','Major','Expulsion'] },
  }],
}, { timestamps: true })

const Achievement = mongoose.models.Achievement || mongoose.model('Achievement', achievementSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 11. CLEARANCE RECORDS
// ─────────────────────────────────────────────────────────────────────────────

const clearanceSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, unique: true },

  departments: [{
    dept:      { type: String,
                 enum: ['Library','House Master','PTA','Disciplinary Committee','Admin/Finance','ICT','Chapel'] },
    cleared:   { type: Boolean, default: false },
    detail:    { type: String },
    clearedBy: { type: String },
    clearedAt: { type: Date },
  }],

  allCleared: { type: Boolean, default: false },
  exitDate:   { type: Date },
}, { timestamps: true })

const Clearance = mongoose.models.Clearance || mongoose.model('Clearance', clearanceSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 12. HOUSES
// ─────────────────────────────────────────────────────────────────────────────

const houseSchema = new mongoose.Schema({
  houseName:    { type: String, required: true, unique: true },
  color:        { type: String, required: true },
  houseType:    { type: String, enum: ['Boys','Girls','Mixed'], required: true },
  housemaster:  { type: String },
  captain:      { type: String },
  viceCaptain:  { type: String },
  totalMembers: { type: Number, default: 0 },
  points:       { type: Number, default: 0 },

  events: [{
    eventName:    { type: String },
    date:         { type: Date },
    result:       { type: String },
    pointsEarned: { type: Number },
  }],
}, { timestamps: true })

const House = mongoose.models.House || mongoose.model('House', houseSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 13. CLUBS
// ─────────────────────────────────────────────────────────────────────────────

const clubSchema = new mongoose.Schema({
  clubName:      { type: String, required: true, unique: true, trim: true },
  category:      { type: String,
                   enum: ['Academic','Sports','Arts','Cultural','Religious','Service','STEM','Other'] },
  description:   { type: String },
  clubHead:      { type: String },
  patronTeacher: { type: mongoose.Schema.Types.ObjectId, ref: 'Teacher' },
  totalMembers:  { type: Number, default: 0 },
  status:        { type: String, enum: ['Active','Inactive','Suspended'], default: 'Active' },
  meetingDay:    { type: String,
                   enum: ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'] },
  meetingTime:   { type: String },
  meetingVenue:  { type: String },

  members: [{
    studentId:  { type: mongoose.Schema.Types.ObjectId, ref: 'Student' },
    name:       { type: String },
    role:       { type: String, enum: ['President','Vice President','Secretary','Member','Other'] },
    joinedDate: { type: Date, default: Date.now },
    status:     { type: String, enum: ['Active','Inactive'], default: 'Active' },
  }],

  activities: [{
    title:       { type: String },
    date:        { type: Date },
    description: { type: String },
    outcome:     { type: String },
  }],
}, { timestamps: true })

const Club = mongoose.models.Club || mongoose.model('Club', clubSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 14. ANNOUNCEMENTS
// ─────────────────────────────────────────────────────────────────────────────

const announcementSchema = new mongoose.Schema({
  title:       { type: String, required: true, trim: true },
  content:     { type: String, required: true },
  priority:    { type: String, enum: ['high','medium','low'], default: 'medium' },
  audience:    [{ type: String, enum: ['all','students','teachers','admins','parents'] }],
  authorId:    { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
  authorName:  { type: String },
  publishedAt: { type: Date, default: Date.now },
  expiresAt:   { type: Date },
  isPublished: { type: Boolean, default: true },
  isPinned:    { type: Boolean, default: false },
  attachments: [attachmentSchema],
  // When people were told about it (utils/announce.js); unset until it goes live.
  notifiedAt:  { type: Date },
  // Posted by a teacher or another office: waits for Media approval (absent = posted by Media).
  submission:  { type: submissionSchema, default: undefined },
}, { timestamps: true })

announcementSchema.index({ priority: 1, isPublished: 1, publishedAt: -1 })
announcementSchema.index({ 'submission.state': 1, 'submission.submittedAt': -1 })

const Announcement = mongoose.models.Announcement || mongoose.model('Announcement', announcementSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 15. MESSAGES  (in-app chat)
// ─────────────────────────────────────────────────────────────────────────────

const messageSchema = new mongoose.Schema({
  type:         { type: String, enum: ['direct','group'], required: true },
  participants: [{ type: mongoose.Schema.Types.ObjectId }],
  groupName:    { type: String },
  groupType:    { type: String, enum: ['class','club','prefect','house','staff','general'] },
  groupAvatar:  { type: String },
  groupDescription: { type: String },
  isLocked:     { type: Boolean, default: false },
  totalMembers: { type: Number },
  // Groups people create themselves from Chat → Groups. The creator is the
  // first admin; only admins add members or send invites.
  createdBy:    { type: mongoose.Schema.Types.ObjectId },
  admins:       [{ type: mongoose.Schema.Types.ObjectId }],
  // People invited by ID (not in the inviter's chats). They join only once
  // they accept the invite card sent to their inbox.
  invites: [{
    inviteeId: { type: mongoose.Schema.Types.ObjectId, required: true },
    invitedBy: { type: mongoose.Schema.Types.ObjectId },
    invitedAt: { type: Date, default: Date.now },
    status:    { type: String, enum: ['pending','accepted','declined'], default: 'pending' },
  }],

  messages: [{
    senderId:     { type: mongoose.Schema.Types.ObjectId, required: true },
    senderName:   { type: String },
    senderAvatar: { type: String },
    text:         { type: String },
    sentAt:       { type: Date, default: Date.now },
    attachments:  [attachmentSchema],
    // Delivery receipts drive the tick state on the sender's side:
    // one tick = stored, two grey = in deliveredTo, two accent = in readBy.
    deliveredTo:  [{ type: mongoose.Schema.Types.ObjectId }],
    readBy:       [{ type: mongoose.Schema.Types.ObjectId }],
    // Quoted message this one replies to. Denormalised on purpose — the
    // quote must survive even if the original is later edited.
    replyTo: {
      messageId:  { type: mongoose.Schema.Types.ObjectId },
      senderName: { type: String },
      text:       { type: String },
      type:       { type: String },
    },
    edited:       { type: Boolean, default: false },
    editedAt:     { type: Date },
    // text   — an ordinary message
    // system — "Ama created the group", "Kofi joined" (centred, no bubble)
    // invite — a group invitation card in a direct chat, with Join/Decline
    kind:         { type: String, enum: ['text','system','invite'], default: 'text' },
    invite: {
      groupId:          { type: mongoose.Schema.Types.ObjectId },
      groupName:        { type: String },
      groupAvatar:      { type: String },
      groupDescription: { type: String },
      status:           { type: String, enum: ['pending','accepted','declined','expired'] },
    },
  }],
}, { timestamps: true })

messageSchema.index({ participants: 1 })
messageSchema.index({ 'invites.inviteeId': 1 })
messageSchema.index({ groupType: 1 })

const Message = mongoose.models.Message || mongoose.model('Message', messageSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 15b. REPORTS  (incident / absence / feedback / general reports)
// ─────────────────────────────────────────────────────────────────────────────

const reportSchema = new mongoose.Schema({
  submitterId:   { type: mongoose.Schema.Types.ObjectId, required: true },
  submitterRole: { type: String, enum: ['Student', 'Teacher'] },
  submitterName: { type: String },   // null when submitted anonymously
  anonymous:     { type: Boolean, default: false },
  type:          { type: String, enum: ['Incident Report', 'Absence Report', 'Feedback to Teacher', 'General Report'], required: true },
  subject:       { type: String, required: true, trim: true },
  body:          { type: String, required: true },
  status:        { type: String, enum: ['pending', 'in_review', 'reviewed'], default: 'pending' },
  reviewedBy:    { type: mongoose.Schema.Types.ObjectId },
  reviewedAt:    { type: Date },
  reviewNote:    { type: String },
  // Which admin portal handles it (see routes/reports.js ROUTING)
  routedTo:      { type: String, enum: ['house', 'academics', 'management'] },
  // Type-specific details
  teacherId:     { type: mongoose.Schema.Types.ObjectId, ref: 'Teacher' },  // Feedback to Teacher
  teacherName:   { type: String },
  incidentDate:  { type: Date },
  location:      { type: String, trim: true },
  absenceFrom:   { type: Date },
  absenceTo:     { type: Date },
  reviewerName:  { type: String },
  readByTeacherAt: { type: Date },
}, { timestamps: true })

reportSchema.index({ submitterId: 1, createdAt: -1 })
reportSchema.index({ routedTo: 1, status: 1, createdAt: -1 })
reportSchema.index({ teacherId: 1, createdAt: -1 })

const Report = mongoose.models.Report || mongoose.model('Report', reportSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 16. LIBRARY RESOURCES
// ─────────────────────────────────────────────────────────────────────────────

const libraryResourceSchema = new mongoose.Schema({
  title:           { type: String, required: true, trim: true },
  author:          { type: String },
  isbn:            { type: String, sparse: true },
  category:        { type: String,
                     enum: ['Textbook','Fiction','Non-Fiction','Reference','Journal','Digital','Past Papers'] },
  subject:         { type: String },
  publisher:       { type: String },
  yearPublished:   { type: Number },
  edition:         { type: String },
  description:     { type: String },  // short synopsis shown on the detail sheet
  pages:           { type: Number },
  totalCopies:     { type: Number, default: 1, min: 0 },
  availableCopies: { type: Number, default: 1, min: 0 },
  coverImage:      { type: String },  // /media/library/<file>
  fileUrl:         { type: String },  // /media/library/<file>
  isDigital:       { type: Boolean, default: false },
  isAvailable:     { type: Boolean, default: true },

  borrowHistory: [{
    studentId:  { type: mongoose.Schema.Types.ObjectId, ref: 'Student' },
    borrowedAt: { type: Date },
    returnDue:  { type: Date },
    returnedAt: { type: Date },
    status:     { type: String, enum: ['Active','Returned','Overdue'] },
  }],
}, { timestamps: true })

libraryResourceSchema.index({ category: 1, subject: 1, isAvailable: 1 })
libraryResourceSchema.index({ isDigital: 1, isAvailable: 1 })

const LibraryResource = mongoose.models.LibraryResource || mongoose.model('LibraryResource', libraryResourceSchema)

const libraryBorrowRequestSchema = new mongoose.Schema({
  resourceId: { type: mongoose.Schema.Types.ObjectId, ref: 'LibraryResource', required: true },
  studentId: { type: String, required: true },
  studentObjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student' },
  studentName: { type: String },
  studentNumber: { type: String },
  dueDate: { type: Date },
  note: { type: String },
  // pending → issued (approved + handed over) → returned
  // pending → rejected | cancelled (by the student)
  // 'approved' is kept for records created before 'issued' existed.
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected', 'issued', 'returned', 'cancelled'],
    default: 'pending',
  },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser' },
  approvedAt: { type: Date },
  loanId:     { type: mongoose.Schema.Types.ObjectId },  // LibraryResource.borrowHistory[]._id
  returnedAt: { type: Date },
  rejectedReason: { type: String },
}, { timestamps: true })

libraryBorrowRequestSchema.index({ studentId: 1, status: 1, createdAt: -1 })
libraryBorrowRequestSchema.index({ resourceId: 1, status: 1 })

const LibraryBorrowRequest = mongoose.models.LibraryBorrowRequest || mongoose.model('LibraryBorrowRequest', libraryBorrowRequestSchema)

const digitalResourceSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  description: { type: String, required: true },
  category: {
    type: String,
    enum: ['Textbook', 'Reference', 'Research', 'Study Notes', 'Essay', 'Past Paper', 'Other'],
    default: 'Reference',
  },
  fileUrl: { type: String },
  uploadedBy: { type: String },
  uploadedByObjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student' },
  uploaderName: { type: String },
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected'],
    default: 'pending',
  },
  adminNote: { type: String },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser' },
  approvedAt: { type: Date },
  tags: [{ type: String }],
}, { timestamps: true })

digitalResourceSchema.index({ status: 1, createdAt: -1 })

digitalResourceSchema.index({ category: 1, status: 1 })

const DigitalResource = mongoose.models.DigitalResource || mongoose.model('DigitalResource', digitalResourceSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 17. SYLLABUSES
// ─────────────────────────────────────────────────────────────────────────────

const syllabusTopicSchema = new mongoose.Schema({
  weekNumber:  { type: Number },
  topicTitle:  { type: String },
  subtopics:   [{ type: String }],
  objectives:  [{ type: String }],
  resources:   [{ type: String }],
  completed:   { type: Boolean, default: false },
  completedAt: { type: Date },
})

const syllabusSchema = new mongoose.Schema({
  subject:      { type: String, required: true },
  form:         { type: String, required: true, enum: ['SHS 1','SHS 2','SHS 3'] },
  term:         { type: String, required: true, enum: ['Term 1','Term 2','Term 3'] },
  academicYear: { type: String, required: true },
  program:      { type: String,
                  enum: ['General Science','General Arts','Home Economics','Visual Arts','Agriculture','All'] },
  teacherId:    { type: mongoose.Schema.Types.ObjectId, ref: 'Teacher' },
  teacherName:  { type: String },

  topics: [syllabusTopicSchema],

  fileAttachments: [attachmentSchema],
  overview:        { type: String },

  // Live (public) version is the fields above. Seeded/legacy docs have no
  // isPublished and count as published.
  isPublished:  { type: Boolean, default: false },
  publishedAt:  { type: Date },

  // Teacher's working copy. Edits never touch the live version until
  // Academics approves; then draft content is copied over and cleared.
  draft: {
    type: new mongoose.Schema({
      overview:        { type: String },
      topics:          [syllabusTopicSchema],
      fileAttachments: [attachmentSchema],
      state:           { type: String, enum: ['draft','pending','rejected'], default: 'draft' },
      submittedAt:     { type: Date },
      reviewNote:      { type: String },
      reviewedAt:      { type: Date },
      approvalId:      { type: mongoose.Schema.Types.ObjectId, ref: 'Approval' },
    }, { _id: false }),
    default: undefined,
  },
  lastReview: {
    decision:  { type: String, enum: ['approved','rejected'] },
    note:      { type: String },
    by:        { type: String },
    at:        { type: Date },
  },
}, { timestamps: true })

syllabusSchema.index({ teacherId: 1, updatedAt: -1 })
syllabusSchema.index({ 'draft.state': 1 })
syllabusSchema.index(
  { subject: 1, form: 1, term: 1, academicYear: 1, program: 1 },
  { unique: true }
)

const Syllabus = mongoose.models.Syllabus || mongoose.model('Syllabus', syllabusSchema)

// Term dates set by Academics. Used to work out "this week" on the Syllabus
// pages and whether a class is behind its weekly plan. One row per term.
const termCalendarSchema = new mongoose.Schema({
  academicYear: { type: String, required: true },
  term:         { type: String, required: true, enum: ['Term 1','Term 2','Term 3'] },
  startDate:    { type: Date, required: true },
  endDate:      { type: Date, required: true },
  updatedBy:    { type: String },
}, { timestamps: true })

termCalendarSchema.index({ academicYear: 1, term: 1 }, { unique: true })
termCalendarSchema.index({ startDate: 1 })

const TermCalendar = mongoose.models.TermCalendar || mongoose.model('TermCalendar', termCalendarSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 18. CHAPEL RECORDS
// ─────────────────────────────────────────────────────────────────────────────

const chapelSchema = new mongoose.Schema({
  chapelName:   { type: String, required: true,
                  enum: ['Aggrey Chapel','Catholic Chapel','General Assembly'] },
  denomination: { type: String, enum: ['Protestant','Catholic','Interdenominational','Islamic','Other'] },

  services: [{
    date:         { type: Date, required: true },
    time:         { type: String },
    topic:        { type: String },
    speaker:      { type: String },
    scriptureRef: { type: String },
  }],

  attendance: [{
    studentId:    { type: mongoose.Schema.Types.ObjectId, ref: 'Student' },
    date:         { type: Date },
    present:      { type: Boolean, default: false },
    exempted:     { type: Boolean, default: false },
    exemptReason: { type: String },
  }],
}, { timestamps: true })

const Chapel = mongoose.models.Chapel || mongoose.model('Chapel', chapelSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 19. INFRASTRUCTURE
// ─────────────────────────────────────────────────────────────────────────────

const infrastructureSchema = new mongoose.Schema({
  facilityName:  { type: String, required: true, unique: true },
  category:      { type: String,
                   enum: ['Classroom','Laboratory','Dormitory','Sports','Chapel',
                          'Dining','Admin','ICT','Library','Other'] },
  location:      { type: String },
  capacity:      { type: Number },
  condition:     { type: String,
                   enum: ['Excellent','Good','Fair','Poor','Under Repair'], default: 'Good' },
  lastInspected: { type: Date },
  inspectedBy:   { type: String },

  maintenanceLogs: [{
    date:        { type: Date },
    description: { type: String },
    cost:        { type: Number, set: money },
    contractor:  { type: String },
    status:      { type: String, enum: ['Pending','In Progress','Completed'] },
  }],

  images: [{ type: String }],  // /media/infrastructure/<file>
  coords: [{ type: Number }],  // [lat, lng]
}, { timestamps: true })

const Infrastructure = mongoose.models.Infrastructure || mongoose.model('Infrastructure', infrastructureSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 20. MAP LOCATIONS
// ─────────────────────────────────────────────────────────────────────────────

const mapLocationSchema = new mongoose.Schema({
  locationId:  { type: String, unique: true },
  name:        { type: String, required: true },
  category:    { type: String,
                 enum: ['academic','residential','sports','dining','worship','admin','facility'] },
  description: { type: String },
  coords:      { type: [Number], required: true },  // [lat, lng]
  color:       { type: String },
  icon:        { type: String },
  // Shown in the public map's details panel (Admin → Media → Map)
  images:      [{ type: String }],                       // up to 8 photo URLs
  hours:       [{                                        // weekly opening times, school time (Africa/Accra)
    _id:   false,
    days:  [{ type: Number, min: 0, max: 6 }],           // 0 = Sunday … 6 = Saturday
    open:  { type: String },                             // 'HH:MM'
    close: { type: String },                             // 'HH:MM', after open
  }],
  hoursNote:   { type: String, maxlength: 200 },         // e.g. 'Closed on public holidays'
  contact:     { type: String, maxlength: 200 },         // phone, email, office or person to ask
  isActive:    { type: Boolean, default: true },
}, { timestamps: true })

mapLocationSchema.index({ category: 1, isActive: 1 })

const MapLocation = mongoose.models.MapLocation || mongoose.model('MapLocation', mapLocationSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 21. SCHOOL PROFILE  (singleton — upsert, never insert twice)
// ─────────────────────────────────────────────────────────────────────────────

const schoolProfileSchema = new mongoose.Schema({
  // Everything the About page shows; edited in Admin → Media → About
  // (shape and limits: backend/utils/aboutProfile.js).
  schoolName:   { type: String, default: 'Achimota School' },
  tagline:      { type: String },
  motto:        { type: String, default: 'Ut Omnes Unum Sint' },
  mottoMeaning: { type: String },
  intro:        { type: String },
  type:         { type: String, default: 'Public Boarding / Day' },
  founded:      { type: Number, default: 1924 },
  location:     { type: String, default: 'Accra, Ghana' },
  coverImage:   { type: String },
  logo:         { type: String },  // /media/school/<file>

  stats: [{ _id: false, value: String, label: String }],

  welcome: {
    title:   { type: String },
    message: { type: String },
    name:    { type: String },
    role:    { type: String },
    photo:   { type: String },
  },
  headmaster: { type: String },
  deputy:     { type: String },
  leadership: [{ _id: false, name: String, role: String, photo: String }],

  mission: { type: String },
  vision:  { type: String },
  values:  [{ _id: false, icon: String, title: String, text: String }],

  history: [{ _id: false, year: String, title: String, text: String, image: String }],

  houses:        [{ _id: false, name: String, color: String, motto: String, houseMaster: String }],
  anthemTitle:   { type: String },
  anthem:        [{ type: String }],
  anthemAudio:   { type: String },
  anthemCredits: { type: String },
  chaplaincy:    [{ name: String, denomination: String, chaplain: String }],

  poBox:           { type: String },
  website:         { type: String },
  phone:           { type: String },
  email:           { type: String },
  visitingHours:   { type: String },
  mapPlace:        { type: String },  // a MapLocation locationId for "See it on the map"
  serviceContacts: [{ _id: false, service: String, phone: String, email: String, hours: String }],

  faqs: [{
    _id:      false,
    category: { type: String },
    question: { type: String },
    answer:   { type: String },
  }],

  socialMedia: {
    facebook:  { type: String },
    instagram: { type: String },
    twitter:   { type: String },
    youtube:   { type: String },
    linkedin:  { type: String },
    tiktok:    { type: String },
  },

  // Order and visibility of the page's sections
  sections: [{ _id: false, key: String, visible: { type: Boolean, default: true } }],
  updatedBy: { type: String },
}, { timestamps: true })

const SchoolProfile = mongoose.models.SchoolProfile || mongoose.model('SchoolProfile', schoolProfileSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 22. CONFERENCE SESSIONS
// ─────────────────────────────────────────────────────────────────────────────

// Live conferences (routes/conferences.js, socket.js). Teachers and admins
// create them for an audience; anyone given the join code may also join.
const conferenceSchema = new mongoose.Schema({
  title:    { type: String, required: true },
  description: { type: String },
  hostId:   { type: mongoose.Schema.Types.ObjectId },
  hostName: { type: String },
  hostKind: { type: String, enum: ['teacher','admin'] },
  type:     { type: String, enum: ['class','staff','parents','general'], default: 'class' },
  // Group voice call or video call
  mode:     { type: String, enum: ['audio','video'], default: 'video' },
  // Who it is for. 'invite' = only people with the join code.
  audience: {
    type:       { type: String, enum: ['everyone','students','classes','teachers','admins','invite'], default: 'invite' },
    classIds:   [{ type: mongoose.Schema.Types.ObjectId, ref: 'AchiClass' }],
    classNames: [{ type: String }],
  },
  // Join code for anyone invited (unset once it ends)
  joinCode: { type: String },
  // People who joined with the code, so it stays in their list
  invited:  [{ type: mongoose.Schema.Types.ObjectId }],
  startsAt: { type: Date },      // when it is planned to start (scheduled ones)
  endedBy:  { type: String },

  participants: [{
    userId:   { type: mongoose.Schema.Types.ObjectId },
    name:     { type: String },
    role:     { type: String, enum: ['student','teacher','admin'] },
    joinedAt: { type: Date },
    leftAt:   { type: Date },
    duration: { type: Number },
  }],

  startedAt:    { type: Date, default: Date.now },
  endedAt:      { type: Date },
  duration:     { type: Number },
  status:       { type: String, enum: ['scheduled','live','ended','cancelled'], default: 'scheduled' },
  recordingUrl: { type: String },
  screenshots:  [{ type: String }],
  sharedDocs:   [attachmentSchema],
}, { timestamps: true })

conferenceSchema.index({ status: 1, startedAt: -1 })
conferenceSchema.index({ joinCode: 1 }, { unique: true, sparse: true })

const Conference = mongoose.models.Conference || mongoose.model('Conference', conferenceSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 23. SUBJECTS  (Teacher Portal)
// ─────────────────────────────────────────────────────────────────────────────

const subjectSchema = new mongoose.Schema({
  name:        { type: String, required: true, trim: true },
  code:        { type: String, trim: true },
  departments: [{ type: String, enum: ['General Science','General Arts','Visual Arts','Home Economics','Agriculture'] }],
}, { timestamps: true })

subjectSchema.index({ code: 1 }, { unique: true, sparse: true })

const Subject = mongoose.models.Subject || mongoose.model('Subject', subjectSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 24. ACHIMOTA CLASSES  (Teacher Portal — 105 classes)
// Named AchiClass to avoid collision with JS reserved word
// ─────────────────────────────────────────────────────────────────────────────

const prefectSlotSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student' },
  role:    { type: String },
}, { _id: false })

const achiClassSchema = new mongoose.Schema({
  name:         { type: String, required: true, unique: true, trim: true },
  department:   { type: String, required: true, enum: ['General Science','General Arts','Visual Arts','Home Economics','Agriculture'] },
  yearGroup:    { type: String, required: true, enum: ['SHS 1','SHS 2','SHS 3'] },
  classTeacher: { type: mongoose.Schema.Types.ObjectId, ref: 'Teacher' },
  students:     [{ type: mongoose.Schema.Types.ObjectId, ref: 'Student' }],
  prefects:     [prefectSlotSchema],
}, { timestamps: true })

achiClassSchema.index({ department: 1, yearGroup: 1 })

const AchiClass = mongoose.models.AchiClass || mongoose.model('AchiClass', achiClassSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 25. TIMETABLE  (one per class per term)
// ─────────────────────────────────────────────────────────────────────────────

const periodSchema = new mongoose.Schema({
  day:       { type: String, required: true, enum: ['Mon','Tue','Wed','Thu','Fri'] },
  startTime: { type: String, required: true },  // e.g. "07:30"
  endTime:   { type: String, required: true },  // e.g. "08:10"
  subject:   { type: mongoose.Schema.Types.ObjectId, ref: 'Subject' },
  teacher:   { type: mongoose.Schema.Types.ObjectId, ref: 'Teacher' },
  label:     { type: String, trim: true },        // an activity with no subject ("Assembly", "Games")
}, { _id: false })

// The day's structure: lesson periods and breaks. Older timetables have none
// stored; the builder derives them from their periods (utils/timetable.js).
const timetableSlotSchema = new mongoose.Schema({
  start: { type: String, required: true },
  end:   { type: String, required: true },
  kind:  { type: String, enum: ['lesson', 'break'], default: 'lesson' },
  label: { type: String, trim: true },
}, { _id: false })

const timetableSchema = new mongoose.Schema({
  class:     { type: mongoose.Schema.Types.ObjectId, ref: 'AchiClass', required: true },
  term:      { type: String, required: true, enum: ['Term 1','Term 2','Term 3'] },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Teacher' },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Teacher' },
  slots:     [timetableSlotSchema],
  periods:   [periodSchema],
  // false = a draft only the department sees. Unset (older timetables) counts
  // as published, so teachers' schedules keep showing them.
  published:   { type: Boolean },
  publishedAt: { type: Date },
}, { timestamps: true })

timetableSchema.index({ class: 1, term: 1 }, { unique: true })

const Timetable = mongoose.models.Timetable || mongoose.model('Timetable', timetableSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 26. CLASS ATTENDANCE  (daily register — Teacher Portal)
// Renamed ClassAttendance to avoid collision with existing Attendance model
// ─────────────────────────────────────────────────────────────────────────────

const classAttendanceRecordSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
  status:  { type: String, enum: ['present','absent'], default: 'present' },
}, { _id: false })

const classAttendanceSchema = new mongoose.Schema({
  class:    { type: mongoose.Schema.Types.ObjectId, ref: 'AchiClass', required: true },
  date:     { type: Date, required: true },
  markedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Teacher' },
  records:  [classAttendanceRecordSchema],
}, { timestamps: true })

classAttendanceSchema.index({ class: 1, date: 1 }, { unique: true })

const ClassAttendance = mongoose.models.ClassAttendance || mongoose.model('ClassAttendance', classAttendanceSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 27. CLASS ASSESSMENT  (teacher-created — Teacher Portal)
// Renamed to avoid collision with existing academic Assessment model
// ─────────────────────────────────────────────────────────────────────────────

const classAssessmentScoreSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student' },
  score:   { type: Number },
  absent:  { type: Boolean },   // missed it (counts as no score, shown as "Abs")
}, { _id: false })

const classAssessmentSchema = new mongoose.Schema({
  name:       { type: String, required: true, trim: true },
  type:       { type: String, enum: ['project','exercise','homework','custom'], required: true },
  customType: { type: String },
  maxScore:   { type: Number, required: true },
  subject:    { type: mongoose.Schema.Types.ObjectId, ref: 'Subject' },
  // Curriculum subject name (utils/curriculum.js). Older records only have
  // the Subject ref above.
  subjectName:  { type: String },
  class:      { type: mongoose.Schema.Types.ObjectId, ref: 'AchiClass', required: true },
  date:       { type: Date },
  term:         { type: String, enum: ['Term 1','Term 2','Term 3'] },
  academicYear: { type: String },
  notes:        { type: String },
  createdBy:  { type: mongoose.Schema.Types.ObjectId, ref: 'Teacher' },
  scores:     [classAssessmentScoreSchema],
}, { timestamps: true })

classAssessmentSchema.index({ class: 1, createdAt: -1 })
classAssessmentSchema.index({ class: 1, subjectName: 1, academicYear: 1 })

const ClassAssessment = mongoose.models.ClassAssessment || mongoose.model('ClassAssessment', classAssessmentSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 28. ROSTER DOC  (rich-text duty roster + prefect list — Teacher Portal)
// ─────────────────────────────────────────────────────────────────────────────

const rosterDocSchema = new mongoose.Schema({
  class:     { type: mongoose.Schema.Types.ObjectId, ref: 'AchiClass', required: true, unique: true },
  title:     { type: String, default: 'Class Roster' },
  content:   { type: String, default: '' },  // TipTap JSON string
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Teacher' },
}, { timestamps: true })

const RosterDoc = mongoose.models.RosterDoc || mongoose.model('RosterDoc', rosterDocSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 29. LESSON NOTES  (Teacher Portal → surfaces on Syllabus + Library)
// ─────────────────────────────────────────────────────────────────────────────

const lessonNoteSchema = new mongoose.Schema({
  teacher:   { type: mongoose.Schema.Types.ObjectId, ref: 'Teacher', required: true },
  subject:   { type: mongoose.Schema.Types.ObjectId, ref: 'Subject' },
  class:     { type: mongoose.Schema.Types.ObjectId, ref: 'AchiClass' },
  term:      { type: String, enum: ['Term 1','Term 2','Term 3'] },
  title:     { type: String, required: true, trim: true },
  content:   { type: String, default: '' },  // TipTap JSON string
  visibleOn: [{ type: String, enum: ['syllabus','library'] }],
  // Academics can take a note off the public Syllabus page. Teachers editing
  // the note don't clear this.
  syllabusHidden: {
    type: new mongoose.Schema({
      by:   { type: String },
      note: { type: String },
      at:   { type: Date },
    }, { _id: false }),
    default: undefined,
  },
}, { timestamps: true })

lessonNoteSchema.index({ teacher: 1, term: 1, createdAt: -1 })
lessonNoteSchema.index({ visibleOn: 1 })

const LessonNote = mongoose.models.LessonNote || mongoose.model('LessonNote', lessonNoteSchema)

// ─────────────────────────────────────────────────────────────────────────────
// SYLLABUS BY PROGRAMME  (utils/curriculum.js holds the programmes/subjects)
// ─────────────────────────────────────────────────────────────────────────────

// The topics a subject covers in one form. Academics maintains these;
// teachers tick them off per class in Track Completion.
const subjectTopicsSchema = new mongoose.Schema({
  subject:   { type: String, required: true },
  form:      { type: String, required: true, enum: ['SHS 1','SHS 2','SHS 3'] },
  topics:    [new mongoose.Schema({ title: { type: String, required: true, trim: true } })],
  isDemo:    { type: Boolean, default: false },   // seeded placeholder list
  updatedBy: { type: String },
}, { timestamps: true })
subjectTopicsSchema.index({ subject: 1, form: 1 }, { unique: true })
const SubjectTopics = mongoose.models.SubjectTopics || mongoose.model('SubjectTopics', subjectTopicsSchema)

// Files and notices Academics publishes for a subject:
// material = subject materials, outline = draft & outline,
// assignment = general (vacation) assignment for everyone taking the subject.
const subjectResourceSchema = new mongoose.Schema({
  subject:     { type: String, required: true },
  kind:        { type: String, required: true, enum: ['material','outline','assignment'] },
  form:        { type: String, enum: ['SHS 1','SHS 2','SHS 3'] },   // unset = every form
  title:       { type: String, required: true, trim: true },
  description: { type: String },
  url:         { type: String },
  fileName:    { type: String },
  dueDate:     { type: Date },
  createdBy:   { type: String },
}, { timestamps: true })
subjectResourceSchema.index({ subject: 1, kind: 1, createdAt: -1 })
const SubjectResource = mongoose.models.SubjectResource || mongoose.model('SubjectResource', subjectResourceSchema)

// One teacher's progress through a subject's topics with one class, for one
// academic year. A teacher can hold several of these (same subject, different
// classes), each with its own percentage.
const topicCompletionSchema = new mongoose.Schema({
  academicYear: { type: String, required: true },
  class:        { type: mongoose.Schema.Types.ObjectId, ref: 'AchiClass', required: true },
  form:         { type: String, required: true },
  program:      { type: String },
  subject:      { type: String, required: true },
  teacher:      { type: mongoose.Schema.Types.ObjectId, ref: 'Teacher', required: true },
  teacherName:  { type: String },
  completed:    [new mongoose.Schema({ topic: { type: mongoose.Schema.Types.ObjectId, required: true }, at: { type: Date } }, { _id: false })],
  total:        { type: Number, default: 0 },
  percent:      { type: Number, default: 0 },
}, { timestamps: true })
topicCompletionSchema.index({ academicYear: 1, class: 1, subject: 1 }, { unique: true })
topicCompletionSchema.index({ teacher: 1, academicYear: 1 })
const TopicCompletion = mongoose.models.TopicCompletion || mongoose.model('TopicCompletion', topicCompletionSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 30. ADMIN USER  (multi-portal admin family)
// One model covers all ten sub-portals. Each login carries a portal label and
// an optional scope object (house ref, data mode, chapel stream, etc.).
// Management (headmaster) passes every portal guard.
// ─────────────────────────────────────────────────────────────────────────────

const adminUserSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true, trim: true },
  password: { type: String, required: true },
  tokenVersion: { type: Number, default: 0 },  // see teacherSchema
  mustChangePassword: { type: Boolean, default: false },  // see teacherSchema

  portal: {
    type: String,
    required: true,
    enum: ['house','academics','data','domestic','chapel','library','club','media','management','accounts','pta'],
  },

  // Friendly display name (person or role title)
  displayName: { type: String },

  // Scope — meaning varies by portal:
  //   house      → { house: ObjectId ref AchiHouse, level: 'house'|'senior' }
  //   data       → { mode: 'student'|'teacher'|'infrastructure'|'record' }
  //   chapel     → { stream: 'Aggrey'|'Catholic' }
  //   club       → { club: ObjectId ref Club }
  //   others     → {}
  scope: { type: mongoose.Schema.Types.Mixed, default: {} },

  status: { type: String, enum: ['active','suspended'], default: 'active' },
}, { timestamps: true })

const AdminUser = mongoose.models.AdminUser || mongoose.model('AdminUser', adminUserSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 31. ACHI HOUSE  (Achimota's 19 boarding + day houses)
// Separate from the legacy House model to avoid breaking existing refs.
// Students are linked bidirectionally: Student.house → AchiHouse._id
// ─────────────────────────────────────────────────────────────────────────────

const achiHouseSchema = new mongoose.Schema({
  name:       { type: String, required: true, unique: true, trim: true },
  type:       { type: String, enum: ['boarding','day'], default: 'boarding' },
  gender:     { type: String, enum: ['boys','girls','mixed'], required: true },
  compound:   { type: String, enum: ['Eastern','Western'], default: null },

  housemaster: { type: String },   // staff name stub — full ref comes later

  // Students assigned to this house (ObjectId refs into Student collection)
  students: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Student' }],

  // House events / competition points (carried over from legacy model concept)
  points: { type: Number, default: 0 },
  events: [{
    eventName:    { type: String },
    date:         { type: Date },
    result:       { type: String },
    pointsEarned: { type: Number },
    loggedBy:     { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser' },
    loggedByName: { type: String },
  }],

  // Dormitories, who sleeps where, and house prefects (set by house staff)
  dorms: [{
    name:     { type: String, required: true, trim: true },
    capacity: { type: Number, default: 0, min: 0 },
  }],
  allocations: [{
    _id:     false,
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
    dorm:    { type: mongoose.Schema.Types.ObjectId },   // dorms[]._id
    bed:     { type: String, trim: true },
  }],
  prefects: [{
    _id:     false,
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
    role:    { type: String, required: true, trim: true },
  }],
}, { timestamps: true })

const AchiHouse = mongoose.models.AchiHouse || mongoose.model('AchiHouse', achiHouseSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 31b. HOUSE OPERATIONS  (routes/houseOps.js, routes/houseStudent.js)
// Exeats, roll calls, pastoral notes, merits, notices and the house logbook.
// Every record carries its house so housemasters only see their own.
// ─────────────────────────────────────────────────────────────────────────────

const OID = mongoose.Schema.Types.ObjectId

const exeatSchema = new mongoose.Schema({
  student:       { type: OID, ref: 'Student', required: true },
  house:         { type: OID, ref: 'AchiHouse', required: true },
  from:          { type: Date, required: true },
  to:            { type: Date, required: true },
  reason:        { type: String, required: true, trim: true },
  destination:   { type: String, trim: true },
  guardianName:  { type: String, trim: true },
  guardianPhone: { type: String, trim: true },
  status:        { type: String, enum: ['pending', 'approved', 'declined', 'cancelled', 'out', 'returned'], default: 'pending' },
  decidedBy:     { type: OID, ref: 'AdminUser' },
  decidedByName: { type: String },
  decidedAt:     { type: Date },
  decisionNote:  { type: String },
  leftAt:        { type: Date },
  returnedAt:    { type: Date },
}, { timestamps: true })
exeatSchema.index({ house: 1, status: 1, from: -1 })
exeatSchema.index({ student: 1, createdAt: -1 })
const Exeat = mongoose.models.Exeat || mongoose.model('Exeat', exeatSchema)

const rollCallSchema = new mongoose.Schema({
  house:   { type: OID, ref: 'AchiHouse', required: true },
  date:    { type: String, required: true },          // YYYY-MM-DD (school day)
  session: { type: String, enum: ['morning', 'evening'], required: true },
  entries: [{
    _id:     false,
    student: { type: OID, ref: 'Student', required: true },
    status:  { type: String, enum: ['present', 'absent', 'exeat', 'sick', 'excused'], required: true },
    note:    { type: String, trim: true },
  }],
  takenBy:     { type: OID, ref: 'AdminUser' },
  takenByName: { type: String },
}, { timestamps: true })
rollCallSchema.index({ house: 1, date: 1, session: 1 }, { unique: true })
rollCallSchema.index({ 'entries.student': 1, date: -1 })
const RollCall = mongoose.models.RollCall || mongoose.model('RollCall', rollCallSchema)

const pastoralNoteSchema = new mongoose.Schema({
  student:       { type: OID, ref: 'Student', required: true },
  house:         { type: OID, ref: 'AchiHouse', required: true },
  category:      { type: String, enum: ['welfare', 'health', 'family', 'behaviour', 'academic', 'other'], default: 'welfare' },
  text:          { type: String, required: true, trim: true },
  createdBy:     { type: OID, ref: 'AdminUser' },
  createdByName: { type: String },
}, { timestamps: true })
pastoralNoteSchema.index({ student: 1, createdAt: -1 })
const PastoralNote = mongoose.models.PastoralNote || mongoose.model('PastoralNote', pastoralNoteSchema)

const meritEntrySchema = new mongoose.Schema({
  student:        { type: OID, ref: 'Student', required: true },
  house:          { type: OID, ref: 'AchiHouse', required: true },
  points:         { type: Number, required: true },  // negative = demerit
  reason:         { type: String, required: true, trim: true },
  countsForHouse: { type: Boolean, default: false }, // also added to AchiHouse.points
  awardedBy:      { type: OID, ref: 'AdminUser' },
  awardedByName:  { type: String },
  date:           { type: Date, default: Date.now },
}, { timestamps: true })
meritEntrySchema.index({ house: 1, date: -1 })
meritEntrySchema.index({ student: 1, date: -1 })
const MeritEntry = mongoose.models.MeritEntry || mongoose.model('MeritEntry', meritEntrySchema)

const houseNoticeSchema = new mongoose.Schema({
  house:         { type: OID, ref: 'AchiHouse', required: true },
  title:         { type: String, required: true, trim: true },
  body:          { type: String, required: true, trim: true },
  priority:      { type: String, enum: ['normal', 'urgent'], default: 'normal' },
  createdBy:     { type: OID, ref: 'AdminUser' },
  createdByName: { type: String },
}, { timestamps: true })
houseNoticeSchema.index({ house: 1, createdAt: -1 })
const HouseNotice = mongoose.models.HouseNotice || mongoose.model('HouseNotice', houseNoticeSchema)

// Records a house files for the senior housemaster and Domestic office.
// kind 'discipline' names a student and is offered to Domestic as a DC case.
const houseLogSchema = new mongoose.Schema({
  house:         { type: OID, ref: 'AchiHouse', required: true },
  kind:          { type: String, enum: ['report', 'inspection', 'incident', 'maintenance', 'discipline', 'other'], required: true },
  title:         { type: String, required: true, trim: true },
  body:          { type: String, trim: true },
  date:          { type: Date, default: Date.now },
  photos:        [{ type: String }],
  student:       { type: OID, ref: 'Student' },
  severity:      { type: String, enum: ['Minor', 'Major', 'Expulsion'] },
  referral: {
    status:        { type: String, enum: ['proposed', 'accepted', 'declined'] },
    decidedBy:     { type: OID, ref: 'AdminUser' },
    decidedByName: { type: String },
    decidedAt:     { type: Date },
    note:          { type: String },
  },
  acks: [{
    _id:    false,
    by:     { type: OID, ref: 'AdminUser' },
    byName: { type: String },
    portal: { type: String },
    at:     { type: Date, default: Date.now },
  }],
  comments: [{
    by:     { type: OID, ref: 'AdminUser' },
    byName: { type: String },
    portal: { type: String },
    text:   { type: String, required: true, trim: true },
    at:     { type: Date, default: Date.now },
  }],
  createdBy:     { type: OID, ref: 'AdminUser' },
  createdByName: { type: String },
}, { timestamps: true })
houseLogSchema.index({ house: 1, date: -1 })
houseLogSchema.index({ 'referral.status': 1, date: -1 })
const HouseLog = mongoose.models.HouseLog || mongoose.model('HouseLog', houseLogSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 32. APPROVAL  (shared approval engine used by all portals)
//
// kind            → what is being approved
// payload         → the data attached (syllabus doc id, diff object, etc.)
// requestedBy     → who submitted it (any user type)
// approverPortal  → which portal this is routed to for first decision
// status          → overall status (pending/approved/rejected)
// chain           → multi-step: each step records portal, status, who decided
// ─────────────────────────────────────────────────────────────────────────────

const approvalChainStepSchema = new mongoose.Schema({
  portal:     { type: String },
  status:     { type: String, enum: ['pending','approved','rejected'], default: 'pending' },
  decidedBy:  { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser' },
  decidedAt:  { type: Date },
  note:       { type: String },
}, { _id: false })

const approvalSchema = new mongoose.Schema({
  kind: {
    type: String,
    required: true,
    enum: [
      'syllabus', 'timetable',
      'profile_change_student', 'profile_change_teacher',
      'media_post',
      'club_creation',
      'personnel_add', 'personnel_remove',
      'major_change',
    ],
  },

  payload: { type: mongoose.Schema.Types.Mixed },

  requestedBy: {
    userType: { type: String, enum: ['student','teacher','adminUser','system'] },
    id:       { type: mongoose.Schema.Types.ObjectId },
    name:     { type: String },
  },

  // Portal that owns the first decision seat
  approverPortal: { type: String, required: true },

  status: {
    type: String,
    enum: ['pending','approved','rejected'],
    default: 'pending',
  },

  decidedBy:  { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser' },
  decidedAt:  { type: Date },
  note:       { type: String },

  // Multi-step chain — appended as portals hand off
  chain: [approvalChainStepSchema],
}, { timestamps: true })

approvalSchema.index({ approverPortal: 1, status: 1, createdAt: -1 })
approvalSchema.index({ 'requestedBy.id': 1, createdAt: -1 })

const Approval = mongoose.models.Approval || mongoose.model('Approval', approvalSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 33. CLEARANCE ITEM  (single outstanding obligation blocking a student's exit)
//
// source     → which portal created it
// sourceId   → ref to the originating doc (DCCase, Loan, Payment, etc.)
// status     → outstanding → cleared
// Announcement hook: while outstanding a private daily Announcement is kept
// alive for the student (announcementId stored here for easy lookup/deletion).
// ─────────────────────────────────────────────────────────────────────────────

const clearanceItemSchema = new mongoose.Schema({
  student:     { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
  source:      { type: String, enum: ['dc_case','library_loan','accounts'], required: true },
  sourceId:    { type: mongoose.Schema.Types.ObjectId },
  description: { type: String, required: true },

  status: {
    type: String,
    enum: ['outstanding','cleared'],
    default: 'outstanding',
  },

  clearedAt:      { type: Date },
  clearedBy:      { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser' },

  // Ref to the live private Announcement for this item (null when cleared)
  announcementId: { type: mongoose.Schema.Types.ObjectId, ref: 'Announcement' },
}, { timestamps: true })

clearanceItemSchema.index({ student: 1, status: 1 })
clearanceItemSchema.index({ source: 1, sourceId: 1 })

const ClearanceItem = mongoose.models.ClearanceItem || mongoose.model('ClearanceItem', clearanceItemSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 34. CAMPUS HIGHLIGHTS  (Badge component — 8 fixed shield-key popups)
// ─────────────────────────────────────────────────────────────────────────────

const campusHighlightSchema = new mongoose.Schema({
  order:       { type: Number, required: true, unique: true, min: 0, max: 7 },  // key position 0-7
  title:       { type: String, required: true, trim: true },
  description: { type: String },
  image:       { type: String, required: true },  // /media/badge/<file>
  // Optional sound played when the key is pressed (Cloudinary audio URL).
  // Empty: the homepage plays a built-in piano note for this key instead.
  sound:       { type: String },
}, { timestamps: true })

const CampusHighlight = mongoose.models.CampusHighlight || mongoose.model('CampusHighlight', campusHighlightSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 35. AUDIT LOG  (every write made through the Data → Records editor / file browser)
// ─────────────────────────────────────────────────────────────────────────────

const auditLogSchema = new mongoose.Schema({
  actor:      { id: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser' }, name: String, portal: String },
  action:     { type: String, enum: ['create','update','delete','file_upload','file_delete','token_generate','token_reveal','token_collect','token_send','placement_import','password_reset','account_import'], required: true },
  collection: { type: String },          // records key, or 'files'
  docId:      { type: String },          // record _id or Cloudinary public_id
  label:      { type: String },          // human-readable name of the record
  fields:     [{ type: String }],        // fields touched by an update
  before:     { type: mongoose.Schema.Types.Mixed },  // previous values of those fields
}, { timestamps: { createdAt: true, updatedAt: false }, suppressReservedKeysWarning: true })

auditLogSchema.index({ createdAt: -1 })
auditLogSchema.index({ collection: 1, docId: 1, createdAt: -1 })

const AuditLog = mongoose.models.AuditLog || mongoose.model('AuditLog', auditLogSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 36. REACTIONS  (one like / save per user per Gallery item or Page post)
// The item's likeCount / saveCount are kept in step with these rows.
// ─────────────────────────────────────────────────────────────────────────────

const reactionSchema = new mongoose.Schema({
  targetType: { type: String, enum: ['post', 'gallery'], required: true },
  targetId:   { type: mongoose.Schema.Types.ObjectId, required: true },
  kind:       { type: String, enum: ['like', 'save'], required: true },
  userId:     { type: mongoose.Schema.Types.ObjectId, required: true },
  userKind:   { type: String, enum: ['student', 'teacher', 'admin'] },
}, { timestamps: { createdAt: true, updatedAt: false } })

reactionSchema.index({ targetType: 1, targetId: 1, kind: 1, userId: 1 }, { unique: true })
reactionSchema.index({ userId: 1, kind: 1, targetType: 1, createdAt: -1 })

const Reaction = mongoose.models.Reaction || mongoose.model('Reaction', reactionSchema)

// ─────────────────────────────────────────────────────────────────────────────
// 37. USER SETTINGS  (Settings page preferences, one document per account)
// Keys and allowed values live in utils/settingsSchema.js; routes/settings.js
// validates against it, so `settings` only ever holds known keys.
// ─────────────────────────────────────────────────────────────────────────────

const userSettingsSchema = new mongoose.Schema({
  userKind: { type: String, enum: ['student', 'teacher', 'admin'], required: true },
  userId:   { type: mongoose.Schema.Types.ObjectId, required: true },
  settings: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: true, minimize: false })

userSettingsSchema.index({ userKind: 1, userId: 1 }, { unique: true })
userSettingsSchema.index({ userId: 1 })

const UserSettings = mongoose.models.UserSettings || mongoose.model('UserSettings', userSettingsSchema)

// Named sequences (e.g. 'prospectStudentId'). Incremented atomically so two
// requests at once never get the same number, and numbers never sort as text.
const counterSchema = new mongoose.Schema({
  _id: { type: String },
  seq: { type: Number, default: 0 },
}, { versionKey: false })

const Counter = mongoose.models.Counter || mongoose.model('Counter', counterSchema)

// ─────────────────────────────────────────────────────────────────────────────
// EXPORTS  — import any model in any route/seed file
// ─────────────────────────────────────────────────────────────────────────────

const models = {
  Student, Teacher, Admin,
  GalleryItem, PagePost,
  Product, Order, ShopBanner,
  Assessment, Attendance, Achievement, Clearance,
  House, Club, Announcement, Message, Report,
  LibraryResource, LibraryBorrowRequest, DigitalResource, Syllabus, TermCalendar, Chapel,
  Infrastructure, MapLocation,
  SchoolProfile, Conference,
  // Teacher Portal models
  Subject, AchiClass, Timetable,
  ClassAttendance, ClassAssessment, RosterDoc, LessonNote,
  SubjectTopics, SubjectResource, TopicCompletion,
  // Admin Portal models
  AdminUser, AchiHouse, Approval, ClearanceItem,
  // House operations
  Exeat, RollCall, PastoralNote, MeritEntry, HouseNotice, HouseLog,
  // Public content models
  CampusHighlight,
  AuditLog,
  Reaction,
  UserSettings,
  Counter,
}

module.exports = models

// ─────────────────────────────────────────────────────────────────────────────
// STANDALONE:  node backend/schema.js
// Connects, registers all schemas + indexes, then disconnects.
// Use this to push the structure to MongoDB without seeding any data.
// ─────────────────────────────────────────────────────────────────────────────

if (require.main === module) {
  ;(async () => {
    try {
      await mongoose.connect(process.env.MONGO_URI)
      console.log('Connected to:', mongoose.connection.host)
      console.log('')

      const entries = Object.entries(models)
      for (const [name, Model] of entries) {
        await Model.createIndexes()
        console.log(`  ✓  ${name}`)
      }

      console.log(`\n${entries.length} collections registered. Indexes applied.`)
      await mongoose.disconnect()
      console.log('Done.')
    } catch (err) {
      console.error('Schema push failed:', err.message)
      process.exit(1)
    }
  })()
}
