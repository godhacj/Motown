import React, { useCallback, useEffect, useRef, useState } from 'react'
import { FiEdit2, FiPlus, FiPlay, FiUploadCloud, FiX, FiMusic } from 'react-icons/fi'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Button, Pill, Modal, Field, ImageUpload, Loading } from '../../../components/admin/AdminKit'
import { mediaUrl } from '../../../components/admin/adminUtils'
import { keyData as FALLBACK } from '../../../components/files/badge_keyData'
import uploadMedia from '../../../components/uploadMedia'
import { playKey } from '../../../components/badgeSound'

const NOTE_NAMES = ['C', 'D', 'E', 'F', 'G', 'A', 'B', 'high C']
const MAX_SOUND_MB = 2

/**
 * The sound a key makes when pressed: an uploaded clip (stored on Cloudinary)
 * or, with none, the key's built-in note. "Play" uses the same player as the
 * home page, so this is exactly what visitors hear.
 */
function KeySound({ order, value, onChange, onError }) {
  const { authHeader } = useAdminAuth()
  const [busy, setBusy] = useState(false)
  const ref = useRef()

  const pick = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('audio/')) return onError('Choose an audio file (mp3, m4a, ogg or wav)')
    if (file.size > MAX_SOUND_MB * 1024 * 1024) return onError(`Key sounds should be short clips — keep the file under ${MAX_SOUND_MB} MB`)
    setBusy(true)
    try { onChange((await uploadMedia(file, 'badge-audio', { headers: authHeader })).url) }
    catch (err) { onError(err.message) }
    finally { setBusy(false) }
  }

  const preview = async () => {
    const r = await playKey(order, value ? mediaUrl(value) : '')
    if (r === 'off') onError("This browser can't play sound right now")
  }

  return (
    <div className="ak-field is-wide">
      <span>Key sound</span>
      <div className="ak-badge-sound">
        <span className="ak-badge-sound__icon" aria-hidden="true"><FiMusic /></span>
        <span className="ak-badge-sound__label">
          {value ? 'Uploaded clip' : `Built-in note (${NOTE_NAMES[order]})`}
        </span>
        <div className="ak-badge-sound__btns">
          <Button variant="ghost" size="sm" onClick={preview} disabled={busy}><FiPlay aria-hidden="true" /> Play</Button>
          <Button variant="ghost" size="sm" onClick={() => ref.current?.click()} disabled={busy}>
            <FiUploadCloud aria-hidden="true" /> {busy ? 'Uploading…' : value ? 'Replace' : 'Upload sound'}
          </Button>
          {value && <Button variant="danger-ghost" size="sm" onClick={() => onChange('')} disabled={busy}><FiX aria-hidden="true" /> Use built-in note</Button>}
        </div>
      </div>
      <small>A short clip (about 1–3 seconds) in mp3, m4a, ogg or wav, under {MAX_SOUND_MB} MB. Longer clips fade out after 4 seconds.</small>
      <input ref={ref} type="file" accept="audio/*" hidden onChange={pick} />
    </div>
  )
}

const SLOTS = Array.from({ length: 8 }, (_, i) => i)

export default function BadgeTab({ notify }) {
  const { apiFetch } = useAdminAuth()
  const [byOrder, setByOrder] = useState({})
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    apiFetch('/api/admin/media/highlights')
      .then((d) => setByOrder(Object.fromEntries((d.items || []).map((h) => [h.order, h]))))
      .catch((e) => notify('error', e.message))
      .finally(() => setLoading(false))
  }, [apiFetch, notify])

  useEffect(load, [load])

  const open = (order) => {
    const current = byOrder[order]
    const fallback = FALLBACK[order] || {}
    setEditing({
      order,
      isNew: !current,
      title: current?.title ?? fallback.title ?? '',
      description: current?.description ?? fallback.description ?? '',
      image: current?.image ?? '',
      sound: current?.sound ?? '',
    })
  }
  const set = (k) => (v) => setEditing((f) => ({ ...f, [k]: v?.target ? v.target.value : v }))

  const save = async () => {
    if (!editing.title.trim()) return notify('error', 'A title is required')
    if (!editing.image) return notify('error', 'Upload an image for this key')
    setSaving(true)
    try {
      const saved = await apiFetch(`/api/admin/media/highlights/${editing.order}`, {
        method: 'PUT',
        body: JSON.stringify({ title: editing.title, description: editing.description, image: editing.image, sound: editing.sound || '' }),
      })
      setByOrder((m) => ({ ...m, [saved.order]: saved }))
      notify('success', `Key ${editing.order + 1} updated — the badge shows it right away`)
      setEditing(null)
    } catch (err) { notify('error', err.message) } finally { setSaving(false) }
  }

  const missing = SLOTS.filter((o) => !byOrder[o]).length

  return (
    <section className="ak-panel">
      {missing > 0 && <p className="ak-muted">{missing} key{missing > 1 ? 's are' : ' is'} still using the built-in placeholder content.</p>}

      {loading ? <Loading variant="cards" /> : (
        <div className="ak-card-grid">
          {SLOTS.map((order) => {
            const h = byOrder[order]
            const shown = h || FALLBACK[order] || {}
            return (
              <article key={order} className="ak-card">
                <div className="ak-card__media">
                  {shown.image ? <img src={mediaUrl(shown.image)} alt="" loading="lazy" /> : null}
                  <Pill tone={h ? 'accent' : 'warning'}>Key {order + 1}{h ? '' : ' · placeholder'}</Pill>
                  {h?.sound && <span className="ak-badge-sound__chip" title="Has its own sound"><FiMusic aria-hidden="true" /> Sound</span>}
                </div>
                <div className="ak-card__body">
                  <strong>{shown.title || 'Untitled'}</strong>
                  <span title={shown.description}>{shown.description || '—'}</span>
                </div>
                <div className="ak-card__actions">
                  <Button size="sm" variant={h ? 'ghost' : 'primary'} onClick={() => open(order)}>
                    {h ? <><FiEdit2 /> Edit</> : <><FiPlus /> Set content</>}
                  </Button>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {editing && (
        <Modal
          title={`Badge key ${editing.order + 1}`}
          subtitle={editing.isNew ? 'Replaces the placeholder content on the home page' : 'Shown when visitors tap this key'}
          width={560}
          onClose={() => !saving && setEditing(null)}
          footer={(
            <>
              <Button variant="ghost" onClick={() => setEditing(null)} disabled={saving}>Cancel</Button>
              <Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
            </>
          )}
        >
          <div className="ak-form-grid">
            <ImageUpload label="Image" value={editing.image} onChange={set('image')} folder="badge" onError={(m) => notify('error', m)} />
            <Field label="Title" wide><input className="ak-input" value={editing.title} onChange={set('title')} maxLength={60} /></Field>
            <Field label="Description" wide><textarea rows={4} value={editing.description} onChange={set('description')} maxLength={600} /></Field>
            <KeySound order={editing.order} value={editing.sound} onChange={set('sound')} onError={(m) => notify('error', m)} />
          </div>
        </Modal>
      )}
    </section>
  )
}
