import { useRef, useState } from 'react'
import { FiPlus, FiTrash2, FiX, FiImage, FiArrowLeft } from 'react-icons/fi'
import uploadMedia from '../../../components/uploadMedia'
import { mediaUrl } from '../../../components/admin/adminUtils'
import { Button } from '../../../components/admin/AdminKit'

const MAX_PLACE_PHOTOS = 8
const DAYS = [[1, 'M', 'Monday'], [2, 'T', 'Tuesday'], [3, 'W', 'Wednesday'], [4, 'T', 'Thursday'], [5, 'F', 'Friday'], [6, 'S', 'Saturday'], [0, 'S', 'Sunday']]
const PRESETS = [
  { label: 'Weekdays 7:00–17:00', row: { days: [1, 2, 3, 4, 5], open: '07:00', close: '17:00' } },
  { label: 'Weekends 9:00–13:00', row: { days: [0, 6], open: '09:00', close: '13:00' } },
  { label: 'Every day 6:00–21:00', row: { days: [0, 1, 2, 3, 4, 5, 6], open: '06:00', close: '21:00' } },
]

/**
 * Photos, opening hours, hours note and contact for one map place.
 * value: the editing form; onChange(key, value)
 */
export default function PlaceExtrasEditor({ value, onChange, onError }) {
  const fileRef = useRef(null)
  const [uploading, setUploading] = useState(0)
  const images = value.images || []
  const hours = value.hours || []

  const addPhotos = async (e) => {
    const files = [...(e.target.files || [])].slice(0, MAX_PLACE_PHOTOS - images.length)
    e.target.value = ''
    if (!files.length) return
    setUploading(files.length)
    let next = images
    for (const file of files) {
      try {
        const { url } = await uploadMedia(file, 'map')
        next = [...next, url]
        onChange('images', next)
      } catch (err) { onError?.(err.message) }
      setUploading((n) => n - 1)
    }
  }
  const removePhoto = (i) => onChange('images', images.filter((_, j) => j !== i))
  const makeCover = (i) => onChange('images', [images[i], ...images.filter((_, j) => j !== i)])

  const setRow = (i, patch) => onChange('hours', hours.map((h, j) => (j === i ? { ...h, ...patch } : h)))
  const toggleDay = (i, d) => {
    const days = hours[i].days || []
    setRow(i, { days: days.includes(d) ? days.filter((x) => x !== d) : [...days, d] })
  }

  return (
    <div className="ak-place-extras">
      <div className="ak-field is-wide">
        <span>Photos <small className="ak-muted">({images.length}/{MAX_PLACE_PHOTOS} · the first is the cover)</small></span>
        <div className="ak-place-photos">
          {images.map((src, i) => (
            <div key={src} className="ak-place-photo">
              <img src={mediaUrl(src)} alt="" />
              {i === 0 && <span className="ak-place-photo__cover">Cover</span>}
              <div className="ak-place-photo__actions">
                {i > 0 && <button type="button" onClick={() => makeCover(i)} aria-label={`Make photo ${i + 1} the cover`} title="Make cover"><FiArrowLeft /></button>}
                <button type="button" onClick={() => removePhoto(i)} aria-label={`Remove photo ${i + 1}`} title="Remove"><FiX /></button>
              </div>
            </div>
          ))}
          {Array.from({ length: uploading }, (_, i) => <div key={`up-${i}`} className="ak-place-photo is-loading" aria-label="Uploading" />)}
          {images.length + uploading < MAX_PLACE_PHOTOS && (
            <button type="button" className="ak-place-photo is-add" onClick={() => fileRef.current?.click()}>
              <FiImage /> Add photos
            </button>
          )}
        </div>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={addPhotos} />
      </div>

      <div className="ak-field is-wide">
        <span>Opening hours <small className="ak-muted">(school time — leave empty if it's always open or hours don't apply)</small></span>
        <div className="ak-hours">
          {hours.map((h, i) => (
            <div key={i} className="ak-hours__row">
              <div className="ak-hours__days" role="group" aria-label={`Days for row ${i + 1}`}>
                {DAYS.map(([d, short, long]) => (
                  <button
                    key={d}
                    type="button"
                    className={`ak-hours__day${h.days?.includes(d) ? ' is-on' : ''}`}
                    onClick={() => toggleDay(i, d)}
                    aria-pressed={!!h.days?.includes(d)}
                    aria-label={long}
                    title={long}
                  >{short}</button>
                ))}
              </div>
              <div className="ak-hours__times">
                <input className="ak-input" type="time" value={h.open || ''} onChange={(e) => setRow(i, { open: e.target.value })} aria-label={`Opens, row ${i + 1}`} />
                <span>–</span>
                <input className="ak-input" type="time" value={h.close || ''} onChange={(e) => setRow(i, { close: e.target.value })} aria-label={`Closes, row ${i + 1}`} />
                <button type="button" className="ak-icon-btn" onClick={() => onChange('hours', hours.filter((_, j) => j !== i))} aria-label={`Remove row ${i + 1}`}><FiTrash2 /></button>
              </div>
            </div>
          ))}
          <div className="ak-hours__add">
            <Button size="sm" variant="ghost" onClick={() => onChange('hours', [...hours, { days: [1, 2, 3, 4, 5], open: '08:00', close: '16:00' }])} disabled={hours.length >= 14}><FiPlus /> Add hours</Button>
            {!hours.length && PRESETS.map((p) => (
              <Button key={p.label} size="sm" variant="ghost" onClick={() => onChange('hours', [{ ...p.row }])}>{p.label}</Button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
