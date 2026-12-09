import { useEffect, useMemo, useRef, useState } from 'react'
import {
  FiX, FiCamera, FiArrowLeft, FiCheck, FiSearch, FiUserPlus, FiAlertCircle,
  FiSend, FiUsers, FiLoader, FiTrash2,
} from 'react-icons/fi'
import API from '../../config/api'
import uploadAttachment from './uploadAttachment'
import { resolveMediaUrl } from './format'

/**
 * Create a group (or add people to one) in three steps:
 *
 *   1. details  — name, description, group picture        (create only)
 *   2. members  — tick people from your chats (added straight away), and/or
 *                 type the ID of anyone else (they get an invite card in a
 *                 chat from you and join if they accept)
 *   3. done     — who was added, who was invited, anything that didn't work
 *
 * mode:   'create' | 'add'
 * group:  the group being added to (mode 'add')
 * onDone(group): the created/updated group, to show in the list
 */
const NAME_MAX = 60
const DESC_MAX = 300
const PHOTO_MAX_MB = 5

const initialsOf = (name = '') => name.split(' ').filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase()

async function api(path, options) {
  const res = await fetch(`${API}/api/messages${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.')
  return data
}

function PersonAvatar({ person, size = 36 }) {
  const src = person.photo ? resolveMediaUrl(API, person.photo) : null
  return src
    ? <img className="cg-person__avatar" src={src} alt="" style={{ width: size, height: size }} />
    : <span className="cg-person__avatar cg-person__avatar--init" style={{ width: size, height: size }}>{person.initials || initialsOf(person.name)}</span>
}

export default function CreateGroupDialog({ mode = 'create', group = null, userId, onClose, onDone }) {
  const isAdd = mode === 'add'
  const [step, setStep] = useState(isAdd ? 'members' : 'details')

  // ── details ──
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [photo, setPhoto] = useState({ preview: null, url: null, progress: 0, uploading: false, error: '' })
  const uploadRef = useRef(null)
  const fileRef = useRef(null)
  const nameRef = useRef(null)

  // ── members ──
  const [contacts, setContacts] = useState(null) // null = loading
  const [contactsError, setContactsError] = useState('')
  const [filter, setFilter] = useState('')
  const [picked, setPicked] = useState(() => new Set())
  const [invitees, setInvitees] = useState([]) // [{ id (typed), name, role, initials, photo }]
  const [inviteInput, setInviteInput] = useState('')
  const [inviteError, setInviteError] = useState('')
  const [lookingUp, setLookingUp] = useState(false)

  // ── submit ──
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  const existing = useMemo(() => new Set(group?.memberIds || []), [group])

  useEffect(() => { if (step === 'details') nameRef.current?.focus() }, [step])

  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape' && !busy) onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose, busy])

  // Your chats — loaded once, when the members step is first needed.
  useEffect(() => {
    if (step !== 'members' || contacts) return
    api(`/contacts/${encodeURIComponent(userId)}`)
      .then(list => setContacts(list))
      .catch(err => { setContacts([]); setContactsError(err.message) })
  }, [step, contacts, userId])

  // Stop an upload that's still going if the dialog closes.
  useEffect(() => () => { uploadRef.current?.abort?.() }, [])
  useEffect(() => () => { if (photo.preview) URL.revokeObjectURL(photo.preview) }, [photo.preview])

  const choosePhoto = (file) => {
    if (!file) return
    if (!file.type.startsWith('image/')) { setPhoto(p => ({ ...p, error: 'Choose an image file' })); return }
    if (file.size > PHOTO_MAX_MB * 1024 * 1024) { setPhoto(p => ({ ...p, error: `Pictures must be ${PHOTO_MAX_MB} MB or smaller` })); return }
    uploadRef.current?.abort?.()
    const preview = URL.createObjectURL(file)
    setPhoto({ preview, url: null, progress: 0, uploading: true, error: '' })
    const up = uploadAttachment(file, progress => setPhoto(p => (p.preview === preview ? { ...p, progress } : p)))
    uploadRef.current = up
    up.then(({ url }) => setPhoto(p => (p.preview === preview ? { ...p, url, uploading: false } : p)))
      .catch(err => {
        if (err.aborted) return
        setPhoto(p => (p.preview === preview ? { ...p, uploading: false, error: err.message || 'Upload failed' } : p))
      })
  }
  const removePhoto = () => {
    uploadRef.current?.abort?.()
    setPhoto({ preview: null, url: null, progress: 0, uploading: false, error: '' })
    if (fileRef.current) fileRef.current.value = ''
  }

  const togglePick = (id) => setPicked(prev => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id); else next.add(id)
    return next
  })

  const addInvitee = async (e) => {
    e?.preventDefault()
    const id = inviteInput.trim()
    if (!id) return
    setInviteError('')
    if (invitees.some(i => i.id.toLowerCase() === id.toLowerCase())) { setInviteError('Already on the list'); return }
    setLookingUp(true)
    try {
      const person = await api(`/lookup/${encodeURIComponent(userId)}?id=${encodeURIComponent(id)}`)
      if (existing.has(person.id)) { setInviteError(`${person.name} is already in the group`); return }
      if (person.inYourChats) {
        // Already in your chats: add them straight away instead of inviting.
        setPicked(prev => new Set(prev).add(person.id))
        setFilter('')
        setInviteInput('')
        setInviteError(`${person.name} is in your chats, so they were ticked above and will be added straight away.`)
        return
      }
      if (invitees.some(i => i.personId === person.id)) { setInviteError(`${person.name} is already on the list`); return }
      setInvitees(prev => [...prev, { ...person, personId: person.id, id }])
      setInviteInput('')
    } catch (err) {
      setInviteError(err.message)
    } finally {
      setLookingUp(false)
    }
  }

  const visibleContacts = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return (contacts || []).filter(c => !existing.has(c.id) && (!q || c.name.toLowerCase().includes(q) || (c.role || '').toLowerCase().includes(q)))
  }, [contacts, filter, existing])

  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      const body = { userId, members: [...picked], invitees: invitees.map(i => i.id) }
      const data = isAdd
        ? await api(`/groups/${group.id}/members`, { method: 'POST', body: JSON.stringify(body) })
        : await api('/groups', { method: 'POST', body: JSON.stringify({ ...body, name: name.trim(), description: description.trim(), avatar: photo.url || undefined }) })
      onDone?.(data.group)
      if (!data.invited.length && !data.failed.length) { onClose(); return }
      setResult(data)
      setStep('done')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const detailsValid = name.trim().length > 0 && !photo.uploading
  const chosenCount = picked.size + invitees.length
  const title = isAdd ? `Add people to ${group?.name || 'group'}` : 'Create group'

  return (
    <div className="ch-modal-backdrop" onClick={() => !busy && onClose()}>
      <div className="ch-modal cg-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}>
        <div className="ch-modal-head">
          {step === 'members' && !isAdd ? (
            <button type="button" className="ch-icon-btn" onClick={() => setStep('details')} aria-label="Back to group details" disabled={busy}>
              <FiArrowLeft size={16} />
            </button>
          ) : <span className="cg-head-spacer" />}
          <span className="cg-head-title">{step === 'done' ? (isAdd ? 'People added' : 'Group created') : title}</span>
          <button type="button" className="ch-icon-btn" onClick={onClose} aria-label="Close" disabled={busy}><FiX size={16} /></button>
        </div>

        {!isAdd && step !== 'done' && (
          <ol className="cg-steps" aria-label="Steps">
            <li className={step === 'details' ? 'is-current' : 'is-done'}><span>1</span> Details</li>
            <li className={step === 'members' ? 'is-current' : ''}><span>2</span> Members</li>
          </ol>
        )}

        {/* ── Step 1: details ── */}
        {step === 'details' && (
          <form className="ch-modal-body cg-body" onSubmit={e => { e.preventDefault(); if (detailsValid) setStep('members') }}>
            <div className="cg-photo">
              <button
                type="button"
                className="cg-photo__pick"
                onClick={() => fileRef.current?.click()}
                aria-label={photo.preview ? 'Change group picture' : 'Add a group picture'}
                style={photo.uploading ? { '--progress': `${Math.round(photo.progress * 100)}%` } : undefined}
              >
                {photo.preview
                  ? <img src={photo.preview} alt="" />
                  : name.trim() ? <span className="cg-photo__init">{initialsOf(name)}</span> : <FiUsers size={28} />}
                <span className="cg-photo__badge" aria-hidden="true">{photo.uploading ? <FiLoader size={13} className="cg-spin" /> : <FiCamera size={13} />}</span>
                {photo.uploading && <span className="cg-photo__ring" aria-hidden="true" />}
              </button>
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={e => choosePhoto(e.target.files?.[0])} />
              <div className="cg-photo__text">
                <strong>Group picture</strong>
                <span>{photo.uploading ? `Uploading… ${Math.round(photo.progress * 100)}%` : photo.url ? 'Looks good' : 'Optional · JPG or PNG'}</span>
                {photo.preview && !photo.uploading && (
                  <button type="button" className="cg-link" onClick={removePhoto}><FiTrash2 size={12} /> Remove</button>
                )}
                {photo.error && <span className="ch-modal-err"><FiAlertCircle size={12} /> {photo.error}</span>}
              </div>
            </div>

            <label className="ch-modal-label" htmlFor="cg-name">Group name</label>
            <input
              id="cg-name"
              ref={nameRef}
              className="ch-modal-input"
              value={name}
              maxLength={NAME_MAX}
              placeholder="e.g. Science Club 2026"
              onChange={e => setName(e.target.value)}
              required
            />
            <span className="cg-count">{name.length}/{NAME_MAX}</span>

            <label className="ch-modal-label" htmlFor="cg-desc">Description <em>(optional)</em></label>
            <textarea
              id="cg-desc"
              className="ch-modal-input cg-textarea"
              value={description}
              maxLength={DESC_MAX}
              rows={3}
              placeholder="What's this group for?"
              onChange={e => setDescription(e.target.value)}
            />
            <span className="cg-count">{description.length}/{DESC_MAX}</span>

            <button type="submit" className="ch-modal-submit" disabled={!detailsValid}>
              {photo.uploading ? 'Waiting for the picture…' : 'Next: add members'}
            </button>
          </form>
        )}

        {/* ── Step 2: members ── */}
        {step === 'members' && (
          <div className="ch-modal-body cg-body">
            <section className="cg-section" aria-labelledby="cg-chats-h">
              <div className="cg-section__head">
                <h3 id="cg-chats-h">From your chats</h3>
                <span>Added straight away</span>
              </div>
              <label className="cg-search">
                <FiSearch size={14} aria-hidden="true" />
                <input value={filter} onChange={e => setFilter(e.target.value)} placeholder="Search your chats" aria-label="Search your chats" />
              </label>
              <div className="cg-people" role="group" aria-label="People from your chats">
                {contacts === null ? (
                  <p className="cg-muted">Loading your chats…</p>
                ) : contactsError ? (
                  <p className="ch-modal-err"><FiAlertCircle size={12} /> {contactsError}</p>
                ) : visibleContacts.length === 0 ? (
                  <p className="cg-muted">{filter ? 'No one in your chats matches.' : (contacts.length ? 'Everyone from your chats is already in the group.' : 'No chats yet — invite people by ID below.')}</p>
                ) : visibleContacts.map(c => {
                  const on = picked.has(c.id)
                  return (
                    <button
                      key={c.id}
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      className={`cg-person${on ? ' is-on' : ''}`}
                      onClick={() => togglePick(c.id)}
                    >
                      <PersonAvatar person={c} />
                      <span className="cg-person__text">
                        <span className="cg-person__name">{c.name}</span>
                        <span className="cg-person__role">{c.role}</span>
                      </span>
                      <span className="cg-check" aria-hidden="true">{on && <FiCheck size={13} />}</span>
                    </button>
                  )
                })}
              </div>
            </section>

            <section className="cg-section" aria-labelledby="cg-invite-h">
              <div className="cg-section__head">
                <h3 id="cg-invite-h">Invite by ID</h3>
                <span>Joins after accepting</span>
              </div>
              <form className="cg-invite-row" onSubmit={addInvitee}>
                <input
                  className={`ch-modal-input${inviteError && !inviteError.includes('ticked') ? ' ch-modal-input--error' : ''}`}
                  value={inviteInput}
                  onChange={e => { setInviteInput(e.target.value); setInviteError('') }}
                  placeholder="Student or teacher ID"
                  aria-label="Student or teacher ID to invite"
                  disabled={lookingUp}
                />
                <button type="submit" className="cg-add-btn" disabled={!inviteInput.trim() || lookingUp}>
                  {lookingUp ? <FiLoader size={14} className="cg-spin" /> : <FiUserPlus size={14} />} Add
                </button>
              </form>
              {inviteError && (
                <span className={inviteError.includes('ticked') ? 'cg-note' : 'ch-modal-err'}>
                  {!inviteError.includes('ticked') && <FiAlertCircle size={12} />} {inviteError}
                </span>
              )}
              {invitees.length > 0 && (
                <ul className="cg-invitees">
                  {invitees.map(i => (
                    <li key={i.id} className="cg-invitee">
                      <PersonAvatar person={i} size={28} />
                      <span className="cg-person__text">
                        <span className="cg-person__name">{i.name}</span>
                        <span className="cg-person__role">{i.id} · {i.role}</span>
                      </span>
                      <button type="button" className="ch-icon-btn" onClick={() => setInvitees(prev => prev.filter(x => x.id !== i.id))} aria-label={`Remove ${i.name}`}>
                        <FiX size={14} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="cg-muted cg-hint">
                <FiSend size={11} /> They'll get an invite in a chat from you, and join the group if they accept.
              </p>
            </section>

            {error && <span className="ch-modal-err"><FiAlertCircle size={12} /> {error}</span>}
            <button type="button" className="ch-modal-submit" onClick={submit} disabled={busy || (isAdd && chosenCount === 0)}>
              {busy
                ? (isAdd ? 'Adding…' : 'Creating…')
                : isAdd
                  ? `Add ${picked.size ? `${picked.size} ` : ''}${invitees.length ? `${picked.size ? '& invite ' : 'Invite '}${invitees.length}` : ''}`.trim()
                  : chosenCount ? `Create group (${chosenCount + 1} people)` : 'Create group with just me'}
            </button>
          </div>
        )}

        {/* ── Step 3: result ── */}
        {step === 'done' && result && (
          <div className="ch-modal-body cg-body">
            {result.added.length > 0 && (
              <div className="cg-result cg-result--ok">
                <FiCheck size={14} />
                <span><strong>Added:</strong> {result.added.map(a => a.name).join(', ')}</span>
              </div>
            )}
            {result.invited.length > 0 && (
              <div className="cg-result cg-result--sent">
                <FiSend size={14} />
                <span><strong>Invite sent to</strong> {result.invited.map(a => a.name).join(', ')}. They'll join when they accept.</span>
              </div>
            )}
            {result.failed.length > 0 && (
              <div className="cg-result cg-result--fail">
                <FiAlertCircle size={14} />
                <div>
                  <strong>Couldn't add</strong>
                  <ul>
                    {result.failed.map((f, i) => <li key={i}>{f.name || contacts?.find(c => c.id === f.id)?.name || f.id}: {f.reason}</li>)}
                  </ul>
                </div>
              </div>
            )}
            <button type="button" className="ch-modal-submit" onClick={onClose}>{isAdd ? 'Done' : 'Open group'}</button>
          </div>
        )}
      </div>
    </div>
  )
}
