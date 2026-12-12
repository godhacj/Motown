import React, { useState } from 'react'
import { Icons } from '../assets/icons'
import { FiMapPin, FiMaximize2 } from 'react-icons/fi'
import { useSettings } from '../contexts/SettingsContext.jsx'
import { lightImage } from '../config/imageQuality'

/**
 * One photo in the Gallery grid.
 * compact: narrow two-column phone layout (title and like only).
 */
export default function ImageCard({ image, liked, likes = 0, compact = false, onLike, onShare, onOpen }) {
  const [imgError, setImgError] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const { settings } = useSettings()

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen() }
  }
  const handleLike  = (e) => { e.stopPropagation(); onLike() }
  const handleShare = (e) => { e.stopPropagation(); onShare() }

  const HeartIcon = liked ? Icons.heartFill : Icons.heart
  const ShareIcon = Icons.share
  // Grid photos are shown small: ask Cloudinary for a lighter copy.
  const src = lightImage(image.src, settings.dataSaver ? 480 : compact ? 560 : 800)
  const ratio = Number(image.aspectRatio) > 0.2 ? Number(image.aspectRatio) : null

  return (
    <div
      className={`masonry-item${compact ? ' masonry-item--compact' : ''}${loaded || imgError ? ' is-loaded' : ratio ? ' is-reserved' : ''}`}
      tabIndex={0}
      role="button"
      aria-label={`View ${image.title}`}
      onClick={onOpen}
      onKeyDown={handleKeyDown}
      // Reserve the photo's shape before it loads so the grid doesn't jump.
      style={!loaded && !imgError && ratio ? { aspectRatio: ratio } : undefined}
    >
      {imgError ? (
        <div className="masonry-img-fallback">
          <Icons.gallery />
        </div>
      ) : (
        <img
          className="masonry-image"
          src={src}
          alt={image.title}
          loading="lazy"
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={() => setImgError(true)}
        />
      )}

      {/* Category chip — top-left */}
      {image.category && !compact && (
        <span className="masonry-category">{image.category}</span>
      )}

      {/* Liked / like count — stays visible */}
      {(liked || likes > 0) && (
        <span className={`masonry-likes${liked ? ' is-liked' : ''}`} aria-label={`${likes} like${likes === 1 ? '' : 's'}`}>
          <HeartIcon />{likes > 0 && <span>{likes}</span>}
        </span>
      )}

      {/* Overlay: always on touch screens, on hover elsewhere */}
      <div className="image-overlay">
        <div className="image-overlay__info">
          <p className="image-overlay__title">{image.title}</p>
          {image.location && !compact && (
            <p className="image-overlay__location">
              <FiMapPin size={11} />
              {image.location}
            </p>
          )}
        </div>

        <div className="image-overlay__actions" onClick={e => e.stopPropagation()}>
          <button
            className={`img-action-btn${liked ? ' img-action-btn--liked' : ''}`}
            onClick={handleLike}
            aria-label={liked ? 'Unlike' : 'Like'}
            aria-pressed={!!liked}
          >
            <HeartIcon />
          </button>
          {!compact && (
            <button className="img-action-btn" onClick={handleShare} aria-label="Share">
              <ShareIcon />
            </button>
          )}
        </div>

        <button
          className="masonry-expand-hint"
          onClick={(e) => { e.stopPropagation(); onOpen() }}
          aria-label="Open full view"
          tabIndex={-1}
        >
          <FiMaximize2 />
        </button>
      </div>
    </div>
  )
}
