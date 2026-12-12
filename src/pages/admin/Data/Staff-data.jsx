import React, { useMemo } from 'react'
import { useAdminAuth } from '../../../contexts/AdminAuthContext'
import { Pill } from '../../../components/admin/AdminKit'
import DataDirectory from './DataDirectory'
import '../../../styles/admin/Data/Staff-data.css'

const DEPTS = ['General Science', 'General Arts', 'Visual Arts', 'Home Economics', 'Agriculture']
const STATUS = ['Active', 'On Leave', 'Retired', 'Resigned']
const TONE = { Active: 'success', 'On Leave': 'warning', Retired: 'neutral', Resigned: 'neutral' }
const ROLE = { teacher: 'Teacher', hod: 'Head of Department', hod_assistant: 'HOD Assistant' }

const ROLE_FIELD = { name: 'role', label: 'Portal role', type: 'select', options: ['teacher', 'hod', 'hod_assistant'], hint: 'hod / hod_assistant unlock the Timetable Builder' }

const baseConfig = {
  title: 'Staff Data',
  notch: 'Staff Data',
  mode: 'teacher',
  endpoint: '/api/admin/data/teachers',
  listKey: 'teachers',
  searchPlaceholder: 'Name, staff ID, email or position…',
  filters: [
    { key: 'department', label: 'All departments', options: DEPTS },
    { key: 'status', label: 'Any status', options: STATUS },
  ],
  columns: [
    { key: 'name', label: 'Teacher', className: 'is-primary', render: (t) => <div className="ak-thumb-cell"><div><strong>{t.firstName} {t.lastName}</strong><span>{t.staffId || '—'}</span></div></div> },
    { key: 'department', label: 'Department', render: (t) => t.department || '—' },
    { key: 'role', label: 'Role', render: (t) => ROLE[t.role] || t.role || '—' },
    { key: 'yearsOfService', label: 'Years', render: (t) => t.yearsOfService ?? '—' },
    { key: 'status', label: 'Status', render: (t) => <Pill tone={TONE[t.status]}>{t.status || '—'}</Pill> },
  ],
  recordTitle: (t) => `${t.firstName} ${t.lastName}`,
  passwordReset: true,
  canCreate: true,
  singular: 'teacher',
  newRecord: { status: 'Active', nationality: 'Ghanaian' },
  required: ['firstName', 'lastName'],
  importFields: [
    { key: 'staffId', label: 'Staff ID', aliases: ['staff id', 'staff no', 'staff number', 'id'], example: '' },
    { key: 'firstName', label: 'First name', required: true, aliases: ['first name', 'firstname', 'given name', 'other names'], example: 'Abena' },
    { key: 'lastName', label: 'Last name', required: true, aliases: ['last name', 'lastname', 'surname', 'family name'], example: 'Asante' },
    { key: 'gender', label: 'Gender', aliases: ['sex'], example: 'Female' },
    { key: 'email', label: 'Email', aliases: ['email address', 'e mail'], example: 'a.asante@example.com' },
    { key: 'phone', label: 'Phone', aliases: ['phone number', 'mobile', 'contact', 'telephone'], example: '0241234567' },
    { key: 'department', label: 'Department', aliases: ['dept'], example: 'General Arts' },
    { key: 'yearGroup', label: 'Year group', aliases: ['year', 'form', 'year group'], example: 'SHS 1' },
    { key: 'role', label: 'Portal role', aliases: ['role'], example: 'teacher' },
    { key: 'subjects', label: 'Subjects taught', aliases: ['subjects', 'subject'], example: 'History; Government' },
    { key: 'position', label: 'Position', aliases: ['rank', 'title'], example: '' },
    { key: 'qualification', label: 'Qualification', aliases: ['qualifications'], example: 'B.Ed' },
    { key: 'yearsOfService', label: 'Years of service', aliases: ['years', 'years of service'], example: '' },
    { key: 'nationality', label: 'Nationality', example: 'Ghanaian' },
    { key: 'address', label: 'Address', example: '' },
  ],
  sections: [
    { title: 'Personal', fields: [
      { name: 'staffId', label: 'Staff ID', readOnly: true, createEditable: true, createHint: 'Their sign-in ID. Leave blank to assign one' },
      { name: 'firstName', label: 'First name' },
      { name: 'lastName', label: 'Last name' },
      { name: 'gender', label: 'Gender', type: 'select', options: ['Male', 'Female', 'Other'] },
      { name: 'nationality', label: 'Nationality' },
      { name: 'email', label: 'Email' },
      { name: 'phone', label: 'Phone' },
      { name: 'address', label: 'Address', wide: true },
    ] },
    { title: 'Employment', fields: [
      { name: 'department', label: 'Department', type: 'select', options: DEPTS },
      { name: 'yearGroup', label: 'Year group', type: 'select', options: ['SHS 1', 'SHS 2', 'SHS 3'] },
      ROLE_FIELD,
      { name: 'position', label: 'Position' },
      { name: 'qualification', label: 'Qualification' },
      { name: 'yearsOfService', label: 'Years of service', type: 'number' },
      { name: 'status', label: 'Status', type: 'select', options: STATUS },
      { name: 'subjects', label: 'Subjects taught', type: 'list', hint: 'One per line', wide: true },
    ] },
  ],
}

export default function StaffData() {
  const { session } = useAdminAuth()
  const isManagement = session?.portal === 'management'
  // Roles are changed by Management here, or by the HOD in the Teacher Portal.
  const config = useMemo(() => isManagement ? baseConfig : {
    ...baseConfig,
    sections: baseConfig.sections.map((s) => ({
      ...s,
      fields: s.fields.map((f) => (f === ROLE_FIELD ? { ...f, readOnly: true, hint: 'Changed by Management, or by the HOD in the Teacher Portal' } : f)),
    })),
  }, [isManagement])
  return <DataDirectory config={config} />
}
