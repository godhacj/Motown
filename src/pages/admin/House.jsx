import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { FiGrid, FiUsers, FiClipboard, FiLogOut, FiAward, FiBell, FiHome, FiBookOpen, FiStar, FiFlag, FiLayers } from 'react-icons/fi'
import { useAdminPortal } from '../../hooks/useAdminPortal'
import { useAdminAuth } from '../../contexts/AdminAuthContext'
import usePortalTabs from '../../hooks/usePortalTabs'
import SectionNav from '../../components/admin/SectionNav'
import ReportsDesk from '../../components/admin/ReportsDesk'
import { Notice, TabPanel, Loading, Empty } from '../../components/admin/AdminKit'
import { useNotice } from '../../components/admin/adminUtils'
import { HouseContext } from './house/shared'
import HouseOverview from './house/HouseOverview'
import Students from './house/Students'
import RollCall from './house/RollCall'
import Exeats from './house/Exeats'
import Merits from './house/Merits'
import Notices from './house/Notices'
import Dorms from './house/Dorms'
import Logbook from './house/Logbook'
import Events from './house/Events'
import '../../styles/admin/House.css'
import '../../styles/PageContent.css'

/*
 * House portal.
 *   Housemaster (scope.level 'house'): everything for their own house.
 *   Senior housemaster / management: an all-houses overview and logbook, plus
 *   the same tools for whichever house they pick.
 */

const HOUSE_SECTIONS = [
  { id: 'students', label: 'Students', icon: FiUsers },
  { id: 'rollcall', label: 'Roll call', icon: FiClipboard },
  { id: 'exeats', label: 'Exeats', icon: FiLogOut },
  { id: 'merits', label: 'Merits', icon: FiStar },
  { id: 'notices', label: 'Notices', icon: FiBell },
  { id: 'dorms', label: 'Dorms & prefects', icon: FiHome },
  { id: 'logbook', label: 'Logbook', icon: FiBookOpen },
  { id: 'events', label: 'Events & points', icon: FiAward },
  { id: 'reports', label: 'Incident reports', icon: FiFlag },
]
const OWN_SECTIONS = [{ id: 'overview', label: 'Today', icon: FiGrid }, ...HOUSE_SECTIONS]
const SENIOR_SECTIONS = [
  { id: 'overview', label: 'All houses', icon: FiGrid },
  { id: 'all-logs', label: 'All logbooks', icon: FiLayers },
  ...HOUSE_SECTIONS,
]
const PICKED_KEY = 'adminHouseSelected'

export default function House() {
  const session = useAdminPortal('Houses', null)
  const { apiFetch } = useAdminAuth()
  const [notice, notify, clearNotice] = useNotice()
  const isSenior = session?.portal === 'management' || session?.scope?.level === 'senior'
  const [section, setSection, direction, sectionNav] = usePortalTabs(isSenior ? 'adminHouseSeniorSection' : 'adminHouseSection', isSenior ? SENIOR_SECTIONS : OWN_SECTIONS)

  const [houses, setHouses] = useState([])
  const [picked, setPicked] = useState(() => { try { return localStorage.getItem(PICKED_KEY) || '' } catch { return '' } })
  const [house, setHouse] = useState(null)
  const [loadError, setLoadError] = useState(null)

  const loadHouses = useCallback(() => {
    if (!isSenior) return
    apiFetch('/api/admin/house/')
      .then((d) => {
        const list = (Array.isArray(d) ? d : []).sort((a, b) => a.name.localeCompare(b.name))
        setHouses(list)
        setPicked((cur) => (list.some((h) => h._id === cur) ? cur : list[0]?._id || ''))
      })
      .catch((e) => notify('error', e.message))
  }, [apiFetch, isSenior, notify])
  useEffect(() => { if (session) loadHouses() }, [session, loadHouses])

  const houseId = isSenior ? picked : house?._id || session?.scope?.house || null

  const loadHouse = useCallback(() => {
    if (!session) return
    if (isSenior && !picked) return
    setLoadError(null)
    apiFetch(isSenior ? `/api/admin/house/${picked}` : '/api/admin/house/mine')
      .then(setHouse)
      .catch((e) => setLoadError(e.message))
  }, [apiFetch, session, isSenior, picked])
  useEffect(loadHouse, [loadHouse])

  const pick = (id) => {
    setPicked(id)
    setHouse(null)
    try { localStorage.setItem(PICKED_KEY, id) } catch { /* private mode */ }
  }

  const ctx = useMemo(() => ({
    house, setHouse, houseId, reloadHouse: loadHouse, notify, isSenior,
    canManage: isSenior || (session?.portal === 'house' && String(session?.scope?.house || '') === String(houseId || '')),
  }), [house, houseId, loadHouse, notify, isSenior, session])

  if (!session) return null

  const perHouse = HOUSE_SECTIONS.some((s) => s.id === section)
  const body = () => {
    if (section === 'overview') {
      return isSenior
        ? <HouseOverview notify={notify} onOpenHouse={(id) => { pick(id); setSection('students') }} />
        : <HouseOverview notify={notify} houseId={houseId} goTo={setSection} />
    }
    if (section === 'all-logs') return <Logbook notify={notify} showHouse />
    if (loadError) return <section className="ak-panel"><Empty text={loadError} /></section>
    if (!house || (isSenior && house._id !== picked)) return <Loading />
    switch (section) {
      case 'students': return <Students houses={houses} />
      case 'rollcall': return <RollCall />
      case 'exeats': return <Exeats />
      case 'merits': return <Merits />
      case 'notices': return <Notices />
      case 'dorms': return <Dorms />
      case 'logbook': return <Logbook houseId={houseId} canFile={ctx.canManage} notify={notify} />
      case 'events': return <Events onPointsChange={loadHouses} />
      case 'reports': return <ReportsDesk notify={notify} portal={session.portal} />
      default: return null
    }
  }

  return (
    <HouseContext.Provider value={ctx}>
      <div className="page-container">
        <h1 className="ak-sr-only">Houses</h1>
        <Notice notice={notice} onClose={clearNotice} />
        {(perHouse && section !== 'reports') && (
          <div className="hs-house-bar">
            {isSenior ? (
              <label>
                <span>House</span>
                <select value={picked} onChange={(e) => pick(e.target.value)} aria-label="House">
                  {houses.map((h) => <option key={h._id} value={h._id}>{h.name}</option>)}
                </select>
              </label>
            ) : <strong>{house?.name || 'Your house'}</strong>}
            {house && <span className="ak-muted" style={{ textTransform: 'capitalize' }}>{[house.type, house.gender, `${house.students?.length || 0} students`, `${house.points || 0} points`].filter(Boolean).join(' · ')}</span>}
          </div>
        )}
        <TabPanel key={`${section}:${perHouse ? picked : ''}`} direction={direction}>
          {body()}
        </TabPanel>
        <SectionNav {...sectionNav} />
      </div>
    </HouseContext.Provider>
  )
}
