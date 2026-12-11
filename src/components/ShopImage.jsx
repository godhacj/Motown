import React, { useState } from 'react'
import { FiShoppingBag, FiImage } from 'react-icons/fi'
import { mediaUrl } from './admin/adminUtils'
import '../styles/components/ShopImage.css'

// A shop photo that never shows as a broken image.
// - '/media/…' paths are served by the API, not the site, so they're resolved there.
// - While loading, the tile shimmers; once loaded the photo fades in.
// - If there is no photo, or it fails (a removed stock photo, a lost upload,
//   a blocked image host), a labelled placeholder tile is shown instead.
export default function ShopImage({ src, alt = '', className = '', label, variant = 'product', loading = 'lazy' }) {
  const url = mediaUrl(src)
  // Remember which URL loaded / failed, so a new src starts fresh with no effect.
  const [loaded, setLoaded] = useState('')
  const [failed, setFailed] = useState('')

  if (!url || failed === url) {
    const Icon = variant === 'banner' ? FiImage : FiShoppingBag
    const text = (label || alt || '').trim()
    return (
      <div className={`shop-img-fallback is-${variant} ${className}`} role="img" aria-label={alt || 'No photo'}>
        <Icon aria-hidden="true" />
        {variant !== 'thumb' && text && <span>{text}</span>}
      </div>
    )
  }

  return (
    <img
      src={url}
      alt={alt}
      loading={loading}
      decoding="async"
      className={`shop-img${loaded === url ? ' is-loaded' : ''} ${className}`}
      onLoad={() => setLoaded(url)}
      onError={() => setFailed(url)}
    />
  )
}
