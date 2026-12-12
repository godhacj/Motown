import { Link } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import { FiChevronDown } from 'react-icons/fi'
import badgeMini from '../assets/badge-mini.png'
import '../styles/components/Sidebar.css'
import ZesMark from './ZesMark'

function Sidebar({ isOpen, setIsOpen, sideMenu = [], activeMenu }) {
  const asideRef = useRef(null)

  useEffect(() => {
    function handleOutsideClick(e) {
      if (!isOpen) return
      if (asideRef.current && !asideRef.current.contains(e.target)) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [isOpen, setIsOpen])

  const NavItem = ({ item }) => {
    const isActive = activeMenu === item.to
    const IconComponent = item.icon
    return (
      <li className={isActive ? 'active' : ''}>
        <Link to={item.to} aria-current={isActive ? 'page' : undefined} onClick={() => setIsOpen(false)}>
          <span className="sidebar-icon-wrap">
            {IconComponent && <IconComponent className="sidebar-icon" />}
            {item.badge > 0 && (
              <span className="sidebar-badge">{item.badge > 99 ? '99+' : item.badge}</span>
            )}
          </span>
          <span className="sidebar-label">{item.title}</span>
        </Link>
      </li>
    )
  }

  // Collapsible group — children expand/collapse
  const NavGroup = ({ item }) => {
    const hasActive = item.children?.some(c => activeMenu === c.to)
    const hasUnread = item.children?.some(c => c.badge > 0)
    const [expanded, setExpanded] = useState(hasActive)
    const [bodyHeight, setBodyHeight] = useState(0)
    const IconComponent = item.icon
    const bodyRef = useRef(null)

    // bodyRef.current is null on the render that attaches it — reading its
    // scrollHeight inline during render always yields 0px, so the group's
    // max-height transition never actually opened past 0. Measure after
    // mount/update instead, whenever the expanded children could have
    // changed height (open/close, or badge count changing while open).
    useEffect(() => {
      if (bodyRef.current) setBodyHeight(bodyRef.current.scrollHeight)
    }, [expanded, item.children])

    return (
      <li className="sidebar-group">
        <button
          className={`sidebar-group-trigger${expanded ? ' sidebar-group-trigger--open' : ''}${hasActive ? ' sidebar-group-trigger--has-active' : ''}`}
          onClick={() => setExpanded(v => !v)}
          aria-expanded={expanded}
        >
          <span className="sidebar-icon-wrap">
            {IconComponent && <IconComponent className="sidebar-icon" />}
            {!expanded && hasUnread && <span className="sidebar-badge sidebar-badge--dot" aria-hidden="true" />}
          </span>
          <span className="sidebar-label">{item.title}</span>
          <FiChevronDown
            className={`sidebar-group-chevron${expanded ? ' sidebar-group-chevron--open' : ''}`}
            size={14}
          />
        </button>

        <div
          ref={bodyRef}
          className={`sidebar-group-body${expanded ? ' sidebar-group-body--open' : ''}`}
          style={{ '--group-height': `${bodyHeight}px` }}
        >
          <ul className="sidebar-group-list">
            {item.children?.map((child, idx) => <NavItem key={idx} item={child} />)}
          </ul>
        </div>
      </li>
    )
  }

  const settingsItem = sideMenu.filter(i => i.type !== 'section').find(i => i.to === '/settings')
  const bodyItems    = sideMenu.filter(i => i.to !== '/settings')

  const renderBody = () => {
    const out = []
    let currentGroup = []

    const flushGroup = () => {
      if (currentGroup.length === 0) return
      out.push(
        <ul key={out.length} className="sidebar-main">
          {currentGroup.map((item, idx) =>
            item.type === 'group'
              ? <NavGroup key={idx} item={item} />
              : <NavItem key={idx} item={item} />
          )}
        </ul>
      )
      currentGroup = []
    }

    bodyItems.forEach((item, idx) => {
      if (item.type === 'section') {
        flushGroup()
        out.push(
          <span key={`sec-${idx}`} className="sidebar-section-label">{item.title}</span>
        )
      } else {
        currentGroup.push(item)
      }
    })
    flushGroup()
    return out
  }

  return (
    <>
      <div
        className={`sidebar-overlay${isOpen ? ' visible' : ''}`}
        onClick={() => setIsOpen(false)}
      />

      <aside ref={asideRef} className={`sidebar${isOpen ? ' open' : ''}`} aria-hidden={!isOpen}>

        <div className="sidebar-header">
          <div className="sidebar-brand">
            <img className="sidebar-brand-icon" src={badgeMini} alt="" width="27" height="32" />
            <div className="sidebar-brand-text">
              <span className="sidebar-brand-name">Achimota</span>
              <span className="sidebar-brand-sub">School Portal</span>
            </div>
          </div>
          <button className="sidebar-close" onClick={() => setIsOpen(false)} aria-label="Close menu">
            ×
          </button>
        </div>

        <nav>
          {renderBody()}

          {settingsItem && (
            <ul className="sidebar-footer">
              <NavItem item={settingsItem} />
            </ul>
          )}
          <div className="sidebar-credit"><ZesMark /></div>
        </nav>

      </aside>
    </>
  )
}

export default Sidebar
