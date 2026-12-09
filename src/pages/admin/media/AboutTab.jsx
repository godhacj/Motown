import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  FiArrowUp, FiArrowDown, FiTrash2, FiPlus, FiExternalLink, FiMusic, FiUploadCloud, FiX, FiInfo,
  FiImage, FiBarChart2, FiMessageSquare, FiTarget, FiClock, FiUsers, FiHome, FiPhone, FiHelpCircle, FiEye, FiEyeOff } from 'react-icons/fi'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Button, Field, FormGrid, ImageUpload, Toggle, Pill, Loading } from '../../../components/admin/AdminKit'
import { mediaUrl } from '../../../components/admin/adminUtils'
import uploadMedia from '../../../components/uploadMedia'
import FALLBACK from '../../../data/aboutContent'
import '../../../styles/admin/AboutTab.css'
import { SECTION_BY_KEY, sectionOrder, hasContent, VALUE_ICONS } from '../../core/about/aboutSections'

const ICON_OF = {
  hero: FiImage, figures: FiBarChart2, welcome: FiMessageSquare, mission: FiTarget, history: FiClock,
  leadership: FiUsers, houses: FiHome, anthem: FiMusic, contact: FiPhone, faqs: FiHelpCircle,
}
const SOCIALS = [['facebook', 'Facebook'], ['instagram', 'Instagram'], ['twitter', 'X (Twitter)'], ['youtube', 'YouTube'], ['linkedin', 'LinkedIn'], ['tiktok', 'TikTok']]
const LIMITS = { stats: 6, leadership: 40, values: 12, history: 60, houses: 40, serviceContacts: 20, faqs: 80 }

const s = (v) => (v == null ? '' : String(v))
const rows = (list, shape) => (Array.isArray(list) ? list : []).map((r) => Object.fromEntries(Object.keys(shape).map((k) => [k, s(r?.[k] ?? shape[k])])))

const SHAPES = {
  stats: { value: '', label: '' },
  leadership: { name: '', role: '', photo: '' },
  values: { icon: 'star', title: '', text: '' },
  history: { year: '', title: '', text: '', image: '' },
  houses: { name: '', color: '#64748b', motto: '', houseMaster: '' },
  serviceContacts: { service: '', phone: '', email: '', hours: '' },
  faqs: { category: '', question: '', answer: '' },
}

/** Saved profile (or the built-in text) → the editor's form shape. */
function toForm(p) {
  const w = p.welcome || {}
  return {
    schoolName: s(p.schoolName), type: s(p.type), founded: s(p.founded), location: s(p.location),
    motto: s(p.motto), mottoMeaning: s(p.mottoMeaning), tagline: s(p.tagline), intro: s(p.intro),
    logo: s(p.logo), coverImage: s(p.coverImage),
    welcome: { title: s(w.title), message: s(w.message), name: s(w.name), role: s(w.role), photo: s(w.photo) },
    headmaster: s(p.headmaster),
    mission: s(p.mission), vision: s(p.vision),
    anthemTitle: s(p.anthemTitle), anthem: (Array.isArray(p.anthem) ? p.anthem : []).join('\n'),
    anthemAudio: s(p.anthemAudio), anthemCredits: s(p.anthemCredits),
    poBox: s(p.poBox), phone: s(p.phone), email: s(p.email), website: s(p.website),
    visitingHours: s(p.visitingHours), mapPlace: s(p.mapPlace),
    socialMedia: Object.fromEntries(SOCIALS.map(([k]) => [k, s(p.socialMedia?.[k])])),
    ...Object.fromEntries(Object.entries(SHAPES).map(([k, shape]) => [k, rows(p[k], shape)])),
    sections: sectionOrder(p.sections),
  }
}

/** Form → request body: rows left completely blank are dropped. */
function toBody(f) {
  const body = { ...f, anthem: f.anthem.replace(/\s+$/, '').split('\n'), headmaster: f.welcome.name || f.headmaster }
  for (const k of Object.keys(SHAPES)) {
    body[k] = f[k].filter((r) => Object.entries(r).some(([key, v]) => key !== 'color' && key !== 'icon' && v.trim()))
  }
  return body
}

/** Which editor a server error is about, so the admin lands on the field. */
const ERROR_SECTION = [
  [/^Figure/, 'figures'], [/^Leader/, 'leadership'], [/^(Value|Mission|Vision)/, 'mission'], [/^Milestone/, 'history'],
  [/^House/, 'houses'], [/^Anthem/, 'anthem'], [/^Question/, 'faqs'], [/^(Welcome|Head's)/, 'welcome'],
  [/^(Office|Address|Phone|Email|Website|Visiting|Map place|\w+ link)/, 'contact'],
]
const sectionForError = (msg = '') => ERROR_SECTION.find(([re]) => re.test(msg))?.[1] || 'hero'

/** The form as the public page would read it (to tell which sections are empty). */
const asPage = (f) => ({ ...f, anthem: f.anthem.split('\n') })

// ── Generic repeating-row editor ──────────────────────────────────────────
function ListEditor({ items, onChange, make, max, addLabel, empty, title, children }) {
  const update = (i, patch) => onChange(items.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const move = (i, d) => {
    const next = [...items]
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    onChange(next)
  }
  return (
    <div className="ak-about-list">
      {items.length === 0 && <p className="ak-muted">{empty}</p>}
      {items.map((item, i) => (
        <div key={i} className="ak-about-row">
          <div className="ak-about-row__head">
            <span className="ak-about-row__n">{i + 1}</span>
            <strong>{title(item) || <em>Untitled</em>}</strong>
            <div className="ak-about-row__tools">
              <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up" title="Move up"><FiArrowUp /></button>
              <button type="button" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label="Move down" title="Move down"><FiArrowDown /></button>
              <button type="button" className="is-danger" onClick={() => onChange(items.filter((_, j) => j !== i))} aria-label="Remove" title="Remove"><FiTrash2 /></button>
            </div>
          </div>
          <div className="ak-about-row__body">{children(item, (patch) => update(i, patch), i)}</div>
        </div>
      ))}
      {items.length < max ? (
        <Button variant="ghost" onClick={() => onChange([...items, make()])}><FiPlus aria-hidden="true" /> {addLabel}</Button>
      ) : (
        <p className="ak-muted">That's the most this section can hold ({max}).</p>
      )}
    </div>
  )
}

// ── Anthem recording (audio upload) ───────────────────────────────────────
function AudioUpload({ value, onChange, onError }) {
  const { authHeader } = useAdminAuth()
  const [busy, setBusy] = useState(false)
  const ref = useRef()
  const pick = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    try { onChange((await uploadMedia(file, 'about-audio', { headers: authHeader })).url) }
    catch (err) { onError(err.message) }
    finally { setBusy(false) }
  }
  return (
    <div className="ak-field is-wide">
      <span>Recording (optional)</span>
      <div className="ak-about-audio">
        {value
          ? <audio controls preload="none" src={mediaUrl(value)} />
          : <p className="ak-muted">No recording yet. Visitors will see the words only.</p>}
        <div className="ak-about-audio__btns">
          <Button variant="ghost" size="sm" onClick={() => ref.current?.click()} disabled={busy}>
            <FiUploadCloud aria-hidden="true" /> {busy ? 'Uploading…' : value ? 'Replace' : 'Upload audio'}
          </Button>
          {value && <Button variant="danger-ghost" size="sm" onClick={() => onChange('')}><FiX aria-hidden="true" /> Remove</Button>}
        </div>
      </div>
      <small>mp3, m4a, ogg or wav.</small>
      <input ref={ref} type="file" accept="audio/*" hidden onChange={pick} />
    </div>
  )
}

// ── Tab ───────────────────────────────────────────────────────────────────
export default function AboutTab({ notify }) {
  const { apiFetch } = useAdminAuth()
  const [form, setForm] = useState(null)
  const [baseline, setBaseline] = useState('')
  const [live, setLive] = useState(false)
  const [meta, setMeta] = useState(null)
  const [places, setPlaces] = useState([])
  const [editing, setEditing] = useState('hero')
  const [saving, setSaving] = useState(false)
  const editorRef = useRef(null)

  const adopt = useCallback((profile) => {
    const f = toForm(profile || FALLBACK)
    setForm(f)
    setBaseline(JSON.stringify(f))
    setLive(!!profile)
    setMeta(profile ? { updatedAt: profile.updatedAt, updatedBy: profile.updatedBy } : null)
  }, [])

  useEffect(() => {
    apiFetch('/api/admin/media/about')
      .then((d) => adopt(d.profile))
      .catch((e) => { notify('error', e.message); adopt(null) })
    apiFetch('/api/admin/media/map')
      .then((d) => setPlaces((d.items || []).filter((p) => p.isActive !== false).map((p) => p.name).sort()))
      .catch(() => {})
  }, [apiFetch, notify, adopt])

  const dirty = !!form && JSON.stringify(form) !== baseline

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (!dirty) return
    const warn = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const page = useMemo(() => (form ? asPage(form) : null), [form])
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v?.target ? v.target.value : v }))
  const setIn = (k, sub) => (v) => setForm((f) => ({ ...f, [k]: { ...f[k], [sub]: v?.target ? v.target.value : v } }))
  const onError = (m) => notify('error', m)

  const moveSection = (i, d) => setForm((f) => {
    const next = [...f.sections]
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    return { ...f, sections: next }
  })
  const showSection = (key, visible) => setForm((f) => ({ ...f, sections: f.sections.map((x) => (x.key === key ? { ...x, visible } : x)) }))

  const open = (key) => {
    setEditing(key)
    if (window.matchMedia('(max-width: 900px)').matches) setTimeout(() => editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30)
  }

  const save = async () => {
    if (!form.schoolName.trim()) { setEditing('hero'); return notify('error', 'The school name is required') }
    setSaving(true)
    try {
      const { profile } = await apiFetch('/api/admin/media/about', { method: 'PUT', body: JSON.stringify(toBody(form)) })
      adopt(profile)
      notify('success', 'About page saved — visitors see it now')
    } catch (e) {
      notify('error', e.message)
      if (/required|must|Up to/.test(e.message)) setEditing(sectionForError(e.message))
    } finally {
      setSaving(false)
    }
  }

  if (!form) return <Loading variant="rows" count={6} />

  const text = (k, label, props = {}) => <Field label={label} wide={props.wide} hint={props.hint}><input className="ak-input" value={form[k]} onChange={set(k)} maxLength={props.max} placeholder={props.placeholder} type={props.type} /></Field>
  const area = (k, label, props = {}) => <Field label={label} wide hint={props.hint}><textarea value={form[k]} onChange={set(k)} rows={props.rows || 4} maxLength={props.max} placeholder={props.placeholder} /></Field>
  const cell = (item, upd, k, label, props = {}) => (
    <Field label={label} wide={props.wide}>
      {props.area
        ? <textarea value={item[k]} onChange={(e) => upd({ [k]: e.target.value })} rows={props.rows || 3} maxLength={props.max} />
        : <input className="ak-input" value={item[k]} onChange={(e) => upd({ [k]: e.target.value })} maxLength={props.max} placeholder={props.placeholder} list={props.list} type={props.type} />}
    </Field>
  )
  const list = (k, props) => <ListEditor items={form[k]} onChange={set(k)} make={() => ({ ...SHAPES[k] })} max={LIMITS[k]} {...props} />

  const editors = {
    hero: (
      <FormGrid>
        {text('schoolName', 'School name', { wide: true, max: 120 })}
        {text('type', 'Type of school', { max: 80, placeholder: 'e.g. Public Boarding / Day' })}
        {text('founded', 'Founded (year)', { type: 'number' })}
        {text('location', 'Location', { max: 120 })}
        {text('motto', 'Motto', { max: 120 })}
        {text('mottoMeaning', 'What the motto means', { max: 200 })}
        {text('tagline', 'Tagline', { max: 160, placeholder: 'A short line under the motto' })}
        {area('intro', 'Introduction', { max: 1500, hint: 'Shown just under the banner.', rows: 4 })}
        <ImageUpload label="Crest / logo" value={form.logo} onChange={set('logo')} folder="about" onError={onError} aspect="1 / 1" />
        <ImageUpload label="Banner photo (empty = the administration block)" value={form.coverImage} onChange={set('coverImage')} folder="about" onError={onError} aspect="16 / 7" />
      </FormGrid>
    ),
    figures: list('stats', {
      addLabel: 'Add a figure', empty: 'No figures yet — e.g. "1924 · Founded", "2,000+ · Students".',
      title: (r) => [r.value, r.label].filter(Boolean).join(' · '),
      children: (r, upd) => <FormGrid>{cell(r, upd, 'value', 'Figure', { max: 20, placeholder: '2,000+' })}{cell(r, upd, 'label', 'Label', { max: 40, placeholder: 'Students' })}</FormGrid>,
    }),
    welcome: (
      <FormGrid>
        <Field label="Heading" wide><input className="ak-input" value={form.welcome.title} onChange={setIn('welcome', 'title')} maxLength={120} placeholder="A word from the head" /></Field>
        <Field label="Name"><input className="ak-input" value={form.welcome.name} onChange={setIn('welcome', 'name')} maxLength={120} /></Field>
        <Field label="Role"><input className="ak-input" value={form.welcome.role} onChange={setIn('welcome', 'role')} maxLength={120} placeholder="Headmaster" /></Field>
        <Field label="Message" wide hint="Leave a blank line between paragraphs. Long messages get a “Read the full message” button.">
          <textarea value={form.welcome.message} onChange={setIn('welcome', 'message')} rows={9} maxLength={5000} />
        </Field>
        <ImageUpload label="Photo" value={form.welcome.photo} onChange={setIn('welcome', 'photo')} folder="about" onError={onError} aspect="4 / 5" />
      </FormGrid>
    ),
    leadership: list('leadership', {
      addLabel: 'Add a person', empty: 'No one listed yet.',
      title: (r) => [r.name, r.role].filter(Boolean).join(' — '),
      children: (r, upd) => (
        <FormGrid>
          {cell(r, upd, 'name', 'Name', { max: 120 })}
          {cell(r, upd, 'role', 'Role', { max: 120, placeholder: 'Assistant Head, Academic' })}
          <ImageUpload label="Photo" value={r.photo} onChange={(v) => upd({ photo: v })} folder="about" onError={onError} aspect="1 / 1" />
        </FormGrid>
      ),
    }),
    mission: (
      <div className="ak-about-stack">
        <FormGrid>
          {area('mission', 'Mission', { max: 1500, rows: 4 })}
          {area('vision', 'Vision', { max: 1500, rows: 4 })}
        </FormGrid>
        <h3 className="ak-about-sub">Core values</h3>
        {list('values', {
          addLabel: 'Add a value', empty: 'No values yet.',
          title: (r) => r.title,
          children: (r, upd) => (
            <FormGrid>
              {cell(r, upd, 'title', 'Value', { max: 60 })}
              <Field label="Icon">
                <div className="ak-about-icons" role="radiogroup" aria-label="Icon">
                  {Object.keys(VALUE_ICONS).map((k) => {
                    const Icon = VALUE_ICONS[k]
                    return (
                      <button key={k} type="button" role="radio" aria-checked={r.icon === k} aria-label={k} title={k}
                        className={r.icon === k ? 'is-on' : ''} onClick={() => upd({ icon: k })}><Icon /></button>
                    )
                  })}
                </div>
              </Field>
              {cell(r, upd, 'text', 'Short description', { wide: true, area: true, rows: 2, max: 400 })}
            </FormGrid>
          ),
        })}
      </div>
    ),
    history: list('history', {
      addLabel: 'Add a milestone', empty: 'No milestones yet.',
      title: (r) => [r.year, r.title].filter(Boolean).join(' — '),
      children: (r, upd) => (
        <FormGrid>
          {cell(r, upd, 'year', 'Year', { max: 12, placeholder: '1927' })}
          {cell(r, upd, 'title', 'Title', { max: 150 })}
          {cell(r, upd, 'text', 'What happened', { wide: true, area: true, max: 1000 })}
          <ImageUpload label="Photo (optional)" value={r.image} onChange={(v) => upd({ image: v })} folder="about" onError={onError} />
        </FormGrid>
      ),
    }),
    houses: list('houses', {
      addLabel: 'Add a house', empty: 'No houses yet.',
      title: (r) => r.name,
      children: (r, upd) => (
        <FormGrid>
          {cell(r, upd, 'name', 'Name', { max: 60 })}
          <Field label="Colour">
            <span className="ak-about-color">
              <input type="color" value={/^#[0-9a-f]{6}$/i.test(r.color) ? r.color : '#64748b'} onChange={(e) => upd({ color: e.target.value })} aria-label="House colour" />
              <code>{r.color}</code>
            </span>
          </Field>
          {cell(r, upd, 'motto', 'Motto', { max: 120 })}
          {cell(r, upd, 'houseMaster', 'House master', { max: 120 })}
        </FormGrid>
      ),
    }),
    anthem: (
      <FormGrid>
        {text('anthemTitle', 'Title', { wide: true, max: 120 })}
        {area('anthem', 'Words', { rows: 12, hint: 'One line per line of the song; leave a blank line between verses.' })}
        <AudioUpload value={form.anthemAudio} onChange={set('anthemAudio')} onError={onError} />
        {text('anthemCredits', 'Credits', { wide: true, max: 200, placeholder: 'Words and music by …' })}
      </FormGrid>
    ),
    contact: (
      <div className="ak-about-stack">
        <FormGrid>
          {text('poBox', 'Postal address', { wide: true, max: 200 })}
          {text('phone', 'Phone', { max: 40, type: 'tel' })}
          {text('email', 'Email', { max: 120, type: 'email' })}
          {text('website', 'Website', { max: 200, placeholder: 'www.example.edu.gh' })}
          {text('visitingHours', 'Visiting hours', { max: 200, placeholder: 'Sundays, 2pm – 5pm' })}
          <Field label="Place on the campus map" hint="“See it on the campus map” opens this place.">
            <select value={form.mapPlace} onChange={set('mapPlace')}>
              <option value="">The whole map</option>
              {form.mapPlace && !places.includes(form.mapPlace) && <option value={form.mapPlace}>{form.mapPlace}</option>}
              {places.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </Field>
        </FormGrid>
        <h3 className="ak-about-sub">Social media</h3>
        <FormGrid>
          {SOCIALS.map(([k, label]) => (
            <Field key={k} label={label}><input className="ak-input" value={form.socialMedia[k]} onChange={setIn('socialMedia', k)} placeholder="https://…" maxLength={300} /></Field>
          ))}
        </FormGrid>
        <h3 className="ak-about-sub">Offices</h3>
        {list('serviceContacts', {
          addLabel: 'Add an office', empty: 'No offices listed.',
          title: (r) => r.service,
          children: (r, upd) => (
            <FormGrid>
              {cell(r, upd, 'service', 'Office', { max: 80, placeholder: 'Admissions' })}
              {cell(r, upd, 'phone', 'Phone', { max: 40, type: 'tel' })}
              {cell(r, upd, 'email', 'Email', { max: 120, type: 'email' })}
              {cell(r, upd, 'hours', 'Hours', { max: 120 })}
            </FormGrid>
          ),
        })}
      </div>
    ),
    faqs: (
      <>
        <datalist id="ak-about-topics">{[...new Set(form.faqs.map((f) => f.category).filter(Boolean))].map((c) => <option key={c} value={c} />)}</datalist>
        {list('faqs', {
          addLabel: 'Add a question', empty: 'No questions yet.',
          title: (r) => r.question,
          children: (r, upd) => (
            <FormGrid>
              {cell(r, upd, 'question', 'Question', { wide: true, max: 300 })}
              {cell(r, upd, 'category', 'Topic', { max: 40, list: 'ak-about-topics', placeholder: 'Admissions' })}
              {cell(r, upd, 'answer', 'Answer', { wide: true, area: true, rows: 4, max: 3000 })}
            </FormGrid>
          ),
        })}
      </>
    ),
  }

  const current = editing === 'hero' ? { label: 'Banner & introduction' } : SECTION_BY_KEY[editing]
  const CurrentIcon = ICON_OF[editing]

  return (
    <div className="ak-about">
      <section className="ak-panel ak-about-intro">
        <div>
          <h2>About page</h2>
          <p className="ak-muted">
            {live
              ? <>Last saved{meta?.updatedAt ? ` ${new Date(meta.updatedAt).toLocaleString()}` : ''}{meta?.updatedBy ? ` by ${meta.updatedBy}` : ''}.</>
              : <>Visitors are seeing the built-in text. Edit it below and save to make it yours.</>}
          </p>
        </div>
        <a className="ak-btn is-ghost" href="/about" target="_blank" rel="noopener noreferrer"><FiExternalLink aria-hidden="true" /> View page</a>
      </section>

      <div className="ak-about-layout">
        <nav className="ak-panel ak-about-nav" aria-label="About page sections">
          <button type="button" className={`ak-about-nav__item${editing === 'hero' ? ' is-on' : ''}`} onClick={() => open('hero')}>
            <FiImage aria-hidden="true" /><span>Banner & introduction</span>
          </button>
          <p className="ak-about-nav__label">Sections, in page order</p>
          {form.sections.map((sec, i) => {
            const Icon = ICON_OF[sec.key]
            const empty = !hasContent(sec.key, page)
            return (
              <div key={sec.key} className={`ak-about-nav__row${editing === sec.key ? ' is-on' : ''}${sec.visible ? '' : ' is-hidden'}`}>
                <button type="button" className="ak-about-nav__item" onClick={() => open(sec.key)}>
                  <Icon aria-hidden="true" />
                  <span>{SECTION_BY_KEY[sec.key].label}</span>
                  {!sec.visible ? <Pill tone="neutral">Hidden</Pill> : empty ? <Pill tone="warning">Empty</Pill> : null}
                </button>
                <div className="ak-about-nav__tools">
                  <button type="button" onClick={() => showSection(sec.key, !sec.visible)} aria-label={sec.visible ? `Hide ${SECTION_BY_KEY[sec.key].label}` : `Show ${SECTION_BY_KEY[sec.key].label}`} title={sec.visible ? 'Hide on the page' : 'Show on the page'}>
                    {sec.visible ? <FiEye /> : <FiEyeOff />}
                  </button>
                  <button type="button" onClick={() => moveSection(i, -1)} disabled={i === 0} aria-label="Move up" title="Move up"><FiArrowUp /></button>
                  <button type="button" onClick={() => moveSection(i, 1)} disabled={i === form.sections.length - 1} aria-label="Move down" title="Move down"><FiArrowDown /></button>
                </div>
              </div>
            )
          })}
        </nav>

        <section className="ak-panel ak-about-editor" ref={editorRef} aria-labelledby="ak-about-editor-title">
          <header className="ak-about-editor__head">
            <span className="ak-about-editor__icon"><CurrentIcon aria-hidden="true" /></span>
            <div>
              <h2 id="ak-about-editor-title">{current.label}</h2>
              {editing !== 'hero' && (
                <Toggle
                  checked={form.sections.find((x) => x.key === editing)?.visible}
                  onChange={(v) => showSection(editing, v)}
                  label="Show on the page"
                />
              )}
            </div>
          </header>
          {editing !== 'hero' && !hasContent(editing, page) && (
            <p className="ak-about-hint"><FiInfo aria-hidden="true" /> This section is empty, so visitors won't see it until you add something.</p>
          )}
          {editors[editing]}
        </section>
      </div>

      <div className={`ak-about-savebar${dirty ? ' is-dirty' : ''}`} role="region" aria-label="Save changes">
        <span>{dirty ? 'You have unsaved changes' : live ? 'All changes saved' : 'Showing the built-in text'}</span>
        <div>
          <Button variant="ghost" onClick={() => setForm(JSON.parse(baseline))} disabled={!dirty || saving}>Discard</Button>
          <Button onClick={save} disabled={saving || (!dirty && live)}>{saving ? 'Saving…' : live ? 'Save changes' : 'Save & publish'}</Button>
        </div>
      </div>
    </div>
  )
}

