import React, { useEffect, useState } from 'react'
import { FiUsers, FiInbox, FiKey } from 'react-icons/fi'
import { Pill } from '../../../components/admin/AdminKit'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import usePortalTabs from '../../../hooks/usePortalTabs'
import DataDirectory from './DataDirectory'
import Applications from './Applications'
import Placements from './Placements'
import '../../../styles/admin/Data/Student-data.css'

const PROGRAMS = ['General Science', 'General Arts', 'Home Economics', 'Visual Arts', 'Agriculture']
const FORMS = ['SHS 1', 'SHS 2', 'SHS 3']
const STATUS = ['Active', 'Inactive', 'Graduated', 'Suspended']
const TONE = { Active: 'success', Inactive: 'neutral', Graduated: 'accent', Suspended: 'danger' }

const config = {
  title: 'Student Data',
  notch: 'Student Data',
  mode: 'student',
  endpoint: '/api/admin/data/students',
  listKey: 'students',
  searchPlaceholder: 'Name, student ID, email or index number…',
  filters: [
    { key: 'class', label: 'All forms', options: FORMS },
    { key: 'program', label: 'All programmes', options: PROGRAMS },
    { key: 'campus', label: 'Boarding & day', options: ['Boarding', 'Day'] },
    { key: 'status', label: 'Any status', options: STATUS },
  ],
  columns: [
    { key: 'name', label: 'Student', className: 'is-primary', render: (s) => <div className="ak-thumb-cell"><div><strong>{s.firstName} {s.middleName ? `${s.middleName} ` : ''}{s.lastName}</strong><span>{s.studentId || '—'}</span></div></div> },
    { key: 'classLevel', label: 'Form', render: (s) => s.classLevel || '—' },
    { key: 'program', label: 'Programme', render: (s) => s.program || '—' },
    { key: 'campus', label: 'Campus', render: (s) => s.campus || '—' },
    { key: 'status', label: 'Status', render: (s) => <Pill tone={TONE[s.status]}>{s.status || '—'}</Pill> },
  ],
  recordTitle: (s) => `${s.firstName} ${s.lastName}`,
  passwordReset: true,
  // New applicants come in through Applications; this adds students already
  // at the school (e.g. SHS 2 and 3 when the system starts).
  canCreate: true,
  singular: 'student',
  newRecord: { status: 'Active', nationality: 'Ghanaian' },
  required: ['firstName', 'lastName', 'classLevel'],
  importFields: [
    { key: 'studentId', label: 'Student ID', aliases: ['student id', 'student no', 'student number', 'admission number', 'admission no', 'id'], example: '' },
    { key: 'firstName', label: 'First name', required: true, aliases: ['first name', 'firstname', 'given name'], example: 'Ama' },
    { key: 'middleName', label: 'Middle name', aliases: ['middle name', 'other names', 'other name'], example: '' },
    { key: 'lastName', label: 'Last name', required: true, aliases: ['last name', 'lastname', 'surname', 'family name'], example: 'Owusu' },
    { key: 'classLevel', label: 'Form', required: true, aliases: ['form', 'class', 'class level', 'level', 'year'], example: 'SHS 2' },
    { key: 'program', label: 'Programme', aliases: ['programme', 'program', 'course'], example: 'General Science' },
    { key: 'campus', label: 'Campus', aliases: ['boarding day', 'day boarding', 'residence', 'residential status', 'boarding status'], example: 'Boarding' },
    { key: 'house', label: 'House', example: 'Aggrey' },
    { key: 'gender', label: 'Gender', aliases: ['sex'], example: 'Female' },
    { key: 'dob', label: 'Date of birth', aliases: ['dob', 'birth date', 'date of birth'], example: '2009-04-02' },
    { key: 'indexNumber', label: 'Index number', aliases: ['index', 'index no', 'wassce index'], example: '' },
    { key: 'jhsIndex', label: 'JHS index', aliases: ['bece index', 'jhs index number'], example: '' },
    { key: 'email', label: 'Email', aliases: ['email address', 'e mail'], example: '' },
    { key: 'nationality', label: 'Nationality', example: 'Ghanaian' },
    { key: 'hometown', label: 'Hometown', example: '' },
    { key: 'denomination', label: 'Denomination', aliases: ['religion', 'church'], example: '' },
    { key: 'homeAddress', label: 'Home address', aliases: ['address'], example: '' },
  ],
  sections: [
    { title: 'Identity', fields: [
      { name: 'studentId', label: 'Student ID', readOnly: true, createEditable: true, createHint: 'Their sign-in ID. Leave blank to assign one' },
      { name: 'firstName', label: 'First name' },
      { name: 'middleName', label: 'Middle name' },
      { name: 'lastName', label: 'Last name' },
      { name: 'dob', label: 'Date of birth', type: 'date' },
      { name: 'gender', label: 'Gender', type: 'select', options: ['Male', 'Female', 'Prefer not to say'] },
      { name: 'nationality', label: 'Nationality' },
      { name: 'hometown', label: 'Hometown' },
      { name: 'denomination', label: 'Denomination' },
    ] },
    { title: 'School', fields: [
      { name: 'classLevel', label: 'Form', type: 'select', options: FORMS },
      { name: 'program', label: 'Programme', type: 'select', options: PROGRAMS },
      { name: 'campus', label: 'Campus', type: 'select', options: ['Boarding', 'Day'] },
      { name: 'house', label: 'House' },
      { name: 'status', label: 'Status', type: 'select', options: STATUS },
      { name: 'indexNumber', label: 'Index number' },
      { name: 'prefectPosition', label: 'Prefect position' },
    ] },
    { title: 'Contact & welfare', fields: [
      { name: 'email', label: 'Email' },
      { name: 'homeAddress', label: 'Home address', wide: true },
      { name: 'poBox', label: 'P.O. Box' },
      { name: 'disability', label: 'Has a disability', type: 'toggle' },
      { name: 'disabilityNote', label: 'Support notes', type: 'textarea', wide: true },
    ] },
  ],
}

export default function StudentData() {
  const { session, apiFetch } = useAdminAuth()
  const [pending, setPending] = useState(0)
  const [tab, , , nav] = usePortalTabs('adminStudentDataTab', [
    { id: 'students', label: 'Students', icon: FiUsers },
    { id: 'applications', label: 'Applications', icon: FiInbox, badge: pending },
    { id: 'placements', label: 'Placements & tokens', icon: FiKey },
  ], 'students')

  // Pending-application count for the section badge (refreshed when switching sections).
  useEffect(() => {
    if (!session || (session.portal === 'data' && session.scope?.mode !== 'student')) return
    apiFetch('/api/admin/data/applications?status=Pending&limit=1').then((d) => setPending(d.counts?.Pending || 0)).catch(() => {})
  }, [session, apiFetch, tab])

  const other = tab === 'applications' ? (notify) => <Applications notify={notify} />
    : tab === 'placements' ? (notify) => <Placements notify={notify} />
    : null

  return (
    <DataDirectory
      config={config}
      nav={nav}
      other={other}
    />
  )
}
