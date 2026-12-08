/**
 * Data saver (Settings → Data usage): ask Cloudinary for a smaller,
 * more compressed copy of an uploaded image. Other URLs (local /media files,
 * built-in placeholders) are returned unchanged.
 *
 *   lightImage(url, 600)  →  …/image/upload/f_auto,q_auto:eco,w_600/…
 */
export function lightImage(url, width = 800) {
  if (typeof url !== 'string' || !url.includes('res.cloudinary.com') || !url.includes('/image/upload/')) return url
  if (/\/image\/upload\/[^/]*(q_auto|w_\d)/.test(url)) return url // already transformed
  return url.replace('/image/upload/', `/image/upload/f_auto,q_auto:eco,c_limit,w_${width}/`)
}
