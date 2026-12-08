import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useOutletContext, useSearchParams } from 'react-router-dom'
import {
  FiBookOpen, FiActivity, FiCpu, FiFeather, FiPenTool, FiSun, FiHome, FiFileText, FiFile, FiImage,
  FiLink, FiExternalLink, FiList, FiClipboard, FiLayers, FiArrowRight, FiArrowLeft, FiLogIn, FiCalendar,
} from 'react-icons/fi'
import '../../styles/advanced/Syllabus.css'
import '../../styles/PageContent.css'
import '../../styles/components/SyllabusShared.css'
import { Icons } from '../../assets/icons'
import { Modal, Empty, Tabs, Loading, Pill, Button } from '../../components/admin/AdminKit'
import SignInGateModal from '../../components/SignInGateModal'
import SectionNav from '../../components/admin/SectionNav'
import LessonNotes from '../../components/syllabus/LessonNotes'
import TrackStudent from '../../components/syllabus/TrackStudent'
import TrackTeacher from '../../components/syllabus/TrackTeacher'
import useCurriculum, { getJSON } from '../../components/syllabus/useCurriculum'
import { KINDS, placeholderResources } from '../../components/syllabus/placeholders'
import { subjectHue } from '../../components/syllabus/syllabusMeta'

const SIDE_MENU = [
  { title: 'Home', to: '/', icon: Icons.home },
  { title: 'Gallery', to: '/gallery', icon: Icons.gallery },
  { title: 'Library', to: '/library', icon: Icons.library },
  { title: 'Page', to: '/page', icon: Icons.page },
  { title: 'Map', to: '/map', icon: Icons.map },
  { title: 'PTA Shop', to: '/pta-shop', icon: Icons.shopping },
  { title: 'About', to: '/about', icon: Icons.about },
  { title: 'Settings', to: '/settings', icon: Icons.settings },
]

const PROGRAM_LOOK = {
  'General Science': { icon: FiCpu, hue: 205 },
  'General Arts': { icon: FiFeather, hue: 280 },
  'Visual Arts': { icon: FiPenTool, hue: 330 },
  Agriculture: { icon: FiSun, hue: 110 },
  'Home Economics': { icon: FiHome, hue: 25 },
}
const PROGRAM_KEY = 'syllabusProgram'
const KIND_ICON = { material: FiLayers, outline: FiList, assignment: FiClipboard }

function readProfile() {
  try { return JSON.parse(localStorage.getItem('signedInProfile') || 'null') } catch { return null }
}

const fileIcon = (r) => {
  const name = `${r.fileName || ''} ${r.url || ''}`.toLowerCase()
  if (/\.(png|jpe?g|gif|webp)\b/.test(name)) return FiImage
  if (/\.(pdf|docx?|pptx?|xlsx?)\b/.test(name)) return FiFileText
  return r.url ? FiLink : FiFile
}
const fmtDate = (d) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

// ── Programmes ───────────────────────────────────────────────────────────────

function ProgramPicker({ programs, onPick }) {
  return (
    <div className="syl-programs">
      {programs.map((p) => {
        const look = PROGRAM_LOOK[p.name] || { icon: FiBookOpen, hue: 210 }
        return (
          <button key={p.name} type="button" className="syl-program" style={{ '--sv-hue': look.hue }} onClick={() => onPick(p.name)}>
            <span className="syl-program__icon" aria-hidden="true"><look.icon /></span>
            <strong>{p.name}</strong>
            <span className="syl-program__subjects">{p.electives.join(' · ')}</span>
            <span className="syl-program__foot">4 core + {p.electives.length} electives <FiArrowRight aria-hidden="true" /></span>
          </button>
        )
      })}
    </div>
  )
}

function SubjectCard({ subject, counts, core, onOpen }) {
  const c = counts || {}
  return (
    <button type="button" className="syl-subject" style={{ '--sv-hue': subjectHue(subject) }} onClick={() => onOpen(subject)}>
      <span className="syl-subject__mono" aria-hidden="true">{subject.replace(/^(Core|Elective) /, '').slice(0, 2)}</span>
      <span className="syl-subject__text">
        <strong>{subject}</strong>
        <small>{core ? 'Core subject' : 'Elective'}</small>
      </span>
      <span className="syl-subject__counts">
        {KINDS.map((k) => {
          const Icon = KIND_ICON[k.id]
          return <span key={k.id} title={k.label}><Icon aria-hidden="true" /> {c[k.id] || 0}</span>
        })}
      </span>
    </button>
  )
}

function ProgramView({ curriculum, program, setProgram, form, setForm, counts, onOpen }) {
  const p = curriculum.programs.find((x) => x.name === program)
  if (!p) return <ProgramPicker programs={curriculum.programs} onPick={setProgram} />
  const look = PROGRAM_LOOK[p.name] || {}
  return (
    <>
      <div className="syl-switch" role="tablist" aria-label="Programme">
        {curriculum.programs.map((x) => {
          const L = PROGRAM_LOOK[x.name] || { icon: FiBookOpen, hue: 210 }
          return (
            <button key={x.name} type="button" role="tab" aria-selected={x.name === program} className={`syl-switch__item${x.name === program ? ' is-active' : ''}`} style={{ '--sv-hue': L.hue }} onClick={() => setProgram(x.name)}>
              <L.icon aria-hidden="true" /> <span>{x.name}</span>
            </button>
          )
        })}
      </div>

      <div className="syl-forms" role="group" aria-label="Form">
        {['', ...curriculum.forms].map((f) => (
          <button key={f || 'all'} type="button" className={`syl-forms__item${form === f ? ' is-active' : ''}`} aria-pressed={form === f} onClick={() => setForm(f)}>
            {f || 'All forms'}
          </button>
        ))}
      </div>

      <section className="syl-section" style={{ '--sv-hue': look.hue }}>
        <h2>Core subjects</h2>
        <div className="syl-subjects">
          {curriculum.core.map((s) => <SubjectCard key={s} subject={s} core counts={counts[s]} onOpen={onOpen} />)}
        </div>
      </section>
      <section className="syl-section">
        <h2>Electives <small>each class takes {curriculum.electiveCount} of these {p.electives.length}</small></h2>
        <div className="syl-subjects">
          {p.electives.map((s) => <SubjectCard key={s} subject={s} counts={counts[s]} onOpen={onOpen} />)}
        </div>
      </section>
    </>
  )
}

// ── Subject dialog ───────────────────────────────────────────────────────────

function ResourceList({ items, kind, subject }) {
  const real = items.length > 0
  const list = real ? items : placeholderResources(subject, kind)
  return (
    <>
      {!real && <p className="syl-ph-note">Academics hasn't uploaded these yet. The entries below are placeholders.</p>}
      <ul className="syl-res">
        {list.map((r) => {
          const Icon = r.placeholder ? KIND_ICON[kind] : fileIcon(r)
          const body = (
            <>
              <span className="syl-res__icon" aria-hidden="true"><Icon /></span>
              <span className="syl-res__text">
                <strong>{r.title} {r.placeholder && <Pill>Placeholder</Pill>}</strong>
                {r.description && <span>{r.description}</span>}
                <small>
                  {[r.form || 'All forms', r.dueDate && `Due ${fmtDate(r.dueDate)}`, !r.placeholder && r.createdAt && `Added ${fmtDate(r.createdAt)}`].filter(Boolean).join(' · ')}
                </small>
              </span>
              {r.url && <FiExternalLink className="syl-res__go" aria-hidden="true" />}
            </>
          )
          return (
            <li key={r._id}>
              {r.url
                ? <a className="syl-res__item" href={r.url} target="_blank" rel="noreferrer">{body}</a>
                : <div className={`syl-res__item${r.placeholder ? ' is-placeholder' : ''}`}>{body}</div>}
            </li>
          )
        })}
      </ul>
    </>
  )
}

function SubjectModal({ subject, program, form, onClose }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [tab, setTab] = useState('material')

  useEffect(() => {
    let live = true
    const q = new URLSearchParams({ name: subject })
    if (program) q.set('program', program)
    if (form) q.set('form', form)
    getJSON(`/api/syllabus/subject?${q}`).then((d) => live && setData(d)).catch((e) => live && setError(e.message))
    return () => { live = false }
  }, [subject, program, form])

  const forms = form ? [form] : ['SHS 1', 'SHS 2', 'SHS 3']

  return (
    <Modal title={subject} subtitle={[program, form || 'All forms'].filter(Boolean).join(' · ')} width={760} onClose={onClose}>
      <div className="syl-modal" style={{ '--sv-hue': subjectHue(subject) }}>
        <Tabs
          tabs={[
            ...KINDS.map((k) => ({ id: k.id, label: k.label, icon: KIND_ICON[k.id], ...(data?.resources[k.id]?.length ? { count: data.resources[k.id].length } : {}) })),
            { id: 'topics', label: 'Topics', icon: FiBookOpen },
            { id: 'notes', label: 'Lesson notes', icon: FiFileText, ...(data?.notes?.length ? { count: data.notes.length } : {}) },
          ]}
          value={tab}
          onChange={setTab}
        />
        {error ? <Empty text={error} /> : !data ? <Loading count={3} /> : (
          <>
            {KINDS.some((k) => k.id === tab) && <ResourceList key={tab} items={data.resources[tab] || []} kind={tab} subject={subject} />}
            {tab === 'topics' && (
              <div className="syl-topic-forms">
                {forms.map((f) => (
                  <section key={f}>
                    <h3>{f}</h3>
                    {data.topics[f]?.length
                      ? <ol className="syl-topic-list">{data.topics[f].map((t) => <li key={t._id}>{t.title}</li>)}</ol>
                      : <p className="sv-empty">No topics added yet.</p>}
                  </section>
                ))}
              </div>
            )}
            {tab === 'notes' && <LessonNotes notes={data.notes} />}
          </>
        )}
      </div>
    </Modal>
  )
}

// ── Track Completion ─────────────────────────────────────────────────────────

function TrackView({ profile }) {
  const [gate, setGate] = useState(false)
  if (profile?.token && profile.role === 'student') return <TrackStudent />
  if (profile?.token && ['teacher', 'hod', 'hod_assistant'].includes(profile.role)) return <TrackTeacher />
  return (
    <>
      <div className="syl-track-guest">
        <span className="syl-track-guest__icon" aria-hidden="true"><FiActivity /></span>
        <strong>Sign in to track completion</strong>
        <p>Students see how far their teachers have got through each of their subjects. Teachers tick off topics for each class they teach.</p>
        <Button onClick={() => setGate(true)}><FiLogIn /> Sign in</Button>
      </div>
      {gate && <SignInGateModal action="track" onClose={() => setGate(false)} />}
    </>
  )
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default function Syllabus() {
  const { setSideMenu, setSearchConfig, setNotchText } = useOutletContext()
  const [params, setParams] = useSearchParams()
  const [profile] = useState(readProfile)
  const { curriculum, error } = useCurriculum()
  const [counts, setCounts] = useState({})
  const [form, setForm] = useState('')

  const view = params.get('view') === 'track' ? 'track' : 'programs'
  const subject = params.get('subject')
  const program = params.get('program') || ''

  const update = useCallback((changes) => {
    setParams((p) => {
      const next = new URLSearchParams(p)
      for (const [k, v] of Object.entries(changes)) { if (v) next.set(k, v); else next.delete(k) }
      return next
    }, { replace: true })
  }, [setParams])

  const setProgram = (p) => { update({ program: p }); try { localStorage.setItem(PROGRAM_KEY, p) } catch { /* private mode */ } }

  // Start on the last programme viewed (or a student's own).
  useEffect(() => {
    if (program || !curriculum) return
    let last = null
    try { last = localStorage.getItem(PROGRAM_KEY) } catch { /* private mode */ }
    const guess = last || profile?.program
    if (guess && curriculum.programs.some((p) => p.name === guess)) update({ program: guess })
  }, [curriculum]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    getJSON('/api/syllabus/overview').then((d) => setCounts(d.counts || {})).catch(() => {})
  }, [])

  useEffect(() => {
    setNotchText('Syllabus')
    setSideMenu(SIDE_MENU)
    setSearchConfig({ visible: false })
  }, [setNotchText, setSideMenu, setSearchConfig])

  const programName = useMemo(() => (curriculum?.programs.some((p) => p.name === program) ? program : ''), [curriculum, program])

  return (
    <div className="page-container syl-page">
      <h1 className="ak-sr-only">Syllabus</h1>

      <div className="syl-bar">
        <span className="syl-bar__spacer" />
        {view === 'programs' && programName && (
          <Button variant="ghost" size="sm" onClick={() => update({ program: '' })}><FiArrowLeft /> All programmes</Button>
        )}
        {curriculum && <span className="syl-term"><FiCalendar aria-hidden="true" /> {curriculum.academicYear}</span>}
      </div>

      {error ? <Empty text={error} /> : !curriculum ? <Loading variant="cards" count={5} /> : view === 'track' ? (
        <TrackView profile={profile} />
      ) : (
        <ProgramView
          curriculum={curriculum}
          program={programName}
          setProgram={setProgram}
          form={form}
          setForm={setForm}
          counts={counts}
          onOpen={(s) => update({ subject: s })}
        />
      )}

      {subject && curriculum && view === 'programs' && (
        <SubjectModal subject={subject} program={programName} form={form} onClose={() => update({ subject: '' })} />
      )}

      {/* Programmes ⇄ Track Completion, same drop-up switcher as the admin portals */}
      <SectionNav
        tabs={[{ id: 'programs', label: 'Programmes', icon: FiBookOpen }, { id: 'track', label: 'Track Completion', icon: FiActivity }]}
        value={view}
        onChange={(v) => update({ view: v === 'track' ? 'track' : '', subject: '' })}
        title="Syllabus"
      />
    </div>
  )
}
