import React, { useCallback, useEffect, useState } from 'react'
import { FiBarChart2, FiBookOpen, FiGrid, FiCalendar, FiFileText } from 'react-icons/fi'
import { useAdminPortal } from '../../hooks/useAdminPortal'
import usePortalTabs from '../../hooks/usePortalTabs'
import { useAdminAuth } from '../../contexts/AdminAuthContext'
import { Notice, Stats, DataTable, TabPanel, Loading } from '../../components/admin/AdminKit'
import { useNotice } from '../../components/admin/adminUtils'
import SyllabusManager from './academics/SyllabusManager'
import SyllabusCoverage from './academics/SyllabusCoverage'
import TermDates from './academics/TermDates'
import SyllabusNotes from './academics/SyllabusNotes'
import '../../styles/admin/Academics.css'
import '../../styles/PageContent.css'
import SectionNav from '../../components/admin/SectionNav'


function Overview({ notify }) {
  const { apiFetch } = useAdminAuth()
  const [overview, setOverview] = useState(null)
  const [assessments, setAssessments] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    Promise.all([apiFetch('/api/admin/academics/overview'), apiFetch('/api/admin/academics/assessments')])
      .then(([ov, a]) => { setOverview(ov); setAssessments(a.assessments || []) })
      .catch((err) => notify('error', err.message))
      .finally(() => setLoading(false))
  }, [apiFetch, notify])

  const columns = [
    { key: 'academicYear', label: 'Year' },
    { key: 'form', label: 'Form' },
    { key: 'term', label: 'Term' },
    { key: 'subjects', label: 'Subjects', render: (a) => a.subjects?.length ?? 0 },
    { key: 'overallGrade', label: 'Overall grade', render: (a) => a.overallGrade || '—' },
    { key: 'classPosition', label: 'Position', render: (a) => a.classPosition || '—' },
  ]

  return (
    <>
      <Stats items={[
        { label: 'Classes', value: overview?.classes ?? '—' },
        { label: 'Subjects', value: overview?.subjects ?? '—' },
        { label: 'Active teachers', value: overview?.activeTeachers ?? '—' },
        { label: 'Assessment records', value: assessments.length },
      ]} />
      <section className="ak-panel">
        <h2>Recent assessments</h2>
        {loading ? <Loading /> : <DataTable columns={columns} rows={assessments.slice(0, 50)} empty="No assessment records" />}
      </section>
    </>
  )
}

export default function Academics() {
  const session = useAdminPortal('Academics', null)
  const [pending, setPending] = useState()
  const [notice, notify, clearNotice] = useNotice()
  const { apiFetch } = useAdminAuth()

  const onPending = useCallback((n) => setPending(n), [])
  // Coverage → Syllabi jumps: { kind: 'new', prefill } | { kind: 'open', id }
  const [intent, setIntent] = useState(null)
  const clearIntent = useCallback(() => setIntent(null), [])

  // Badge count on the Syllabus tab even before it's opened.
  useEffect(() => {
    if (!session) return
    apiFetch('/api/admin/academics/syllabus?view=pending').then((d) => setPending(d.pending ?? d.count)).catch(() => {})
  }, [session, apiFetch])

  const [tab, setTab, direction, sectionNav] = usePortalTabs('adminAcademicsTab', [
    { id: 'overview', label: 'Overview', icon: FiBarChart2 },
    { id: 'syllabus', label: 'Syllabi', icon: FiBookOpen, badge: pending || 0 },
    { id: 'coverage', label: 'Coverage', icon: FiGrid },
    { id: 'notes', label: 'Lesson notes', icon: FiFileText },
    { id: 'terms', label: 'Term dates', icon: FiCalendar },
  ])
  const jump = (next) => { setIntent(next); setTab('syllabus') }
  // Syllabi → "Lesson notes" narrows the notes list to that syllabus.
  const [notesFor, setNotesFor] = useState(null)
  const showNotes = useCallback((s) => { setNotesFor(s); setTab('notes') }, [setTab])
  const clearNotesFor = useCallback(() => setNotesFor(null), [])

  if (!session) return null

  return (
    <div className="page-container">
      <h1 className="ak-sr-only">Academics</h1>
      <Notice notice={notice} onClose={clearNotice} />
      <TabPanel key={tab} direction={direction}>
        {tab === 'overview' && <Overview notify={notify} />}
        {tab === 'syllabus' && <SyllabusManager notify={notify} onPending={onPending} intent={intent} onIntentDone={clearIntent} onShowNotes={showNotes} />}
        {tab === 'coverage' && (
          <SyllabusCoverage
            notify={notify}
            onOpen={(id) => jump({ kind: 'open', id })}
            onNew={(prefill) => jump({ kind: 'new', prefill })}
            onGoTermDates={() => setTab('terms')}
          />
        )}
        {tab === 'notes' && <SyllabusNotes notify={notify} syllabus={notesFor} onClearSyllabus={clearNotesFor} />}
        {tab === 'terms' && <TermDates notify={notify} />}
      </TabPanel>
      <SectionNav {...sectionNav} />
    </div>
  )
}
