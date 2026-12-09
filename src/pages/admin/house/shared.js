import { createContext, useContext } from 'react'
import { mediaUrl } from '../../../components/admin/adminUtils'

/*
 * Shared by the House portal sections.
 * HouseContext value: {
 *   houseId, house (with students), reloadHouse,
 *   canManage  – may change this house (own house, senior, management)
 *   isSenior   – senior housemaster or management (every house)
 *   notify
 * }
 */
export const HouseContext = createContext(null)
export const useHouse = () => useContext(HouseContext)

export const fullName = (s) => (s ? s.name || [s.firstName, s.lastName].filter(Boolean).join(' ') : 'Unknown student')
export const photoOf = (s) => mediaUrl(s?.photo || s?.passportPhoto || s?.avatar || '')
export const initials = (s) => fullName(s).split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()

export const todayStr = () => new Date().toISOString().slice(0, 10)
export const dateTime = (v) => (v ? new Date(v).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—')
export const toLocalInput = (d) => {
  const x = new Date(d)
  x.setMinutes(x.getMinutes() - x.getTimezoneOffset())
  return x.toISOString().slice(0, 16)
}

export const EXEAT_STATUS = {
  pending: { label: 'Waiting', tone: 'warning' },
  approved: { label: 'Approved', tone: 'accent' },
  out: { label: 'Out', tone: 'accent' },
  returned: { label: 'Returned', tone: 'success' },
  declined: { label: 'Declined', tone: 'danger' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
}

export const ROLL_STATUS = {
  present: { label: 'Present', short: 'P', tone: 'success' },
  absent: { label: 'Absent', short: 'A', tone: 'danger' },
  exeat: { label: 'Exeat', short: 'E', tone: 'accent' },
  sick: { label: 'Sick bay', short: 'S', tone: 'warning' },
  excused: { label: 'Excused', short: 'X', tone: 'neutral' },
}

export const LOG_KINDS = {
  report: 'House report',
  inspection: 'Inspection',
  incident: 'Incident',
  maintenance: 'Maintenance',
  discipline: 'Discipline (to Domestic)',
  other: 'Other',
}

export const NOTE_CATEGORIES = ['welfare', 'health', 'family', 'behaviour', 'academic', 'other']
