import React, { useEffect, useState, useRef, useCallback } from 'react'
import { useOutletContext, useNavigate } from 'react-router-dom'
import {
  FiUser, FiUsers, FiBookOpen, FiLayers, FiHome, FiFileText,
  FiEdit3, FiCheckCircle, FiCamera, FiPlus,
  FiTrash2, FiUpload, FiX, FiAlertCircle, FiCheck, FiChevronDown,
  FiFile, FiAward, FiLoader, FiCopy, FiLogIn, FiRotateCcw, FiClock,
} from 'react-icons/fi'
import { MdFingerprint } from 'react-icons/md'
import API from '../../config/api'
import uploadMedia from '../../components/uploadMedia'
import { mediaUrl } from '../../components/admin/adminUtils'
import { passkeySupport, registerApplicantPasskey, passkeyMessage } from '../../components/passkey'
import {
  validateStage, stageOfField, wordCount, dobBounds,
  ESSAY_MIN, ESSAY_MAX, PHOTO_MAX_MB, DOC_MAX_MB, DOC_MAX,
} from './applicationRules'
import { Icons } from '../../assets/icons'
import '../../styles/Student/ProspectStudent.css'
import { storeRenewedToken } from '../../config/session'
import PlacementGate from './PlacementGate'
import { readTicket, saveTicket } from './admissionTicket'

/* ─────────────────────────────────────────────
   STAGE CONFIG — drives the notch nav
───────────────────────────────────────────── */
const STAGES = [
  { value: 'biometric',    label: 'Biometric',    short: '1', icon: <FiCamera /> },
  { value: 'personal',     label: 'Personal Info', short: '2', icon: <FiUser /> },
  { value: 'guardian',     label: 'Guardian',      short: '3', icon: <FiUsers /> },
  { value: 'examination',  label: 'Exam Record',   short: '4', icon: <FiBookOpen /> },
  { value: 'program',      label: 'Programme',     short: '5', icon: <FiLayers /> },
  { value: 'campus',       label: 'Campus',        short: '6', icon: <FiHome /> },
  { value: 'additional',   label: 'Additional',    short: '7', icon: <FiFileText /> },
  { value: 'essay',        label: 'Essay',         short: '8', icon: <FiEdit3 /> },
  { value: 'review',       label: 'Review',        short: '9', icon: <FiCheckCircle /> },
]

const PROGRAMS = [
  'General Science',
  'General Arts',
  'Home Economics',
  'Visual Arts',
  'Agriculture',
]

const GRADES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'A1', 'B2', 'B3', 'C4', 'C5', 'C6', 'D7', 'E8', 'F9']
const DRAFT_KEY = 'applicationDraft:v1'

const GENDERS = ['Male', 'Female', 'Prefer not to say']
const RELATIONS = ['Father', 'Mother', 'Uncle', 'Aunt', 'Sibling', 'Grandparent', 'Guardian', 'Other']

/* ─────────────────────────────────────────────
   INITIAL FORM STATE
───────────────────────────────────────────── */
const INIT = {
  // Biometric
  passportPhoto: null,       // local data-URL preview
  passportPhotoUrl: null,    // Cloudinary URL once uploaded — this is what gets submitted
  passportPhotoStatus: 'idle', // 'idle' | 'uploading' | 'done' | 'error'
  fingerprint: null,          // 'passkey' once this device's fingerprint is registered
  passkey: null,              // sealed, server-verified passkey — redeemed on submit
  // Personal
  firstName: '', lastName: '', middleName: '',
  dob: '', hometown: '', placeOfBirth: '',
  gender: '', nationality: 'Ghanaian', ethnicGroup: '',
  denomination: '', disability: false, disabilityNote: '',
  homeAddress: '', poBox: '',
  // Guardian
  guardians: [{ name: '', relation: '', address: '', occupation: '', phone: '', email: '' }],
  // Examination
  jhsIndex: '', previousSchool: '', previousSchoolLocation: '',
  beceResults: [{ subject: '', grade: '' }],
  // Program
  program: '',
  // Campus
  campus: '',
  housingGenderOverride: '',  // only used when gender === 'Prefer not to say' and campus === 'Boarding'
  // Additional
  records: [],   // [{ title, description, year }]
  files: [],     // [{ name, url, status: 'uploading'|'done'|'error', type }]
  // Essay
  essayWhy: '', essayPersonality: '',
}

/* ─────────────────────────────────────────────
   SMALL REUSABLE COMPONENTS
───────────────────────────────────────────── */
function Field({ label, error, children, hint }) {
  return (
    <div className={`ps-field${error ? ' ps-field--err' : ''}`}>
      <label className="ps-label">{label}</label>
      {children}
      {error && <span className="ps-field-err"><FiAlertCircle size={12} /> {error}</span>}
      {hint && !error && <span className="ps-field-hint">{hint}</span>}
    </div>
  )
}

function Input({ value, onChange, type = 'text', placeholder, disabled, ...rest }) {
  return (
    <input
      className="ps-input"
      type={type}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      disabled={disabled}
      {...rest}
    />
  )
}

function Select({ value, onChange, options, placeholder, disabled }) {
  return (
    <div className="ps-select-wrap">
      <select className="ps-select" value={value} onChange={onChange} disabled={disabled}>
        <option value="">{placeholder || 'Select…'}</option>
        {options.map(o => (
          <option key={o} value={o}>{o}</option>
        ))}
      </select>
      <FiChevronDown className="ps-select-chevron" />
    </div>
  )
}

function Textarea({ value, onChange, placeholder, rows = 4, maxLength }) {
  return (
    <div className="ps-textarea-wrap">
      <textarea
        className="ps-textarea"
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        rows={rows}
        maxLength={maxLength}
      />
      {maxLength && (
        <span className="ps-textarea-count">{value.length}/{maxLength}</span>
      )}
    </div>
  )
}

function ProgressBar({ stages, current }) {
  const idx = stages.findIndex(s => s.value === current)
  const pct = Math.round(((idx + 1) / stages.length) * 100)
  return (
    <div className="ps-progress-bar" title={`${pct}% complete`}>
      <div className="ps-progress-bar__fill" style={{ width: `${pct}%` }} />
    </div>
  )
}

/* ─────────────────────────────────────────────
   STAGE 1 — BIOMETRIC
───────────────────────────────────────────── */
function PasskeyCard({ form, setForm, error }) {
  const [support, setSupport] = useState(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  useEffect(() => { passkeySupport().then(setSupport) }, [])

  const register = async () => {
    setBusy(true); setMsg('')
    try {
      const passkey = await registerApplicantPasskey({ firstName: form.firstName, lastName: form.lastName })
      setForm((p) => ({ ...p, passkey, fingerprint: 'passkey' }))
    } catch (err) {
      setMsg(passkeyMessage(err))
    } finally { setBusy(false) }
  }
  const done = form.fingerprint === 'passkey' && form.passkey
  const unavailable = support && support !== 'ready'

  return (
    <div className="ps-bio-card">
      <button
        type="button"
        className={`ps-fp-zone${done ? ' ps-fp-zone--done' : ''}${unavailable ? ' ps-fp-zone--off' : ''}`}
        onClick={register}
        disabled={busy || unavailable || support === null}
        aria-label={done ? 'Fingerprint registered — register again' : 'Register fingerprint'}
      >
        <MdFingerprint size={56} />
        {busy ? <span className="ps-fp-status"><FiLoader size={13} className="ps-spin" /> Waiting for your device…</span>
          : done ? <span className="ps-fp-status ps-fp-status--ok"><FiCheck size={14} /> Registered</span>
          : unavailable ? <span className="ps-fp-status">Not available here</span>
          : <span className="ps-fp-status">Tap to register</span>}
      </button>
      {done && (
        <button type="button" className="ps-bio-remove" onClick={() => setForm((p) => ({ ...p, passkey: null, fingerprint: null }))}>
          <FiX size={14} /> Remove
        </button>
      )}
      <p className="ps-bio-label">Digital Fingerprint <span className="ps-optional">optional</span></p>
      <p className="ps-bio-hint">
        {unavailable
          ? (support === 'unsupported'
            ? 'This browser cannot use fingerprints. You can add one later from your profile, on a phone or laptop with fingerprint or face unlock.'
            : 'This device has no fingerprint or face unlock. You can add one later from your profile, on a device that does.')
          : 'Uses this phone or laptop’s own fingerprint (or face) unlock, so you can sign in later without your password. Your fingerprint never leaves your device.'}
      </p>
      {(msg || error) && <span className="ps-bio-upload-status ps-bio-upload-status--error"><FiAlertCircle size={13} /> {msg || error}</span>}
    </div>
  )
}

function StageBiometric({ form, setForm, errors }) {
  const photoRef = useRef(null)
  const [photoMsg, setPhotoMsg] = useState('')

  const handlePhoto = (e) => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    setPhotoMsg('')
    if (!file.type.startsWith('image/')) { setPhotoMsg('Please choose a photo (JPG or PNG)'); return }
    if (file.size > PHOTO_MAX_MB * 1024 * 1024) { setPhotoMsg(`That photo is too large — the limit is ${PHOTO_MAX_MB} MB`); return }

    const reader = new FileReader()
    reader.onload = () => setForm(p => ({ ...p, passportPhoto: reader.result }))
    reader.readAsDataURL(file)

    setForm(p => ({ ...p, passportPhotoStatus: 'uploading', passportPhotoUrl: null }))
    uploadMedia(file, 'avatars')
      .then(({ url }) => setForm(p => ({ ...p, passportPhotoUrl: url, passportPhotoStatus: 'done' })))
      .catch((err) => { setPhotoMsg(err.message); setForm(p => ({ ...p, passportPhotoStatus: 'error' })) })
  }
  const preview = form.passportPhoto || (form.passportPhotoUrl ? mediaUrl(form.passportPhotoUrl) : null)

  return (
    <div className="ps-stage">
      <h2 className="ps-stage-title">Biometric Data</h2>
      <p className="ps-stage-sub">Upload your passport photo and, if your device can, register your fingerprint.</p>

      <div className="ps-bio-grid">
        {/* Passport photo */}
        <div className="ps-bio-card">
          <div
            className={`ps-photo-drop${preview ? ' ps-photo-drop--filled' : ''}${errors.passportPhoto ? ' ps-photo-drop--err' : ''}`}
            onClick={() => photoRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={e => e.key === 'Enter' && photoRef.current?.click()}
            aria-label="Upload passport photo"
          >
            {preview ? (
              <img src={preview} alt="Passport" className="ps-photo-preview" />
            ) : (
              <div className="ps-photo-placeholder">
                <FiCamera size={36} />
                <span>Upload Passport Photo</span>
                <small>JPG, PNG · max 5 MB</small>
              </div>
            )}
            <div className="ps-photo-overlay">
              <FiUpload size={20} />
              <span>{preview ? 'Change photo' : 'Browse'}</span>
            </div>
          </div>
          <input
            ref={photoRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={handlePhoto}
          />
          {form.passportPhotoStatus === 'uploading' && (
            <span className="ps-bio-upload-status">
              <FiLoader size={13} className="ps-spin" /> Uploading…
            </span>
          )}
          {(form.passportPhotoStatus === 'error' || photoMsg || errors.passportPhoto) && form.passportPhotoStatus !== 'uploading' && (
            <span className="ps-bio-upload-status ps-bio-upload-status--error">
              <FiAlertCircle size={13} /> {photoMsg || errors.passportPhoto || 'Upload failed — try again'}
            </span>
          )}
          {preview && (
            <button
              className="ps-bio-remove"
              onClick={() => setForm(p => ({ ...p, passportPhoto: null, passportPhotoUrl: null, passportPhotoStatus: 'idle' }))}
            >
              <FiX size={14} /> Remove
            </button>
          )}
          <p className="ps-bio-label">Passport Photo</p>
          <p className="ps-bio-hint">White/light background, face clearly visible, taken within 6 months.</p>
        </div>

        <PasskeyCard form={form} setForm={setForm} error={errors.passkey} />
      </div>
    </div>
  )
}

/* ─────────────────────────────────────────────
   STAGE 2 — PERSONAL INFO
───────────────────────────────────────────── */
function StagePersonal({ form, setForm, errors, locked = {} }) {
  const set = (key) => (e) => setForm(p => ({ ...p, [key]: e.target.value }))
  const setBool = (key) => (v) => setForm(p => ({ ...p, [key]: v }))

  return (
    <div className="ps-stage">
      <h2 className="ps-stage-title">Personal Information</h2>
      <p className="ps-stage-sub">Enter your personal details exactly as they appear on your official documents.</p>

      <div className="ps-grid ps-grid--3">
        <Field label="First Name *" error={errors.firstName}>
          <Input value={form.firstName} onChange={set('firstName')} placeholder="e.g. Kwame" />
        </Field>
        <Field label="Middle Name" error={errors.middleName}>
          <Input value={form.middleName} onChange={set('middleName')} placeholder="Optional" />
        </Field>
        <Field label="Last Name *" error={errors.lastName}>
          <Input value={form.lastName} onChange={set('lastName')} placeholder="e.g. Mensah" />
        </Field>
      </div>

      <div className="ps-grid ps-grid--2">
        <Field label="Date of Birth *" error={errors.dob}>
          <Input type="date" value={form.dob} onChange={set('dob')} min={dobBounds().min} max={dobBounds().max} />
        </Field>
        <Field label="Gender *" error={errors.gender} hint={locked.gender ? 'From your school placement' : undefined}>
          <Select value={form.gender} onChange={set('gender')} options={GENDERS} placeholder="Select gender" disabled={locked.gender} />
        </Field>
      </div>

      <div className="ps-grid ps-grid--2">
        <Field label="Hometown *" error={errors.hometown}>
          <Input value={form.hometown} onChange={set('hometown')} placeholder="e.g. Kumasi" />
        </Field>
        <Field label="Place of Birth *" error={errors.placeOfBirth}>
          <Input value={form.placeOfBirth} onChange={set('placeOfBirth')} placeholder="e.g. Accra" />
        </Field>
      </div>

      <div className="ps-grid ps-grid--3">
        <Field label="Nationality *" error={errors.nationality}>
          <Input value={form.nationality} onChange={set('nationality')} placeholder="e.g. Ghanaian" />
        </Field>
        <Field label="Ethnic Group" error={errors.ethnicGroup}>
          <Input value={form.ethnicGroup} onChange={set('ethnicGroup')} placeholder="e.g. Akan" />
        </Field>
        <Field label="Denomination" error={errors.denomination}>
          <Input value={form.denomination} onChange={set('denomination')} placeholder="e.g. Christian" />
        </Field>
      </div>

      <div className="ps-grid ps-grid--2">
        <Field label="Home Address *" error={errors.homeAddress}>
          <Input value={form.homeAddress} onChange={set('homeAddress')} placeholder="Street / Area / Town" />
        </Field>
        <Field label="P.O. Box" error={errors.poBox}>
          <Input value={form.poBox} onChange={set('poBox')} placeholder="Optional" />
        </Field>
      </div>

      {/* Disability toggle */}
      <div className="ps-disability-block">
        <div className="ps-toggle-row">
          <span className="ps-toggle-label">Do you have a disability or special need?</span>
          <button
            type="button"
            className={`ps-toggle${form.disability ? ' ps-toggle--on' : ''}`}
            onClick={() => setBool('disability')(!form.disability)}
            aria-pressed={form.disability}
          >
            <span className="ps-toggle-knob" />
          </button>
        </div>
        {form.disability && (
          <Field label="Please describe your condition" hint="Attach medical reports in the Additional Info stage.">
            <Textarea
              value={form.disabilityNote}
              onChange={e => setForm(p => ({ ...p, disabilityNote: e.target.value }))}
              placeholder="Briefly describe your disability or special need…"
              rows={3}
              maxLength={500}
            />
          </Field>
        )}
      </div>
    </div>
  )
}

/* ─────────────────────────────────────────────
   STAGE 3 — GUARDIAN
───────────────────────────────────────────── */
function StageGuardian({ form, setForm, errors }) {
  const setGuardianField = (idx, key) => (e) => {
    setForm(p => {
      const g = [...p.guardians]
      g[idx] = { ...g[idx], [key]: e.target.value }
      return { ...p, guardians: g }
    })
  }

  const addGuardian = () => {
    setForm(p => ({
      ...p,
      guardians: [...p.guardians, { name: '', relation: '', address: '', occupation: '', phone: '', email: '' }]
    }))
  }

  const removeGuardian = (idx) => {
    setForm(p => ({ ...p, guardians: p.guardians.filter((_, i) => i !== idx) }))
  }

  return (
    <div className="ps-stage">
      <h2 className="ps-stage-title">Guardian / Parent Information</h2>
      <p className="ps-stage-sub">Provide details for at least one parent or legal guardian.</p>
      {errors.guardians && <div className="ps-stage-err"><FiAlertCircle size={14} /> {errors.guardians}</div>}

      {form.guardians.map((g, idx) => (
        <div key={idx} className="ps-guardian-block">
          <div className="ps-guardian-header">
            <span className="ps-guardian-num">Guardian {idx + 1}</span>
            {idx > 0 && (
              <button className="ps-remove-btn" onClick={() => removeGuardian(idx)}>
                <FiTrash2 size={14} /> Remove
              </button>
            )}
          </div>

          <div className="ps-grid ps-grid--2">
            <Field label="Full Name *" error={errors[`guardian_${idx}_name`]}>
              <Input value={g.name} onChange={setGuardianField(idx, 'name')} placeholder="Guardian's full name" />
            </Field>
            <Field label="Relation *" error={errors[`guardian_${idx}_relation`]}>
              <Select value={g.relation} onChange={setGuardianField(idx, 'relation')} options={RELATIONS} placeholder="Select relation" />
            </Field>
          </div>

          <div className="ps-grid ps-grid--2">
            <Field label="Occupation" error={errors[`guardian_${idx}_occupation`]}>
              <Input value={g.occupation} onChange={setGuardianField(idx, 'occupation')} placeholder="e.g. Teacher" />
            </Field>
            <Field label="Home Address *" error={errors[`guardian_${idx}_address`]}>
              <Input value={g.address} onChange={setGuardianField(idx, 'address')} placeholder="Street / Area / Town" />
            </Field>
          </div>

          <div className="ps-grid ps-grid--2">
            <Field label="Phone Number *" error={errors[`guardian_${idx}_phone`]}>
              <Input type="tel" value={g.phone} onChange={setGuardianField(idx, 'phone')} placeholder="+233 XX XXX XXXX" />
            </Field>
            <Field label="Email Address" error={errors[`guardian_${idx}_email`]}>
              <Input type="email" value={g.email} onChange={setGuardianField(idx, 'email')} placeholder="guardian@email.com" />
            </Field>
          </div>
        </div>
      ))}

      {form.guardians.length < 4 && (
        <button className="ps-add-btn" onClick={addGuardian}>
          <FiPlus size={15} /> Add Another Guardian
        </button>
      )}
    </div>
  )
}

/* ─────────────────────────────────────────────
   STAGE 4 — EXAMINATION RECORD
───────────────────────────────────────────── */
function StageExamination({ form, setForm, errors, locked = {} }) {
  const set = (key) => (e) => setForm(p => ({ ...p, [key]: e.target.value }))

  const setResult = (idx, key) => (e) => {
    setForm(p => {
      const r = [...p.beceResults]
      r[idx] = { ...r[idx], [key]: e.target.value }
      return { ...p, beceResults: r }
    })
  }

  const addSubject = () =>
    setForm(p => ({ ...p, beceResults: [...p.beceResults, { subject: '', grade: '' }] }))

  const removeSubject = (idx) =>
    setForm(p => ({ ...p, beceResults: p.beceResults.filter((_, i) => i !== idx) }))

  return (
    <div className="ps-stage">
      <h2 className="ps-stage-title">Examination Record</h2>
      <p className="ps-stage-sub">Provide your BECE details and results from your Junior High School.</p>

      <div className="ps-grid ps-grid--2">
        <Field label="BECE Index Number *" error={errors.jhsIndex} hint={locked.jhsIndex ? 'Verified with your admission token' : 'As printed on your BECE results slip'}>
          <Input value={form.jhsIndex} onChange={set('jhsIndex')} placeholder="e.g. 0123456789" inputMode="numeric" disabled={locked.jhsIndex} />
        </Field>
        <Field label="Previous School *" error={errors.previousSchool}>
          <Input value={form.previousSchool} onChange={set('previousSchool')} placeholder="School name" />
        </Field>
      </div>

      <Field label="School Location *" error={errors.previousSchoolLocation}>
        <Input value={form.previousSchoolLocation} onChange={set('previousSchoolLocation')} placeholder="Town / Region / Country" />
      </Field>

      <div className="ps-bece-section">
        {Object.keys(errors).some((k) => k.startsWith('bece_')) && (
          <div className="ps-stage-err"><FiAlertCircle size={14} /> Each result needs a subject and a grade (or leave the row blank).</div>
        )}
        <div className="ps-bece-header">
          <h3 className="ps-bece-title">BECE Results</h3>
          {form.beceResults.length < 12 && (
            <button className="ps-add-btn ps-add-btn--sm" onClick={addSubject}>
              <FiPlus size={13} /> Add Subject
            </button>
          )}
        </div>

        <div className="ps-bece-list">
          {form.beceResults.map((r, idx) => (
            <div key={idx} className={`ps-bece-row${errors[`bece_${idx}_subject`] || errors[`bece_${idx}_grade`] ? ' ps-bece-row--err' : ''}`} title={errors[`bece_${idx}_subject`] || errors[`bece_${idx}_grade`] || undefined}>
              <span className="ps-bece-num">{idx + 1}</span>
              <Input
                value={r.subject}
                onChange={setResult(idx, 'subject')}
                placeholder="Subject name"
              />
              <Select
                value={r.grade}
                onChange={setResult(idx, 'grade')}
                options={GRADES}
                placeholder="Grade"
              />
              {form.beceResults.length > 1 && (
                <button className="ps-bece-del" onClick={() => removeSubject(idx)} aria-label="Remove">
                  <FiX size={14} />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

/* ─────────────────────────────────────────────
   STAGE 5 — PROGRAMME
───────────────────────────────────────────── */
function StageProgram({ form, setForm, errors, locked = {} }) {
  const PROG_DETAILS = {
    'General Science':  { icon: '🔬', desc: 'Core Sciences · Elective Maths · Physics · Chemistry · Biology' },
    'General Arts':     { icon: '📜', desc: 'Literature · History · Government · Economics · Social Studies' },
    'Home Economics':   { icon: '🍳', desc: 'Food & Nutrition · Clothing & Textiles · Management in Living' },
    'Visual Arts':      { icon: '🎨', desc: 'Graphic Design · Painting · Sculpture · Ceramics · Textiles' },
    'Agriculture':      { icon: '🌱', desc: 'Crop Science · Animal Husbandry · Agribusiness · Soil Science' },
  }

  return (
    <div className="ps-stage">
      <h2 className="ps-stage-title">Programme of Choice</h2>
      <p className="ps-stage-sub">{locked.program
        ? 'You were placed in this programme by the school placement system. To change it, contact the admissions office.'
        : 'Select the department of study you wish to pursue at Achimota School.'}</p>
      {errors.program && <div className="ps-stage-err"><FiAlertCircle size={14} /> {errors.program}</div>}

      <div className="ps-prog-grid">
        {PROGRAMS.map(prog => {
          const det = PROG_DETAILS[prog]
          const active = form.program === prog
          return (
            <button
              key={prog}
              className={`ps-prog-card${active ? ' ps-prog-card--active' : ''}`}
              onClick={() => setForm(p => ({ ...p, program: prog }))}
              disabled={locked.program && !active}
              aria-pressed={active}
            >
              <span className="ps-prog-icon">{det.icon}</span>
              <span className="ps-prog-name">{prog}</span>
              <span className="ps-prog-desc">{det.desc}</span>
              {active && <span className="ps-prog-check"><FiCheck size={14} /></span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/* ─────────────────────────────────────────────
   STAGE 6 — CAMPUS
───────────────────────────────────────────── */
function StageCampus({ form, setForm, errors, locked = {} }) {
  const OPTIONS = [
    { value: 'Day',      icon: '☀️', title: 'Day Student', desc: 'Commute from home daily. You are responsible for your own meals and accommodation outside school.' },
    { value: 'Boarding', icon: '🏠', title: 'Boarding Student', desc: 'Live on campus in school dormitories. Meals and supervised study are provided.' },
  ]

  return (
    <div className="ps-stage">
      <h2 className="ps-stage-title">Campus Type</h2>
      <p className="ps-stage-sub">{locked.campus
        ? 'Your residential status was set by the school placement system. To change it, contact the admissions office.'
        : 'Choose whether you will be a day student or a boarding student.'}</p>
      {errors.campus && <div className="ps-stage-err"><FiAlertCircle size={14} /> {errors.campus}</div>}

      <div className="ps-campus-grid">
        {OPTIONS.map(o => {
          const active = form.campus === o.value
          return (
            <button
              key={o.value}
              className={`ps-campus-card${active ? ' ps-campus-card--active' : ''}`}
              onClick={() => setForm(p => ({ ...p, campus: o.value }))}
              disabled={locked.campus && !active}
              aria-pressed={active}
            >
              <span className="ps-campus-icon">{o.icon}</span>
              <span className="ps-campus-title">{o.title}</span>
              <span className="ps-campus-desc">{o.desc}</span>
              {active && <span className="ps-campus-check"><FiCheck size={16} /></span>}
            </button>
          )
        })}
      </div>

      {form.campus === 'Boarding' && form.gender === 'Prefer not to say' && (
        <Field
          label="Housing Pool *"
          error={errors.housingGenderOverride}
          hint="Boarding houses are currently organised into male and female pools only. Choose which pool should be used for your room assignment."
        >
          <Select
            value={form.housingGenderOverride}
            onChange={e => setForm(p => ({ ...p, housingGenderOverride: e.target.value }))}
            options={['Male', 'Female']}
            placeholder="Select housing pool"
          />
        </Field>
      )}
    </div>
  )
}

/* ─────────────────────────────────────────────
   STAGE 7 — ADDITIONAL INFO
───────────────────────────────────────────── */
function RecordModal({ onSave, onClose }) {
  const [title, setTitle]   = useState('')
  const [desc,  setDesc]    = useState('')
  const [year,  setYear]    = useState('')

  return (
    <div className="ps-modal-backdrop" onClick={onClose}>
      <div className="ps-modal" onClick={e => e.stopPropagation()}>
        <div className="ps-modal-header">
          <h3>Add Record</h3>
          <button className="ps-modal-close" onClick={onClose}><FiX size={18} /></button>
        </div>
        <div className="ps-modal-body">
          <Field label="Title / Award">
            <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Best Student, Head Prefect…" />
          </Field>
          <Field label="Year">
            <Input type="number" value={year} onChange={e => setYear(e.target.value)} placeholder="e.g. 2023" min="2000" max="2030" />
          </Field>
          <Field label="Description">
            <Textarea value={desc} onChange={e => setDesc(e.target.value)} placeholder="Briefly describe your achievement…" rows={3} maxLength={300} />
          </Field>
        </div>
        <div className="ps-modal-footer">
          <button className="ps-btn ps-btn--ghost" onClick={onClose}>Cancel</button>
          <button
            className="ps-btn ps-btn--primary"
            disabled={!title.trim()}
            onClick={() => { onSave({ title, description: desc, year }); onClose() }}
          >
            Save Record
          </button>
        </div>
      </div>
    </div>
  )
}

function StageAdditional({ form, setForm, errors }) {
  const [showRecordModal, setShowRecordModal] = useState(false)
  const fileRef = useRef(null)

  const addRecord = (rec) => setForm(p => ({ ...p, records: [...p.records, rec] }))
  const removeRecord = (idx) => setForm(p => ({ ...p, records: p.records.filter((_, i) => i !== idx) }))

  const [fileMsg, setFileMsg] = useState('')
  const handleFiles = (e) => {
    const picked = Array.from(e.target.files)
    e.target.value = ''
    setFileMsg('')
    const room = DOC_MAX - form.files.length
    const ok = picked.filter((f) => /\.(pdf|jpe?g|png)$/i.test(f.name) && f.size <= DOC_MAX_MB * 1024 * 1024)
    if (ok.length < picked.length) setFileMsg(`Only PDF, JPG or PNG files up to ${DOC_MAX_MB} MB can be attached.`)
    if (ok.length > room) setFileMsg(`You can attach up to ${DOC_MAX} documents.`)
    ok.slice(0, Math.max(room, 0)).forEach(file => {
      const localIdx = Date.now() + Math.random()
      setForm(p => ({
        ...p,
        files: [...p.files, { localIdx, name: file.name, url: null, status: 'uploading', type: file.type }]
      }))
      uploadMedia(file, 'applications')
        .then(({ url }) => setForm(p => ({
          ...p,
          files: p.files.map(f => f.localIdx === localIdx ? { ...f, url, status: 'done' } : f)
        })))
        .catch(() => setForm(p => ({
          ...p,
          files: p.files.map(f => f.localIdx === localIdx ? { ...f, status: 'error' } : f)
        })))
    })
  }

  const removeFile = (idx) => setForm(p => ({ ...p, files: p.files.filter((_, i) => i !== idx) }))

  return (
    <div className="ps-stage">
      <h2 className="ps-stage-title">Additional Information</h2>
      <p className="ps-stage-sub">
        Add any prefectship titles, trophies, academic awards, or other achievements from your JHS.
        Attach medical reports (if applicable), certificates, referrals, or recommendation letters.
      </p>

      {/* Records */}
      <div className="ps-additional-section">
        <div className="ps-additional-row">
          <h3 className="ps-additional-heading"><FiAward size={16} /> Records & Achievements</h3>
          <button className="ps-add-btn" onClick={() => setShowRecordModal(true)} disabled={form.records.length >= 10}>
            <FiPlus size={14} /> Add Record
          </button>
        </div>

        {form.records.length === 0 ? (
          <p className="ps-empty-hint">No records added yet. Click "Add Record" to get started.</p>
        ) : (
          <div className="ps-record-list">
            {form.records.map((r, idx) => (
              <div key={idx} className="ps-record-item">
                <FiAward size={16} className="ps-record-icon" />
                <div className="ps-record-text">
                  <span className="ps-record-title">{r.title}{r.year ? ` · ${r.year}` : ''}</span>
                  {r.description && <span className="ps-record-desc">{r.description}</span>}
                </div>
                <button className="ps-record-del" onClick={() => removeRecord(idx)} aria-label="Remove record">
                  <FiX size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Files */}
      <div className="ps-additional-section">
        <div className="ps-additional-row">
          <h3 className="ps-additional-heading"><FiFile size={16} /> Supporting Documents</h3>
          <button className="ps-add-btn" onClick={() => fileRef.current?.click()}>
            <FiUpload size={14} /> Add File
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          multiple
          accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
          style={{ display: 'none' }}
          onChange={handleFiles}
        />
        <p className="ps-file-hint">PDF, JPG or PNG · up to {DOC_MAX_MB} MB each, {DOC_MAX} files · Medical reports, certificates, referrals, recommendations</p>
        {(fileMsg || errors.documents) && <div className="ps-stage-err"><FiAlertCircle size={14} /> {fileMsg || errors.documents}</div>}

        {form.files.length > 0 && (
          <div className="ps-file-list">
            {form.files.map((f, idx) => (
              <div key={idx} className={`ps-file-item${f.status === 'error' ? ' ps-file-item--err' : ''}`}>
                <FiFile size={15} className="ps-file-icon" />
                {f.url ? <a className="ps-file-name" href={mediaUrl(f.url)} target="_blank" rel="noopener noreferrer">{f.name}</a> : <span className="ps-file-name">{f.name}</span>}
                {f.status === 'uploading' && <span className="ps-file-state"><FiLoader size={13} className="ps-spin" /> Uploading…</span>}
                {f.status === 'error' && <span className="ps-file-state ps-file-state--err"><FiAlertCircle size={13} /> Failed</span>}
                <button className="ps-file-del" onClick={() => removeFile(idx)} aria-label="Remove file">
                  <FiX size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {form.records.length >= 10 && <p className="ps-empty-hint">That's the most records you can add (10).</p>}
      {showRecordModal && (
        <RecordModal onSave={addRecord} onClose={() => setShowRecordModal(false)} />
      )}
    </div>
  )
}

/* ─────────────────────────────────────────────
   STAGE 8 — PERSONAL ESSAY
───────────────────────────────────────────── */
function EssayCount({ text }) {
  const n = wordCount(text)
  const state = n < ESSAY_MIN ? 'short' : n > ESSAY_MAX ? 'long' : 'ok'
  return (
    <span className={`ps-essay-wc ps-essay-wc--${state}`}>
      {n} / {ESSAY_MIN}–{ESSAY_MAX} words{state === 'short' ? ` · ${ESSAY_MIN - n} to go` : state === 'long' ? ` · ${n - ESSAY_MAX} too many` : ' ✓'}
    </span>
  )
}

function StageEssay({ form, setForm, errors }) {
  return (
    <div className="ps-stage">
      <h2 className="ps-stage-title">Personal Essay</h2>
      <p className="ps-stage-sub">Write two short essays. Be honest, thoughtful, and specific. Each essay should be between {ESSAY_MIN} and {ESSAY_MAX} words.</p>

      <div className="ps-essay-block">
        <div className="ps-essay-label-row">
          <FiEdit3 size={16} />
          <span>Why did you choose Achimota School?</span>
        </div>
        {errors.essayWhy && <span className="ps-field-err"><FiAlertCircle size={12} /> {errors.essayWhy}</span>}
        <Textarea
          value={form.essayWhy}
          onChange={e => setForm(p => ({ ...p, essayWhy: e.target.value }))}
          placeholder="Describe what drew you to Achimota School, its values, alumni, programmes, or environment…"
          rows={8}
          maxLength={2500}
        />
        <EssayCount text={form.essayWhy} />
      </div>

      <div className="ps-essay-block">
        <div className="ps-essay-label-row">
          <FiUser size={16} />
          <span>Describe your personality</span>
        </div>
        {errors.essayPersonality && <span className="ps-field-err"><FiAlertCircle size={12} /> {errors.essayPersonality}</span>}
        <Textarea
          value={form.essayPersonality}
          onChange={e => setForm(p => ({ ...p, essayPersonality: e.target.value }))}
          placeholder="Tell us about who you are — your values, strengths, interests, and what makes you unique…"
          rows={8}
          maxLength={2500}
        />
        <EssayCount text={form.essayPersonality} />
      </div>
    </div>
  )
}

/* ─────────────────────────────────────────────
   STAGE 9 — REVIEW & SUBMIT
───────────────────────────────────────────── */
function ChangePasswordPanel({ studentId, currentPassword, onChanged }) {
  const [open, setOpen]           = useState(false)
  const [newPassword, setNewPassword] = useState('')
  const [confirm, setConfirm]     = useState('')
  const [saving, setSaving]       = useState(false)
  const [error, setError]         = useState('')
  const [done, setDone]           = useState(false)

  if (done) {
    return (
      <p className="ps-pw-done"><FiCheck size={14} /> Password updated — use your new password next time you sign in.</p>
    )
  }

  if (!open) {
    return (
      <button className="ps-btn ps-btn--ghost ps-btn--sm" onClick={() => setOpen(true)}>
        <FiEdit3 size={13} /> Change Password
      </button>
    )
  }

  const submit = async () => {
    setError('')
    if (newPassword.length < 8) { setError('New password must be at least 8 characters'); return }
    if (newPassword !== confirm) { setError('Passwords do not match'); return }

    setSaving(true)
    try {
      const res = await fetch(`${API}/api/students/${studentId}/password`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data.error || 'Could not update password'); setSaving(false); return }
      storeRenewedToken(data.token)
      setDone(true)
      onChanged?.(newPassword)
    } catch {
      setError('Could not connect to server. Please try again.')
      setSaving(false)
    }
  }

  return (
    <div className="ps-pw-panel">
      <Field label="New Password" error={error && error.toLowerCase().includes('new') ? error : undefined}>
        <Input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="At least 8 characters" />
      </Field>
      <Field label="Confirm New Password">
        <Input type="password" value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="Re-enter new password" />
      </Field>
      {error && !error.toLowerCase().includes('new') && (
        <span className="ps-field-err"><FiAlertCircle size={12} /> {error}</span>
      )}
      <div className="ps-pw-panel-actions">
        <button className="ps-btn ps-btn--ghost ps-btn--sm" onClick={() => setOpen(false)} disabled={saving}>Cancel</button>
        <button className="ps-btn ps-btn--primary ps-btn--sm" onClick={submit} disabled={saving}>
          {saving ? 'Saving…' : 'Save Password'}
        </button>
      </div>
    </div>
  )
}

function Credential({ label, value }) {
  const [copied, setCopied] = useState(false)
  const copy = () => navigator.clipboard?.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }).catch(() => {})
  return (
    <div className="ps-submitted-ref">
      <span>{label}:</span>
      <strong>{value}</strong>
      <button type="button" className="ps-copy" onClick={copy} aria-label={`Copy ${label}`}>{copied ? <FiCheck size={14} /> : <FiCopy size={14} />}</button>
    </div>
  )
}

function Submitted({ result, onRestart }) {
  const navigate = useNavigate()
  const [displayPassword, setDisplayPassword] = useState(null)
  return (
    <div className="ps-stage ps-stage--submitted">
      <div className="ps-submitted-icon"><FiCheckCircle size={56} /></div>
      <h2 className="ps-stage-title">Application Submitted!</h2>
      <p className="ps-stage-sub">
        Your application to Achimota School has been received and is now <strong>waiting for review</strong> by the admissions office.
        Sign in with the details below to follow it — you'll see the decision there.
      </p>
      <div className="ps-status-chip"><FiClock size={14} /> Status: Pending review</div>
      <div className="ps-credentials">
        <Credential label="Applicant ID" value={result.studentId} />
        <Credential label="Password" value={displayPassword || result.password} />
        <p className="ps-credentials-note">
          <FiAlertCircle size={13} /> Write these down or take a screenshot now — the password is only shown once.
          {result.passkey && ' You can also sign in with your fingerprint on this device.'}
        </p>
      </div>
      <ChangePasswordPanel
        studentId={result.studentId}
        currentPassword={displayPassword || result.password}
        onChanged={setDisplayPassword}
      />
      <div className="ps-submitted-actions">
        <button className="ps-btn ps-btn--primary ps-btn--lg" onClick={() => navigate('/login/student')}>
          <FiLogIn size={16} /> Sign in to follow my application
        </button>
        <button className="ps-btn ps-btn--ghost" onClick={onRestart}>Start a new application</button>
      </div>
    </div>
  )
}

function StageReview({ form, goTo, submitting, submitError, onSubmit }) {
  const sections = [
    {
      label: 'Biometric', stage: 'biometric',
      rows: [
        ['Passport Photo', form.passportPhotoUrl ? '✓ Uploaded' : form.passportPhotoStatus === 'uploading' ? '⏳ Uploading…' : '— Missing'],
        ['Fingerprint', form.passkey ? '✓ Registered on this device' : 'Not registered (optional)'],
      ]
    },
    {
      label: 'Personal Info', stage: 'personal',
      rows: [
        ['Full Name', [form.firstName, form.middleName, form.lastName].filter(Boolean).join(' ') || '—'],
        ['Date of Birth', form.dob || '—'],
        ['Gender', form.gender || '—'],
        ['Hometown', form.hometown || '—'],
        ['Nationality', form.nationality || '—'],
        ['Home Address', form.homeAddress || '—'],
        ['Disability', form.disability ? `Yes — ${form.disabilityNote || 'no details'}` : 'No'],
      ]
    },
    {
      label: 'Guardian(s)', stage: 'guardian',
      rows: form.guardians.map((g, i) => [`Guardian ${i + 1}`, g.name ? `${g.name} (${g.relation || '—'}) · ${g.phone || '—'}` : '— Incomplete'])
    },
    {
      label: 'Examination', stage: 'examination',
      rows: [
        ['JHS Index', form.jhsIndex || '—'],
        ['Previous School', form.previousSchool || '—'],
        ['BECE Subjects', `${form.beceResults.filter(r => r.subject.trim()).length} entered`],
      ]
    },
    {
      label: 'Programme', stage: 'program',
      rows: [['Selected', form.program || '— Not selected']]
    },
    {
      label: 'Campus', stage: 'campus',
      rows: [
        ['Type', form.campus || '— Not selected'],
        ...(form.campus === 'Boarding' && form.gender === 'Prefer not to say'
          ? [['Housing Pool', form.housingGenderOverride || '— Not selected']]
          : []),
      ]
    },
    {
      label: 'Additional', stage: 'additional',
      rows: [
        ['Records', `${form.records.length} record(s)`],
        ['Files', `${form.files.filter(f => f.status === 'done').length} file(s)`],
      ]
    },
    {
      label: 'Essays', stage: 'essay',
      rows: [
        ['Why Achimota', form.essayWhy.trim() ? `${wordCount(form.essayWhy)} words` : '— Empty'],
        ['Personality', form.essayPersonality.trim() ? `${wordCount(form.essayPersonality)} words` : '— Empty'],
      ]
    },
  ]

  return (
    <div className="ps-stage">
      <h2 className="ps-stage-title">Review & Submit</h2>
      <p className="ps-stage-sub">Review all your information before submitting. Click any section to edit it.</p>

      <div className="ps-review-grid">
        {sections.map(sec => (
          <div key={sec.label} className="ps-review-card">
            <div className="ps-review-card-header">
              <span className="ps-review-card-label">{sec.label}</span>
              <button className="ps-review-edit" onClick={() => goTo(sec.stage)}>
                <FiEdit3 size={13} /> Edit
              </button>
            </div>
            <div className="ps-review-rows">
              {sec.rows.map(([k, v]) => (
                <div key={k} className="ps-review-row">
                  <span className="ps-review-key">{k}</span>
                  <span className={`ps-review-val${String(v).startsWith('—') ? ' ps-review-val--missing' : ''}`}>{v}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="ps-submit-block">
        <p className="ps-submit-disclaimer">
          By submitting this application, you confirm that all information provided is true and accurate to the best of your knowledge.
          Falsification of any information will lead to automatic disqualification.
        </p>
        {submitError && (
          <div className="ps-stage-err"><FiAlertCircle size={14} /> {submitError}</div>
        )}
        <button className="ps-btn ps-btn--primary ps-btn--lg ps-btn--submit" onClick={onSubmit} disabled={submitting}>
          {submitting
            ? <><FiLoader size={18} className="ps-spin" /> Submitting…</>
            : <><FiCheckCircle size={18} /> Submit Application</>}
        </button>
      </div>
    </div>
  )
}

/* ─────────────────────────────────────────────
   DRAFT — the application is kept on this device until it's submitted
───────────────────────────────────────────── */
function loadDraft() {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null')
    if (!d?.form) return null
    // Only what made it to the server comes back; half-finished uploads don't.
    const form = { ...INIT, ...d.form, passportPhoto: null }
    if (form.passportPhotoStatus !== 'done') { form.passportPhotoStatus = form.passportPhotoUrl ? 'done' : 'idle' }
    form.files = (d.form.files || []).filter((f) => f.status === 'done' && f.url)
    return { form, stage: STAGES.some((s) => s.value === d.stage) ? d.stage : 'biometric', savedAt: d.savedAt }
  } catch { return null }
}

function saveDraft(form, stage) {
  try {
    const { passportPhoto: _preview, ...rest } = form // data-URL preview is too big; the uploaded URL is kept
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ form: rest, stage, savedAt: Date.now() }))
  } catch { /* storage full or private mode — the form still works */ }
}

const clearDraft = () => { try { localStorage.removeItem(DRAFT_KEY) } catch { /* ignore */ } }

const isEmptyForm = (f) => !f.passportPhotoUrl && !f.firstName && !f.lastName && !f.jhsIndex && !f.guardians[0]?.name

/* ─────────────────────────────────────────────
   MAIN PAGE
───────────────────────────────────────────── */
/* ─────────────────────────────────────────────
   PLACEMENT — prefill from the verified token
───────────────────────────────────────────── */
const titleCase = (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()

// Placement lists usually write "SURNAME Firstname Other"; all-capital lists
// put the surname first; otherwise assume "Firstname Other Surname".
function splitPlacementName(fullName) {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean)
  if (parts.length < 2) return { firstName: '', middleName: '', lastName: titleCase(parts[0] || '') }
  const isCaps = (w) => w.length > 1 && w === w.toUpperCase()
  const caps = parts.filter(isCaps)
  let last, rest
  if (caps.length && caps.length < parts.length) { last = caps; rest = parts.filter((w) => !isCaps(w)) }
  else if (caps.length === parts.length) { last = [parts[0]]; rest = parts.slice(1) }
  else { last = [parts[parts.length - 1]]; rest = parts.slice(0, -1) }
  return { firstName: titleCase(rest[0] || ''), middleName: rest.slice(1).map(titleCase).join(' '), lastName: last.map(titleCase).join(' ') }
}

function applyPlacement(form, p) {
  const names = splitPlacementName(p.fullName)
  return {
    ...form,
    firstName: form.firstName || names.firstName,
    middleName: form.middleName || names.middleName,
    lastName: form.lastName || names.lastName,
    jhsIndex: p.jhsIndex,
    gender: p.gender || form.gender,
    program: p.programme || form.program,
    campus: p.residence || form.campus,
    previousSchool: form.previousSchool || p.jhsSchool || '',
  }
}

function PlacementBanner({ placement, onSwitch }) {
  const facts = [
    `Index ${placement.jhsIndex}`,
    placement.programme,
    placement.residence,
    placement.placementYear && `Placement ${placement.placementYear}`,
  ].filter(Boolean)
  return (
    <div className="ps-placement-banner">
      <FiCheckCircle aria-hidden="true" />
      <div>
        <strong>Placement verified: {placement.fullName}</strong>
        <span>{facts.join(' · ')}</span>
      </div>
      <button type="button" className="ps-btn ps-btn--ghost ps-btn--sm" onClick={onSwitch}>Not you?</button>
    </div>
  )
}

export default function ProspectStudent() {
  const { setSideMenu, setSearchConfig, setNotchText, applyNotchTabs, setNotchActiveTab } = useOutletContext()

  const [draft] = useState(loadDraft)
  const [activeStage, setActiveStage] = useState(draft?.stage || 'biometric')
  const [form, setForm]               = useState(draft?.form || INIT)
  const [restored, setRestored]       = useState(!!draft && !isEmptyForm(draft.form))
  const [errors, setErrors]           = useState({})
  const [submitting, setSubmitting]   = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [submitResult, setSubmitResult] = useState(null)
  const scrollRef = useRef(null)

  // Admission-token gate: 'checking' a saved ticket, showing the 'gate', or 'ready'.
  const [gate, setGate]           = useState(() => (readTicket() ? 'checking' : 'gate'))
  const [gateError, setGateError] = useState('')
  const [placement, setPlacement] = useState(null)
  const [ticket, setTicket]       = useState(() => readTicket())
  const locked = placement
    ? { jhsIndex: true, gender: !!placement.gender, program: !!placement.programme, campus: !!placement.residence }
    : {}

  const onVerified = useCallback(({ ticket: t, placement: p }) => {
    setTicket(t)
    setPlacement(p)
    setForm((f) => applyPlacement(f, p))
    setGateError('')
    setGate('ready')
  }, [])

  // An expired or replaced token keeps the answers (they're also saved as a
  // draft); "Not you?" (forget) clears them for the next person.
  const backToGate = useCallback((message = '', forget = false) => {
    saveTicket(null)
    setTicket(null)
    setPlacement(null)
    if (forget) {
      clearDraft()
      setForm(INIT)
      setRestored(false)
      setActiveStage('biometric')
    }
    setGateError(message)
    setGate('gate')
  }, [])

  // A ticket saved earlier in this browser tab: check it still holds.
  useEffect(() => {
    if (gate !== 'checking') return
    let live = true
    fetch(`${API}/api/admissions/ticket`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticket }),
    })
      .then(async (res) => ({ ok: res.ok, data: await res.json().catch(() => ({})) }))
      .then(({ ok, data }) => {
        if (!live) return
        if (ok) onVerified({ ticket, placement: data.placement })
        else backToGate(data.error || '')
      })
      .catch(() => live && backToGate('Could not connect to the server. Please try again.'))
    return () => { live = false }
  }, [gate, ticket, onVerified, backToGate])

  /* Wire up the notch tab-nav once the token is verified */
  useEffect(() => {
    setNotchText('Application')
    setSearchConfig({ visible: false })
    // Same public menu as the rest of the site, plus the way back to sign-in.
    // Leaving is safe: the application is kept on this device as a draft.
    setSideMenu([
      { title: 'Home',     to: '/',              icon: Icons.home },
      { title: 'Gallery',  to: '/gallery',       icon: Icons.gallery },
      { title: 'Library',  to: '/library',       icon: Icons.library },
      { title: 'Shop',     to: '/pta-shop',      icon: Icons.shopping },
      { title: 'Map',      to: '/map',           icon: Icons.map },
      { title: 'Page',     to: '/page',          icon: Icons.page },
      { title: 'About',    to: '/about',         icon: Icons.about },
      { title: 'Student sign-in', to: '/login/student', icon: Icons.profile },
      { title: 'Settings', to: '/settings',      icon: Icons.settings },
    ])
    if (gate !== 'ready') return

    const t = setTimeout(() => {
      applyNotchTabs(STAGES.map(s => ({ label: s.label, value: s.value, icon: s.icon })))
    }, 0)
    return () => {
      clearTimeout(t)
      applyNotchTabs([])
    }
  }, [gate, setNotchText, setSearchConfig, setSideMenu, applyNotchTabs])

  /* Keep notch active tab in sync with our local stage state */
  useEffect(() => {
    setNotchActiveTab(activeStage)
  }, [activeStage, setNotchActiveTab])

  /* The notch's stage tabs announce clicks with a window event. */
  useEffect(() => {
    const handler = (e) => { if (e.detail?.value) { setErrors({}); setActiveStage(e.detail.value) } }
    window.addEventListener('notchTabChange', handler)
    return () => window.removeEventListener('notchTabChange', handler)
  }, [])

  /* Save as they go (a moment after they stop typing). */
  useEffect(() => {
    if (submitResult || isEmptyForm(form)) return
    const t = setTimeout(() => saveDraft(form, activeStage), 400)
    return () => clearTimeout(t)
  }, [form, activeStage, submitResult])

  /* …and straight away when they leave the page (e.g. from the side menu),
     so the last few keystrokes aren't lost to the delay above. */
  const latestRef = useRef({ form, activeStage, submitResult })
  useEffect(() => { latestRef.current = { form, activeStage, submitResult } }, [form, activeStage, submitResult])
  useEffect(() => () => {
    const { form: f, activeStage: s, submitResult: done } = latestRef.current
    if (!done && !isEmptyForm(f)) saveDraft(f, s)
  }, [])

  /* Warn before leaving with unsaved uploads in flight. */
  useEffect(() => {
    const busy = form.passportPhotoStatus === 'uploading' || form.files.some((f) => f.status === 'uploading')
    if (!busy) return
    const warn = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [form.passportPhotoStatus, form.files])

  const goTo = useCallback((stage) => {
    setActiveStage(stage)
    setNotchActiveTab(stage)
    scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }, [setNotchActiveTab])

  const startOver = () => {
    clearDraft()
    setForm(INIT); setErrors({}); setSubmitError(''); setSubmitResult(null); setRestored(false)
    goTo('biometric')
  }

  const currentIdx = STAGES.findIndex(s => s.value === activeStage)

  const handleNext = () => {
    const errs = validateStage(activeStage, form)
    if (Object.keys(errs).length) { setErrors(errs); return }
    setErrors({})
    if (currentIdx < STAGES.length - 1) goTo(STAGES[currentIdx + 1].value)
  }

  const handleBack = () => {
    setErrors({})
    if (currentIdx > 0) goTo(STAGES[currentIdx - 1].value)
  }

  const handleSubmit = async () => {
    // Every step is checked, not just the visited ones (the dots jump around).
    for (const s of STAGES) {
      if (s.value === 'review') continue
      const errs = validateStage(s.value, form)
      if (Object.keys(errs).length) { setErrors(errs); goTo(s.value); return }
    }
    setErrors({})
    setSubmitError('')
    setSubmitting(true)

    try {
      const { passportPhoto: _preview, passportPhotoStatus: _st, files, ...fields } = form
      const res = await fetch(`${API}/api/students/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...fields,
          jhsIndex: form.jhsIndex.replace(/\s+/g, ''),
          applicationTicket: ticket,
          passportPhoto: form.passportPhotoUrl,
          beceResults: form.beceResults.filter((r) => r.subject.trim() || r.grade),
          documents: files.filter(f => f.status === 'done').map(f => ({ name: f.name, url: f.url, type: f.type })),
        }),
      })
      const data = await res.json().catch(() => ({}))

      if (!res.ok) {
        setSubmitting(false)
        if (data.needsToken) { backToGate(data.error); return }
        const fieldErrs = data.errors || {}
        const first = Object.keys(fieldErrs)[0]
        if (first) {
          setErrors(fieldErrs)
          if (first === 'passkey') setForm((p) => ({ ...p, passkey: null, fingerprint: null }))
          goTo(stageOfField(first))
        }
        setSubmitError(data.error || 'Submission failed — please try again.')
        return
      }

      clearDraft()
      saveTicket(null) // the token is spent
      setSubmitResult(data)
      setSubmitting(false)
      scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
    } catch {
      setSubmitError('Could not connect to the server. Your answers are saved on this device — try again in a moment.')
      setSubmitting(false)
    }
  }

  if (gate !== 'ready') {
    return (
      <div className="ps-shell">
        <div className="ps-page">
          <div className="ps-content">
            {gate === 'checking'
              ? <div className="ps-gate"><div className="ps-stage ps-gate__card ps-gate__checking"><FiLoader className="ps-spin" /> Checking your admission token…</div></div>
              : <PlacementGate onVerified={onVerified} initialError={gateError} />}
          </div>
        </div>
      </div>
    )
  }

  const completedStages = STAGES.filter(s => s.value !== 'review' && Object.keys(validateStage(s.value, form)).length === 0).map(s => s.value)
  const stageError = submitError && activeStage !== 'review' ? submitError : ''

  return (
    <div className="ps-shell">
      <div className="ps-page" ref={scrollRef}>

        {/* Progress bar below topbar */}
        {!submitResult && (
          <div className="ps-progress-wrap">
            <ProgressBar stages={STAGES} current={activeStage} />
            <span className="ps-progress-label">
              Step {currentIdx + 1} of {STAGES.length} · {STAGES[currentIdx]?.label}
            </span>
          </div>
        )}

        {restored && !submitResult && (
          <div className="ps-draft-banner" role="status">
            <FiRotateCcw size={15} />
            <span>We restored the application you started on this device{draft?.savedAt ? ` (${new Date(draft.savedAt).toLocaleString()})` : ''}.</span>
            <button type="button" className="ps-link-btn" onClick={startOver}>Start over</button>
            <button type="button" className="ps-draft-close" onClick={() => setRestored(false)} aria-label="Dismiss"><FiX size={14} /></button>
          </div>
        )}

        {/* Stage content */}
        <div className="ps-content">
          {placement && !submitResult && <PlacementBanner placement={placement} onSwitch={() => backToGate('', true)} />}
          {stageError && <div className="ps-stage-err ps-stage-err--top"><FiAlertCircle size={14} /> {stageError}</div>}
          {submitResult ? <Submitted result={submitResult} onRestart={startOver} /> : <>
            {activeStage === 'biometric'   && <StageBiometric   form={form} setForm={setForm} errors={errors} />}
            {activeStage === 'personal'    && <StagePersonal    form={form} setForm={setForm} errors={errors} locked={locked} />}
            {activeStage === 'guardian'    && <StageGuardian    form={form} setForm={setForm} errors={errors} />}
            {activeStage === 'examination' && <StageExamination form={form} setForm={setForm} errors={errors} locked={locked} />}
            {activeStage === 'program'     && <StageProgram     form={form} setForm={setForm} errors={errors} locked={locked} />}
            {activeStage === 'campus'      && <StageCampus      form={form} setForm={setForm} errors={errors} locked={locked} />}
            {activeStage === 'additional'  && <StageAdditional  form={form} setForm={setForm} errors={errors} />}
            {activeStage === 'essay'       && <StageEssay       form={form} setForm={setForm} errors={errors} />}
            {activeStage === 'review'      && (
              <StageReview form={form} goTo={goTo} submitting={submitting} submitError={submitError} onSubmit={handleSubmit} />
            )}
          </>}
        </div>

        {/* Navigation buttons */}
        {!submitResult && (
          <div className="ps-nav-footer">
            <button className="ps-btn ps-btn--ghost" onClick={handleBack} disabled={currentIdx === 0}>
              ← Back
            </button>

            <div className="ps-stage-dots">
              {STAGES.map((s) => (
                <button
                  key={s.value}
                  className={`ps-dot${activeStage === s.value ? ' ps-dot--active' : ''}${completedStages.includes(s.value) ? ' ps-dot--done' : ''}`}
                  onClick={() => { setErrors({}); goTo(s.value) }}
                  aria-label={s.label}
                  title={s.label}
                />
              ))}
            </div>

            {activeStage !== 'review' ? (
              <button className="ps-btn ps-btn--primary" onClick={handleNext}>
                Next →
              </button>
            ) : (
              <button className="ps-btn ps-btn--primary" onClick={handleSubmit} disabled={submitting}>
                <FiCheckCircle size={15} /> {submitting ? 'Submitting…' : 'Submit'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
