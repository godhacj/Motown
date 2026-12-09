import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react'
import { useOutletContext } from 'react-router-dom'
import { FiGrid } from 'react-icons/fi'
import { Icons } from '../../assets/icons'
import SectionNav from '../../components/admin/SectionNav'
import { galleryImages as FALLBACK_IMAGES } from '../../routes/galleryImages'
import ImageCard from '../../components/ImageCard'
import GalleryModal from '../../components/GalleryModal'
import ShareDialog from '../../components/ShareDialog'
import SignInGateModal from '../../components/SignInGateModal'
import useColumnCount from '../../components/useColumnCount'
import { useSettings } from '../../contexts/SettingsContext.jsx'
import useIsGuest from '../../hooks/useIsGuest'
import useReactions from '../../hooks/useReactions'
import '../../styles/core/Gallery.css'
import API from '../../config/api'

function normalise(item) {
  // Accepts both the old static shape (id, src) and the MongoDB shape (_id, src)
  return {
    ...item,
    id: item._id || item.id,
    // Prefix /media/ paths with the API base so images resolve
    src: item.src?.startsWith('/media/') ? `${API}${item.src}` : item.src,
    publisherAvatar: item.publisherAvatar?.startsWith('/media/')
      ? `${API}${item.publisherAvatar}`
      : item.publisherAvatar || item.avatar || null,
  }
}

// ── Photo tags: one switcher tab per category ─────────────────────────────
// SectionNav takes an icon component per tab; each category gets a coloured
// dot (as the map's location tags do), picked from a fixed palette in order.
const ALL_TAG = 'All'
const TAG_COLOURS = ['#2563eb', '#16a34a', '#ea580c', '#9333ea', '#db2777', '#0891b2', '#ca8a04', '#dc2626', '#4f46e5', '#0d9488']
const dotIcon = (color) => function TagDot({ size = 15 }) {
  const d = Math.round(size * 0.66)
  return <span className="gallery-tag-dot" style={{ width: d, height: d, background: color }} aria-hidden="true" />
}
const TAG_ICONS = TAG_COLOURS.map(dotIcon)

export default function Gallery() {
  const { setSideMenu, setNotchText, setSearchConfig } = useOutletContext()
  const { settings } = useSettings()
  const columnCount = useColumnCount(settings.galleryColumns)
  const isGuest = useIsGuest()

  const [images,         setImages]         = useState([])
  const [loading,        setLoading]        = useState(true)
  const [modalImage,     setModalImage]     = useState(null)
  const [shareImage,     setShareImage]     = useState(null)
  const [activeCategory, setActiveCategory] = useState('All')
  const [searchQuery,    setSearchQuery]    = useState('')
  const [gateAction,     setGateAction]     = useState(null)

  // Fetch gallery from API, fall back to static file if backend is down
  useEffect(() => {
    let cancelled = false
    fetch(`${API}/api/gallery`)
      .then(r => r.ok ? r.json() : Promise.reject())
      // No real photos yet → show the built-in placeholders (same rule as the admin page)
      .then(data => { if (!cancelled) setImages((Array.isArray(data) && data.length ? data : FALLBACK_IMAGES).map(normalise)) })
      .catch(() => { if (!cancelled) setImages(FALLBACK_IMAGES.map(normalise)) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  // Side menu + notch + search
  useEffect(() => {
    setNotchText('Gallery')
    setSearchConfig({
      visible: true,
      placeholder: 'Search photos…',
      Icon: Icons.search,
      handler: (q) => setSearchQuery(q.toLowerCase()),
    })
    setSideMenu([
      { title: 'Home',     to: '/',         icon: Icons.home },
      { title: 'Gallery',  to: '/gallery',  icon: Icons.gallery },
      { title: 'Library',  to: '/library',  icon: Icons.library },
      { title: 'Shop',     to: '/pta-shop', icon: Icons.shopping },
      { title: 'Map',      to: '/map',      icon: Icons.map },
      { title: 'Page',     to: '/page',     icon: Icons.page },
      { title: 'About',    to: '/about',    icon: Icons.about },
      { title: 'Settings', to: '/settings', icon: Icons.settings },
    ])
  }, [setSideMenu, setNotchText, setSearchConfig])

  // Body scroll lock when modal open
  useEffect(() => {
    document.body.classList.toggle('modal-open', !!modalImage)
    return () => document.body.classList.remove('modal-open')
  }, [modalImage])

  // Photo tags for the bottom switcher, with how many photos each has.
  const tagTabs = useMemo(() => {
    const counts = {}
    images.forEach(i => { if (i.category) counts[i.category] = (counts[i.category] || 0) + 1 })
    return [
      { id: ALL_TAG, label: `All photos (${images.length})`, icon: FiGrid },
      ...Object.keys(counts).map((cat, i) => ({ id: cat, label: `${cat} (${counts[cat]})`, icon: TAG_ICONS[i % TAG_ICONS.length] })),
    ]
  }, [images])

  // A tag whose photos were all removed falls back to everything.
  const currentTag = tagTabs.some(t => t.id === activeCategory) ? activeCategory : ALL_TAG

  // Switching tags starts the new set from the top.
  const pageRef = useRef(null)
  const switchTag = useCallback((tag) => {
    setActiveCategory(tag)
    pageRef.current?.scrollTo({ top: 0 })
  }, [])

  // Likes / shares are stored per user on the server (hooks/useReactions).
  const reactions  = useReactions('gallery', images, { signedIn: !isGuest })
  const isLiked    = (id) => reactions.state(id).liked
  const toggleLike = useCallback((image) => {
    if (isGuest) { setGateAction('like'); return }
    reactions.toggleLike(image.id)
  }, [isGuest, reactions])

  const openModal  = useCallback((image) => setModalImage(image), [])
  const closeModal = useCallback(() => setModalImage(null), [])
  const openShare  = useCallback((image) => {
    if (isGuest) { setGateAction('share'); return }
    reactions.recordShare(image.id)
    setShareImage(image)
  }, [isGuest, reactions])
  const closeShare = useCallback(() => setShareImage(null), [])
  const closeGate  = useCallback(() => setGateAction(null), [])

  const filteredImages = useMemo(() => images.filter(img => {
    const matchCat    = currentTag === ALL_TAG || img.category === currentTag
    const matchSearch = !searchQuery || img.title?.toLowerCase().includes(searchQuery)
                     || img.description?.toLowerCase().includes(searchQuery)
    return matchCat && matchSearch
  }), [images, currentTag, searchQuery])

  const handleNavigate = useCallback((direction) => {
    if (!modalImage) return
    const idx  = filteredImages.findIndex(img => img.id === modalImage.id)
    const next = idx + direction
    if (next >= 0 && next < filteredImages.length) setModalImage(filteredImages[next])
  }, [modalImage, filteredImages])

  return (
    <div className="gallery-main">
      <div className="gallery-page" ref={pageRef}>

        {/* Grid */}
        {loading ? (
          <div className="gallery-empty"><p>Loading…</p></div>
        ) : filteredImages.length === 0 ? (
          <div className="gallery-empty">
            <Icons.gallery />
            <p>{searchQuery ? 'No photos match your search.' : 'No photos here yet.'}</p>
          </div>
        ) : (
          <div className="gallery-grid" style={{ columnCount }}>
            {filteredImages.map((image) => (
              <ImageCard
                key={image.id}
                image={image}
                liked={isLiked(image.id)}
                onLike={() => toggleLike(image)}
                onShare={() => openShare(image)}
                onOpen={() => openModal(image)}
              />
            ))}
          </div>
        )}

        <p className="gallery-count">
          {filteredImages.length} photo{filteredImages.length !== 1 ? 's' : ''}
        </p>

      </div>

      {/* ── Photo tags: switch between categories (bottom) ── */}
      {tagTabs.length > 1 && (
        <SectionNav
          className="gallery-tags"
          tabs={tagTabs}
          value={currentTag}
          onChange={switchTag}
          title="Show photos"
          ariaLabel="Photo tags"
        />
      )}

      {modalImage && (
        <GalleryModal
          image={modalImage}
          images={filteredImages}
          onClose={closeModal}
          onNavigate={handleNavigate}
          liked={isLiked(modalImage.id)}
          likeCount={reactions.state(modalImage.id).likes}
          onCommentCount={(n) => reactions.setCommentCount(modalImage.id, n)}
          onLike={() => toggleLike(modalImage)}
          onShare={() => { closeModal(); openShare(modalImage) }}
          onGuestComment={isGuest ? () => setGateAction('comment') : null}
        />
      )}

      {shareImage && <ShareDialog image={shareImage} onClose={closeShare} />}
      {gateAction && <SignInGateModal action={gateAction} onClose={closeGate} />}
    </div>
  )
}
