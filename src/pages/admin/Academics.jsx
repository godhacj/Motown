import React, { useEffect, useState } from 'react'
import { FiBarChart2, FiBookOpen, FiActivity, FiFileText, FiFlag } from 'react-icons/fi'
import { useAdminPortal } from '../../hooks/useAdminPortal'
import usePortalTabs from '../../hooks/usePortalTabs'
import { useAdminAuth } from '../../contexts/AdminAuthContext'
import { Notice, Stats, DataTable, TabPanel, Loading } from '../../components/admin/AdminKit'
import { useNotice } from '../../components/admin/adminUtils'
import SubjectsAdmin from './academics/SubjectsAdmin'
import CompletionMonitor from './academics/CompletionMonitor'
import SyllabusNotes from './academics/SyllabusNotes'
import '../../styles/admin/Academics.css'
import '../../styles/PageContent.css'
import SectionNav from '../../components/admin/SectionNav'
import ReportsDesk from '../../components/admin/ReportsDesk'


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
  const [notice, notify, clearNotice] = useNotice()

  const [tab, , direction, sectionNav] = usePortalTabs('adminAcademicsTab', [
    { id: 'overview', label: 'Overview', icon: FiBarChart2 },
    { id: 'subjects', label: 'Subjects', icon: FiBookOpen },
    { id: 'completion', label: 'Completion', icon: FiActivity },
    { id: 'notes', label: 'Lesson notes', icon: FiFileText },
    { id: 'reports', label: 'Reports', icon: FiFlag },
  ])

  if (!session) return null

  return (
    <div className="page-container">
      <h1 className="ak-sr-only">Academics</h1>
      <Notice notice={notice} onClose={clearNotice} />
      <TabPanel key={tab} direction={direction}>
        {tab === 'overview' && <Overview notify={notify} />}
        {tab === 'subjects' && <SubjectsAdmin notify={notify} />}
        {tab === 'completion' && <CompletionMonitor notify={notify} />}
        {tab === 'notes' && <SyllabusNotes notify={notify} />}
        {tab === 'reports' && <ReportsDesk notify={notify} portal={session.portal} />}
      </TabPanel>
      <SectionNav {...sectionNav} />
    </div>
  )
}
