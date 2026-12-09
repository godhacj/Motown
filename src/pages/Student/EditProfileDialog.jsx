import { useEffect, useRef, useState } from 'react'
import { FiCamera, FiX, FiAlertCircle } from 'react-icons/fi'
import uploadMedia from '../../components/uploadMedia'

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000'

/**
 * Lets a student change their own photo and contact details
 * (PATCH /api/students/:studentId/profile). Name, programme, class, house and
 * guardians stay with the school office.
 */
export default function EditProfileDialog({ student, onClose, onSaved }) {
  const [form, setForm] = useState({
    avatar:      student.avatar || '',
    email:       student.email || '',
    homeAddress: student.homeAddress || '',
    poBox:       student.poBox || '',
  })
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const fileRef = useRef(null)
  const dialogRef = useRef(null)

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !saving) onClose() }
    window.addEventListener('keydown', onKey)
    dialogRef.current?.querySelector('input:not([type=file])')?.focus()
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, saving])

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  const pickPhoto = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) { setError('Choose an image file'); return }
    setError('')
    setUploading(true)
    try {
      const { url } = await uploadMedia(file, 'avatars')
      setForm((f) => ({ ...f, avatar: url }))
    } catch (err) {
      setError(err.message || 'Photo upload failed')
    } finally {
      setUploading(false)
    }
  }

  const save = async (e) => {
    e.preventDefault()
    if (saving || uploading) return
    const email = form.email.trim()
    if (email && !/^\S+@\S+\.\S+$/.test(email)) { setError('Enter a valid email address'); return }
    setSaving(true)
    setError('')
    try {
      const res = await fetch(`${API}/api/students/${encodeURIComponent(student.studentId)}/profile`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          avatar: form.avatar,
          email,
          homeAddress: form.homeAddress.trim(),
          poBox: form.poBox.trim(),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || `Could not save (${res.status})`)
      // Keep the signed-in profile (topbar avatar, chat) in step with the new photo/email.
      try {
        const p = JSON.parse(localStorage.getItem('signedInProfile') || 'null')
        if (p) localStorage.setItem('signedInProfile', JSON.stringify({ ...p, photo: data.avatar, email: data.email }))
      } catch { /* ignore */ }
      onSaved(data)
    } catch (err) {
      setError(err.message || 'Could not save your changes')
      setSaving(false)
    }
  }

  // Same initials as the portal's Avatar (first two words of the full name).
  const initials = [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' ').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()

  return (
    <div className="stu-edit-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onClose() }}>
      <form className="stu-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="stu-edit-title" ref={dialogRef} onSubmit={save}>
        <header className="stu-edit-head">
          <h2 id="stu-edit-title">Edit profile</h2>
          <button type="button" className="stu-edit-close" onClick={onClose} disabled={saving} aria-label="Close"><FiX size={18} /></button>
        </header>

        <div className="stu-edit-photo">
          <button type="button" className="stu-edit-photo__btn" onClick={() => fileRef.current?.click()} disabled={uploading || saving} aria-label="Change photo">
            {form.avatar ? <img src={form.avatar} alt="" /> : <span className="stu-edit-photo__init">{initials}</span>}
            <span className="stu-edit-photo__overlay"><FiCamera size={16} /> {uploading ? 'Uploading…' : 'Change'}</span>
          </button>
          <div className="stu-edit-photo__text">
            <strong>Profile photo</strong>
            <span>A clear, front-facing photo. JPG or PNG, up to 10 MB.</span>
            {form.avatar && (
              <button type="button" className="stu-edit-link" onClick={() => setForm((f) => ({ ...f, avatar: '' }))} disabled={uploading || saving}>Remove photo</button>
            )}
          </div>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={pickPhoto} />
        </div>

        <label className="stu-edit-field">
          <span>Email</span>
          <input type="email" value={form.email} onChange={set('email')} maxLength={160} autoComplete="email" placeholder="you@example.com" />
        </label>
        <label className="stu-edit-field">
          <span>Home address</span>
          <input type="text" value={form.homeAddress} onChange={set('homeAddress')} maxLength={200} autoComplete="street-address" />
        </label>
        <label className="stu-edit-field">
          <span>P.O. Box</span>
          <input type="text" value={form.poBox} onChange={set('poBox')} maxLength={60} />
        </label>

        <p className="stu-edit-note">To change your name, programme, house or guardian details, contact the school office.</p>

        {error && <p className="stu-edit-error" role="alert"><FiAlertCircle size={14} /> {error}</p>}

        <footer className="stu-edit-actions">
          <button type="button" className="stu-edit-btn" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="stu-edit-btn stu-edit-btn--primary" disabled={saving || uploading}>{saving ? 'Saving…' : 'Save changes'}</button>
        </footer>
      </form>
    </div>
  )
}
