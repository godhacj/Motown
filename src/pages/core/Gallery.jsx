import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react'
import { useOutletContext, useNavigate, useParams, useLocation } from 'react-router-dom'
import { FiGrid, FiX, FiClock, FiHeart, FiImage } from 'react-icons/fi'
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

const withApi = (u) => (typeof u === 'string' && u.startsWith('/media/') ? `${API}${u}` : u)

function normalise(item) {
  // Accepts both the old static shape (id, src) and the MongoDB shape (_id, src)
  const avatar = withApi(item.publisherAvatar || item.avatar) || null
  return {
    ...item,
    id: String(item._id || item.id),
    // Prefix /media/ paths with the API base so images resolve
    src: withApi(item.src),
    publisherAvatar: avatar,
    avatar,
    date: item.date || (item.createdAt ? new Date(item.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : ''),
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

const SORTS = [
  { id: 'latest',  label: 'Latest',     Icon: FiClock },
  { id: 'popular', label: 'Most liked', Icon: FiHeart },
]

// Masonry in reading order: each photo goes to the shortest column so far,
// using its stored aspect ratio (width / height), so rows read left to right.
function toColumns(items, count) {
  const cols = Array.from({ length: count }, () => ({ h: 0, items: [] }))
  for (const it of items) {
    const ratio = Number(it.aspectRatio) > 0.2 ? Number(it.aspectRatio) : 1.33
    const col = cols.reduce((a, b) => (b.h < a.h - 0.01 ? b : a))
    col.items.push(it)
    col.h += 1 / ratio
  }
  return cols.map(c => c.items)
}

export default function Gallery() {
  const { setSideMenu, setNotchText, setSearchConfig } = useOutletContext()
  const { settings } = useSettings()
  const columnCount = useColumnCount(settings.galleryColumns)
  const isGuest = useIsGuest()
  const navigate = useNavigate()
  const location = useLocation()
  const { photoId } = useParams()

  const [images,         setImages]         = useState([])
  const [loading,        setLoading]        = useState(true)
  const [shareImage,     setShareImage]     = useState(null)
  const [activeCategory, setActiveCategory] = useState('All')
  const [searchQuery,    setSearchQuery]    = useState('')
  const [sort,           setSort]           = useState('latest')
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
      placeholder: 'Search photos, places, people…',
      Icon: Icons.search,
      handler: (q) => setSearchQuery(q.trim().toLowerCase()),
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

  // ── The open photo lives in the address: /gallery/<id> (shared links land here)
  const modalImage = useMemo(() => (photoId ? images.find(i => i.id === photoId) || null : null), [images, photoId])
  const missingPhoto = !loading && !!photoId && !modalImage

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
  const tagColour = useMemo(() => Object.fromEntries(tagTabs.slice(1).map((t, i) => [t.id, TAG_COLOURS[i % TAG_COLOURS.length]])), [tagTabs])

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
  const toggleLike = useCallback((image) => {
    if (isGuest) { setGateAction('like'); return }
    reactions.toggleLike(image.id)
  }, [isGuest, reactions])

  const openModal = useCallback((image) => {
    navigate(`/gallery/${encodeURIComponent(image.id)}`, { state: { fromGrid: true } })
  }, [navigate])
  const closeModal = useCallback(() => {
    // Opened from the grid → step back (the phone's back button does the same);
    // opened from a shared link → go to the gallery.
    if (location.state?.fromGrid) navigate(-1)
    else navigate('/gallery', { replace: true })
  }, [navigate, location.state])
  const openShare  = useCallback((image) => {
    if (isGuest) { setGateAction('share'); return }
    reactions.recordShare(image.id)
    setShareImage(image)
  }, [isGuest, reactions])
  const closeShare = useCallback(() => setShareImage(null), [])
  const closeGate  = useCallback(() => setGateAction(null), [])

  const filteredImages = useMemo(() => {
    const list = images.filter(img => {
      const matchCat = currentTag === ALL_TAG || img.category === currentTag
      const hay = `${img.title || ''} ${img.description || ''} ${img.location || ''} ${img.category || ''} ${img.publisher || ''} ${(img.tags || []).join(' ')}`.toLowerCase()
      return matchCat && (!searchQuery || hay.includes(searchQuery))
    })
    if (sort === 'popular') {
      return list.map((img, i) => ({ img, i, likes: reactions.state(img.id).likes }))
        .sort((a, b) => b.likes - a.likes || a.i - b.i)
        .map(x => x.img)
    }
    return list
  }, [images, currentTag, searchQuery, sort, reactions])

  const columns = useMemo(() => toColumns(filteredImages, columnCount), [filteredImages, columnCount])

  // The open photo may be outside the current filter (a shared link): browse all then.
  const modalSet = modalImage && !filteredImages.some(i => i.id === modalImage.id) ? images : filteredImages

  const handleNavigate = useCallback((direction) => {
    if (!modalImage) return
    const idx  = modalSet.findIndex(img => img.id === modalImage.id)
    const next = modalSet[idx + direction]
    if (next) navigate(`/gallery/${encodeURIComponent(next.id)}`, { replace: true, state: location.state })
  }, [modalImage, modalSet, navigate, location.state])

  const albumCount = tagTabs.length - 1
  const filtered = currentTag !== ALL_TAG || !!searchQuery

  return (
    <div className="gallery-main">
      <div className="gallery-page" ref={pageRef}>

        {/* ── Summary + sort ── */}
        <header className="gallery-head">
          <div className="gallery-head__text">
            <h1 className="gallery-head__title">
              {currentTag === ALL_TAG ? 'All photos' : currentTag}
            </h1>
            <p className="gallery-head__sub">
              {loading ? 'Loading photos…'
                : filtered ? `${filteredImages.length} of ${images.length} photos`
                : `${images.length} photo${images.length === 1 ? '' : 's'}${albumCount ? ` · ${albumCount} album${albumCount === 1 ? '' : 's'}` : ''}`}
            </p>
          </div>
          <div className="gallery-sort" role="radiogroup" aria-label="Order">
            {SORTS.map((opt) => (
              <button key={opt.id} type="button" role="radio" aria-checked={sort === opt.id}
                className={`gallery-sort__btn${sort === opt.id ? ' is-active' : ''}`} onClick={() => setSort(opt.id)}>
                <opt.Icon size={13} /><span>{opt.label}</span>
              </button>
            ))}
          </div>
          {filtered && (
            <div className="gallery-filters">
              {currentTag !== ALL_TAG && (
                <button type="button" className="gallery-chip" onClick={() => switchTag(ALL_TAG)} aria-label={`Remove album filter ${currentTag}`}>
                  <span className="gallery-tag-dot" style={{ width: 9, height: 9, background: tagColour[currentTag] }} aria-hidden="true" />
                  {currentTag}<FiX size={13} />
                </button>
              )}
              {searchQuery && <span className="gallery-chip gallery-chip--static">“{searchQuery}”</span>}
            </div>
          )}
        </header>

        {missingPhoto && (
          <p className="gallery-notice" role="status">
            That photo isn’t in the gallery any more. <button type="button" onClick={() => navigate('/gallery', { replace: true })}>Dismiss</button>
          </p>
        )}

        {/* Grid */}
        {loading ? (
          <div className="gallery-grid" aria-busy="true">
            {Array.from({ length: columnCount }, (_, c) => (
              <div key={c} className="gallery-col">
                {[1.3, 0.8, 1.5, 1].map((r, i) => <div key={i} className="gallery-skel" style={{ aspectRatio: c % 2 ? 2.3 - r : r }} />)}
              </div>
            ))}
          </div>
        ) : filteredImages.length === 0 ? (
          <div className="gallery-empty">
            <FiImage />
            <p>{searchQuery ? `No photos match “${searchQuery}”.` : 'No photos here yet.'}</p>
            {searchQuery && <span>Try a place, an event or a person’s name.</span>}
            {currentTag !== ALL_TAG && (
              <button type="button" className="gallery-chip" onClick={() => switchTag(ALL_TAG)}>Look in all photos</button>
            )}
          </div>
        ) : (
          <div className="gallery-grid">
            {columns.map((col, c) => (
              <div key={c} className="gallery-col">
                {col.map((image) => {
                  const r = reactions.state(image.id)
                  return (
                    <ImageCard
                      key={image.id}
                      image={image}
                      liked={r.liked}
                      likes={r.likes}
                      compact={columnCount > 1 && typeof window !== 'undefined' && window.innerWidth < 640}
                      onLike={() => toggleLike(image)}
                      onShare={() => openShare(image)}
                      onOpen={() => openModal(image)}
                    />
                  )
                })}
              </div>
            ))}
          </div>
        )}

        {!loading && filteredImages.length > 0 && (
          <p className="gallery-count">
            {filtered ? `${filteredImages.length} of ${images.length} photos` : `That’s all ${images.length} photo${images.length === 1 ? '' : 's'}`}
          </p>
        )}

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
          images={modalSet}
          onClose={closeModal}
          onNavigate={handleNavigate}
          liked={reactions.state(modalImage.id).liked}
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
