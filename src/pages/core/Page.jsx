import React, { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from 'react'
import { useOutletContext, useSearchParams } from 'react-router-dom'
import { FaBookmark } from 'react-icons/fa'
import { FiArrowUp, FiBookmark, FiClock, FiImage, FiSearch, FiTrendingUp, FiX } from 'react-icons/fi'
import { Icons } from '../../assets/icons'
import { galleryImages as FALLBACK_POSTS } from '../../routes/galleryImages'
import API from '../../config/api'
import SignInGateModal from '../../components/SignInGateModal'
import useIsGuest from '../../hooks/useIsGuest'
import useReactions from '../../hooks/useReactions'
import useComments from '../../hooks/useComments'
import { useSettings } from '../../contexts/SettingsContext.jsx'
import { lightImage } from '../../config/imageQuality'
import '../../styles/core/Page.css'


const fullDate = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

// "5m ago", "3h ago", "4d ago", then a short date. Future or unknown dates fall back to the text as given.
function relativeTime(ms, fallback) {
  if (!ms) return fallback || ''
  const mins = Math.round((Date.now() - ms) / 60000)
  if (mins < 0) return fallback || fullDate(ms)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.round(hours / 24)
  if (days < 7) return `${days}d ago`
  const sameYear = new Date(ms).getFullYear() === new Date().getFullYear()
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })
}

// Accepts both the old static shape and the MongoDB PagePost shape
function normalise(post) {
  const id = post._id || post.id
  const parsed = Date.parse(post.publishedAt || post.date || '')
  const timestamp = Number.isNaN(parsed) ? null : parsed
  return {
    ...post,
    id,
    src: post.coverImage?.startsWith('/media/') ? `${API}${post.coverImage}` : (post.coverImage || post.src),
    // DB posts keep their text in body/excerpt; the static fallback uses description.
    description: post.description || post.body || post.excerpt || '',
    publisher: post.author || post.publisher,
    avatar: post.authorAvatar?.startsWith('/media/') ? `${API}${post.authorAvatar}` : (post.authorAvatar || post.avatar || null),
    timestamp,
    date: timestamp ? fullDate(timestamp) : post.date,
    likeCountInitial: post.likeCount || 0,
    saveCountInitial: post.saveCount || 0,
    shareCountInitial: post.shareCount || 0,
    comments: (post.comments || []).map(c => ({
      id: c._id || c.id,
      author: c.authorName || c.author,
      avatar: c.authorAvatar?.startsWith('/media/') ? `${API}${c.authorAvatar}` : (c.authorAvatar || c.avatar || null),
      text: c.text,
      time: c.createdAt ? relativeTime(Date.parse(c.createdAt)) : (c.time || 'just now'),
    })),
  }
}

const postLink = (id) => `${window.location.origin}/page?post=${encodeURIComponent(id)}`

function Avatar({ src, name, size = 36 }) {
  const initials = name ? name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase() : '?'
  const [errored, setErrored] = useState(false)

  if (src && !errored) {
    return (
      <img
        src={src}
        alt={name}
        className="post-avatar"
        style={{ width: size, height: size }}
        onError={() => setErrored(true)}
      />
    )
  }
  return (
    <div className="post-avatar post-avatar--initials" style={{ width: size, height: size, fontSize: size * 0.36 }}>
      {initials}
    </div>
  )
}

// The cover image: fades in once loaded, shows a placeholder if it fails,
// and likes the post on a double tap / double click (with a heart burst).
function PostImage({ src, alt, onDoubleTap }) {
  const [state, setState] = useState('loading')   // loading | ready | error
  const [burst, setBurst] = useState(0)
  const lastTap = useRef(0)

  const handleTap = () => {
    const now = Date.now()
    if (now - lastTap.current < 320) {
      lastTap.current = 0
      setBurst(b => b + 1)
      onDoubleTap()
    } else {
      lastTap.current = now
    }
  }

  return (
    <div className={`post-image-wrap post-image-wrap--${state}`} onClick={handleTap}>
      {state === 'error' ? (
        <div className="post-image-fallback">
          <FiImage aria-hidden="true" />
          <span>Image unavailable</span>
        </div>
      ) : (
        <img
          src={src}
          alt={alt}
          className="post-image"
          loading="lazy"
          draggable={false}
          onLoad={() => setState('ready')}
          onError={() => setState('error')}
        />
      )}
      {burst > 0 && (
        <span key={burst} className="post-heart-burst" aria-hidden="true">
          <Icons.heartFill />
        </span>
      )}
    </div>
  )
}

// Description clamped to three lines, with "more" only when it actually overflows.
function Caption({ post }) {
  const [expanded, setExpanded] = useState(false)
  const [overflows, setOverflows] = useState(false)
  const descRef = useRef(null)

  useLayoutEffect(() => {
    const el = descRef.current
    if (!el || expanded) return
    const measure = () => setOverflows(el.scrollHeight > el.clientHeight + 1)
    measure()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [post.description, expanded])

  return (
    <div className="post-caption">
      <span className="post-caption__author">{post.publisher}</span>
      {' '}
      <span className="post-caption__title">{post.title}</span>
      {post.description && (
        <>
          <p ref={descRef} className={`post-caption__desc${expanded ? '' : ' post-caption__desc--clamped'}`}>
            {post.description}
          </p>
          {(overflows || expanded) && (
            <button type="button" className="post-caption__more" onClick={() => setExpanded(v => !v)}>
              {expanded ? 'less' : 'more'}
            </button>
          )}
        </>
      )}
    </div>
  )
}

function PostCard({ post, highlighted, liked, saved, likeCount, saveCount, shareCount, commentCount: serverCommentCount, onCommentCount, onLike, onSave, onShare, onGuestComment }) {
  const { settings } = useSettings()
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [commentInput, setCommentInput] = useState('')
  const [likePop, setLikePop] = useState(false)
  const inputRef = useRef(null)
  const { comments: localComments, loading: commentsLoading, error: commentError, add, remove, canDelete } =
    useComments('posts', post, { open: commentsOpen, onCount: onCommentCount })

  const submitComment = async () => {
    if (onGuestComment) { onGuestComment(); return }
    const text = commentInput.trim()
    if (!text) return
    if (await add(text)) setCommentInput('')
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      submitComment()
    }
  }

  const toggleComments = () => {
    if (!commentsOpen) setTimeout(() => inputRef.current?.focus(), 120)
    setCommentsOpen(!commentsOpen)
  }

  const like = () => {
    if (!liked) setLikePop(true)
    onLike()
  }

  // A double tap only ever likes (never unlikes), like most photo feeds.
  const doubleTapLike = () => {
    if (!liked) like()
    else setLikePop(true)
  }

  const commentCount = Math.max(localComments.length, serverCommentCount || 0)

  return (
    <article className={`post-card${highlighted ? ' post-card--highlight' : ''}`} id={`post-${post.id}`} data-post-id={post.id}>
      {/* ── Header ── */}
      <div className="post-header">
        <Avatar src={post.avatar} name={post.publisher} size={40} />
        <div className="post-header__meta">
          <span className="post-author">{post.publisher}</span>
          <span className="post-date">
            <time dateTime={post.timestamp ? new Date(post.timestamp).toISOString() : undefined} title={post.date}>
              {relativeTime(post.timestamp, post.date)}
            </time>
            {post.location ? ` · ${post.location}` : ''}
          </span>
        </div>
      </div>

      {/* ── Image ── */}
      <PostImage
        src={settings.dataSaver ? lightImage(post.src, 800) : post.src}
        alt={post.title}
        onDoubleTap={doubleTapLike}
      />

      {/* ── Action bar ── */}
      <div className="post-actions">
        <div className="post-actions__left">
          <div className="post-action-group">
            <button
              className={`post-action-btn${liked ? ' post-action-btn--liked' : ''}${likePop ? ' post-action-btn--pop' : ''}`}
              onClick={like}
              onAnimationEnd={() => setLikePop(false)}
              aria-label={liked ? 'Unlike' : 'Like'}
              aria-pressed={liked}
            >
              {liked ? <Icons.heartFill /> : <Icons.heart />}
            </button>
            <span className="post-action-count">{likeCount}</span>
          </div>
          <div className="post-action-group">
            <button
              className={`post-action-btn${commentsOpen ? ' post-action-btn--active' : ''}`}
              onClick={toggleComments}
              aria-label="Comments"
              aria-expanded={commentsOpen}
            >
              <Icons.comment />
            </button>
            <span className="post-action-count">{commentCount}</span>
          </div>
          <div className="post-action-group">
            <button className="post-action-btn" onClick={onShare} aria-label="Share">
              <Icons.share />
            </button>
            <span className="post-action-count">{shareCount}</span>
          </div>
        </div>
        <div className="post-action-group post-action-group--right">
          <span className="post-action-count">{saveCount}</span>
          <button
            className={`post-action-btn${saved ? ' post-action-btn--saved' : ''}`}
            onClick={onSave}
            aria-label={saved ? 'Unsave' : 'Save'}
            aria-pressed={saved}
          >
            {saved ? <FaBookmark /> : <Icons.bookmark />}
          </button>
        </div>
      </div>

      {/* ── Caption ── */}
      <Caption post={post} />

      {/* ── Comments ── */}
      {commentCount > 0 && !commentsOpen && (
        <button type="button" className="post-comments-peek" onClick={toggleComments}>
          View {commentCount === 1 ? '1 comment' : `all ${commentCount} comments`}
        </button>
      )}
      <div className={`post-comments${commentsOpen ? ' post-comments--open' : ''}`}>
        <div className="post-comments__list">
          {commentsLoading && <p className="post-comments__empty">Loading comments…</p>}
          {!commentsLoading && localComments.length === 0 && (
            <p className="post-comments__empty">No comments yet. Start the conversation.</p>
          )}
          {commentError && <p className="post-comments__empty" role="alert">{commentError}</p>}
          {localComments.map((c) => (
            <div key={c.id} className="post-comment">
              <Avatar src={c.avatar} name={c.author} size={28} />
              <div className="post-comment__body">
                <span className="post-comment__author">{c.author}</span>
                {' '}
                <span className="post-comment__text">{c.text}</span>
                <span className="post-comment__time">{c.time}</span>
                {canDelete(c) && (
                  <button type="button" className="post-comment__delete" onClick={() => remove(c.id)} aria-label="Delete comment">
                    Delete
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
        <div className="post-comment-input">
          <Avatar src={null} name="You" size={28} />
          <input
            ref={inputRef}
            type="text"
            className="post-comment-input__field"
            placeholder="Add a comment…"
            value={commentInput}
            onChange={e => setCommentInput(e.target.value)}
            onKeyDown={handleKeyDown}
          />
          <button
            className="post-comment-input__send"
            onClick={submitComment}
            disabled={!commentInput.trim()}
            aria-label="Post comment"
          >
            <Icons.send />
          </button>
        </div>
      </div>
    </article>
  )
}

function PostSkeleton() {
  return (
    <div className="post-card post-card--skeleton" aria-hidden="true">
      <div className="post-header">
        <span className="skel skel--circle" />
        <div className="post-header__meta">
          <span className="skel skel--line" style={{ width: 140 }} />
          <span className="skel skel--line skel--thin" style={{ width: 90 }} />
        </div>
      </div>
      <span className="skel skel--image" />
      <div className="post-caption">
        <span className="skel skel--line" style={{ width: '70%' }} />
        <span className="skel skel--line skel--thin" style={{ width: '90%' }} />
      </div>
    </div>
  )
}

function ShareDialog({ post, onClose, onCopied, onShared }) {
  const url = postLink(post.id)

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const share = (platform) => {
    const text = `Check out: ${post.title}`
    const urls = {
      facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
      twitter: `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`,
      whatsapp: `https://wa.me/?text=${encodeURIComponent(text + ' ' + url)}`,
    }
    if (platform === 'copy') {
      navigator.clipboard?.writeText(url).then(onCopied, () => {})
      onShared('copy')
      onClose()
      return
    }
    if (urls[platform]) window.open(urls[platform], '_blank', 'noopener')
    onShared(platform)
    onClose()
  }

  return (
    <div className="page-share-overlay" onClick={onClose}>
      <div className="page-share-dialog" role="dialog" aria-modal="true" aria-label="Share post" onClick={e => e.stopPropagation()}>
        <button className="page-share-dialog__close" onClick={onClose} aria-label="Close">
          <Icons.close />
        </button>
        <h3 className="page-share-dialog__title">Share post</h3>
        <div className="page-share-preview">
          {post.src && <img src={post.src} alt="" />}
          <div>
            <strong>{post.title}</strong>
            <span>{post.publisher}</span>
          </div>
        </div>
        <div className="page-share-dialog__options">
          <button className="page-share-option" onClick={() => share('facebook')}>
            <Icons.facebook /><span>Facebook</span>
          </button>
          <button className="page-share-option" onClick={() => share('twitter')}>
            <Icons.twitter /><span>Twitter</span>
          </button>
          <button className="page-share-option" onClick={() => share('whatsapp')}>
            <Icons.share /><span>WhatsApp</span>
          </button>
          <button className="page-share-option" onClick={() => share('copy')}>
            <Icons.link /><span>Copy link</span>
          </button>
        </div>
      </div>
    </div>
  )
}

function EmptyState({ icon, title, children, action }) {
  const Icon = icon
  return (
    <div className="page-empty">
      <span className="page-empty__icon"><Icon aria-hidden="true" /></span>
      <p className="page-empty__title">{title}</p>
      {children && <p className="page-empty__text">{children}</p>}
      {action}
    </div>
  )
}

const TABS = [
  { id: 'latest', label: 'Latest', Icon: FiClock },
  { id: 'popular', label: 'Popular', Icon: FiTrendingUp },
  { id: 'saved', label: 'Saved', Icon: FiBookmark },
]

// Touch screens get the phone's own share sheet; everything else gets our dialog.
const prefersNativeShare = () =>
  typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  && window.matchMedia?.('(pointer: coarse)').matches

export default function Page() {
  const { setSideMenu, setNotchText, setSearchConfig } = useOutletContext()
  const isGuest = useIsGuest()
  const [searchParams, setSearchParams] = useSearchParams()
  const [posts, setPosts] = useState([])
  const [loading, setLoading] = useState(true)
  const [gateAction, setGateAction] = useState(null)
  const [sharePost, setSharePost] = useState(null)
  const [tab, setTab] = useState('latest')
  const [searchQuery, setSearchQuery] = useState('')
  const [highlightId, setHighlightId] = useState(null)
  const [showTop, setShowTop] = useState(false)
  const [toast, setToast] = useState('')
  const scrollRef = useRef(null)
  const clearInputRef = useRef(null)
  const toastTimer = useRef(null)

  useEffect(() => {
    setNotchText('Page')
    setSearchConfig({
      visible: true,
      placeholder: 'Search posts…',
      Icon: Icons.search,
      handler: (q) => setSearchQuery(q.trim().toLowerCase()),
      clearInputRef,
    })
    setSideMenu([
      { title: 'Home', to: '/', icon: Icons.home },
      { title: 'Gallery', to: '/gallery', icon: Icons.gallery },
      { title: 'Library', to: '/library', icon: Icons.library },
      { title: 'Shop', to: '/pta-shop', icon: Icons.shopping },
      { title: 'Map', to: '/map', icon: Icons.map },
      { title: 'Page', to: '/page', icon: Icons.page },
      { title: 'About', to: '/about', icon: Icons.about },
      { title: 'Settings', to: '/settings', icon: Icons.settings },
    ])
  }, [setSideMenu, setNotchText, setSearchConfig])

  // Fetch posts from API, fall back to static file if backend is down
  useEffect(() => {
    let cancelled = false
    fetch(`${API}/api/posts`)
      .then(r => r.ok ? r.json() : Promise.reject())
      // No real posts yet → show the built-in placeholders (same rule as the admin page)
      .then(data => { if (!cancelled) setPosts((Array.isArray(data) && data.length ? data : FALLBACK_POSTS).map(normalise)) })
      .catch(() => { if (!cancelled) setPosts(FALLBACK_POSTS.map(normalise)) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  useEffect(() => () => clearTimeout(toastTimer.current), [])

  const showToast = useCallback((text) => {
    setToast(text)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), 2200)
  }, [])

  // Likes / saves / shares are stored per user on the server (hooks/useReactions).
  const reactions = useReactions('posts', posts, { signedIn: !isGuest })
  const savedIds = useMemo(() => new Set(reactions.savedIds.map(String)), [reactions.savedIds])

  // A shared link (/page?post=<id>) scrolls to that post and highlights it.
  const linkedId = searchParams.get('post')
  useEffect(() => {
    if (loading || !linkedId) return
    const el = document.getElementById(`post-${linkedId}`)
    if (!el) return
    setTab('latest')
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    setHighlightId(linkedId)
    setSearchParams((p) => { p.delete('post'); return p }, { replace: true })
  }, [loading, linkedId, setSearchParams])

  useEffect(() => {
    if (!highlightId) return
    // Images above the post may still be loading and push it down: settle the scroll again.
    const settle = () => document.getElementById(`post-${highlightId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    const timers = [setTimeout(settle, 700), setTimeout(settle, 1500), setTimeout(() => setHighlightId(null), 2600)]
    return () => timers.forEach(clearTimeout)
  }, [highlightId])

  const onScroll = (e) => {
    const next = e.currentTarget.scrollTop > 900
    if (next !== showTop) setShowTop(next)
  }

  const scrollToTop = () => scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })

  const chooseTab = (id) => {
    setTab(id)
    scrollToTop()
  }

  const clearSearch = () => {
    setSearchQuery('')
    clearInputRef.current?.()
  }

  const toggleLike = useCallback((id) => {
    if (isGuest) { setGateAction('like'); return }
    reactions.toggleLike(id)
  }, [isGuest, reactions])

  const toggleSave = useCallback((id) => {
    if (isGuest) { setGateAction('save'); return }
    const wasSaved = reactions.state(id).saved
    reactions.toggleSave(id)
    showToast(wasSaved ? 'Removed from Saved' : 'Saved')
  }, [isGuest, reactions, showToast])

  const handleShare = useCallback((post) => {
    if (isGuest) { setGateAction('share'); return }
    if (prefersNativeShare()) {
      navigator.share({ title: post.title, text: post.description || post.title, url: postLink(post.id) })
        .then(() => reactions.recordShare(post.id, 'native'))
        .catch(() => {})   // the user closed the share sheet
      return
    }
    setSharePost(post)
  }, [isGuest, reactions])

  const visiblePosts = useMemo(() => {
    let list = posts
    if (searchQuery) {
      list = list.filter(p =>
        [p.title, p.publisher, p.description, p.location, p.category]
          .some(v => v && String(v).toLowerCase().includes(searchQuery))
      )
    }
    if (tab === 'saved') return list.filter(p => savedIds.has(String(p.id)))
    if (tab === 'popular') {
      const score = (p) => {
        const s = reactions.state(p.id)
        return s.likes * 2 + s.comments * 3 + s.shares * 4 + s.saves * 3
      }
      return [...list].sort((a, b) => score(b) - score(a))
    }
    // Latest: newest first; posts without a date keep their place at the end.
    return [...list].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
  }, [posts, searchQuery, tab, savedIds, reactions])

  const renderEmpty = () => {
    if (tab === 'saved' && isGuest) {
      return (
        <EmptyState icon={FiBookmark} title="Keep posts for later"
          action={<button type="button" className="page-empty__btn" onClick={() => setGateAction('save')}>Sign in to save posts</button>}>
          Sign in and tap the bookmark on any post to find it here.
        </EmptyState>
      )
    }
    if (searchQuery) {
      return (
        <EmptyState icon={FiSearch} title={`No posts match “${searchQuery}”`}
          action={<button type="button" className="page-empty__btn" onClick={clearSearch}>Clear search</button>}>
          {tab === 'saved' ? 'Try your whole feed instead of only saved posts.' : 'Try a name, a place or another word.'}
        </EmptyState>
      )
    }
    if (tab === 'saved') {
      return (
        <EmptyState icon={FiBookmark} title="Nothing saved yet"
          action={<button type="button" className="page-empty__btn" onClick={() => chooseTab('latest')}>Browse the feed</button>}>
          Tap the bookmark on any post to keep it here.
        </EmptyState>
      )
    }
    return <EmptyState icon={FiImage} title="No posts yet">New posts from the school will show up here.</EmptyState>
  }

  return (
    <div className="page-main">
      <div className="page-scroll" ref={scrollRef} onScroll={onScroll}>
        <div className="page-feed">
          <div className="page-toolbar" role="tablist" aria-label="Sort posts">
            {TABS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                className={`page-tab${tab === id ? ' page-tab--active' : ''}`}
                onClick={() => chooseTab(id)}
              >
                {React.createElement(Icon, { 'aria-hidden': true })}
                <span>{label}</span>
                {id === 'saved' && savedIds.size > 0 && <span className="page-tab__count">{savedIds.size}</span>}
              </button>
            ))}
          </div>

          {searchQuery && !loading && visiblePosts.length > 0 && (
            <div className="page-results">
              <span>
                {visiblePosts.length} {visiblePosts.length === 1 ? 'post' : 'posts'} for “{searchQuery}”
              </span>
              <button type="button" onClick={clearSearch} aria-label="Clear search"><FiX /> Clear</button>
            </div>
          )}

          {loading ? (
            <>
              <PostSkeleton />
              <PostSkeleton />
            </>
          ) : visiblePosts.length === 0 ? renderEmpty() : visiblePosts.map((post) => {
            const s = reactions.state(post.id)
            return (
              <PostCard
                key={post.id}
                post={post}
                highlighted={String(highlightId) === String(post.id)}
                liked={s.liked}
                saved={s.saved}
                likeCount={s.likes}
                saveCount={s.saves}
                shareCount={s.shares}
                commentCount={s.comments}
                onCommentCount={(n) => reactions.setCommentCount(post.id, n)}
                onLike={() => toggleLike(post.id)}
                onSave={() => toggleSave(post.id)}
                onShare={() => handleShare(post)}
                onGuestComment={isGuest ? () => setGateAction('comment') : null}
              />
            )
          })}

          {!loading && visiblePosts.length > 2 && (
            <p className="page-end">You’re all caught up</p>
          )}
        </div>
      </div>

      <button
        type="button"
        className={`page-top-btn${showTop ? ' page-top-btn--visible' : ''}`}
        onClick={scrollToTop}
        aria-label="Back to top"
        tabIndex={showTop ? 0 : -1}
      >
        <FiArrowUp />
      </button>

      <div className={`page-toast${toast ? ' page-toast--visible' : ''}`} role="status" aria-live="polite">{toast}</div>

      {sharePost && (
        <ShareDialog
          post={sharePost}
          onClose={() => setSharePost(null)}
          onCopied={() => showToast('Link copied')}
          onShared={(platform) => reactions.recordShare(sharePost.id, platform)}
        />
      )}
      {gateAction && <SignInGateModal action={gateAction} onClose={() => setGateAction(null)} />}
    </div>
  )
}
