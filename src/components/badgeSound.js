/**
 * badgeSound — the sounds the badge's 8 keys make.
 *
 * Each key plays its uploaded clip (Admin → Media → Badge, stored on
 * Cloudinary) or, when none is uploaded or it can't be loaded, a built-in
 * piano-like note: C D E F G A B C, left to right.
 *
 * Web Audio rather than <audio> elements: presses play with no lag and
 * overlap like a real keyboard instead of cutting each other off. The
 * AudioContext is only created on the first press (a user gesture), which is
 * what browsers (Safari especially) require before any sound can play;
 * clips are downloaded ahead of time and decoded then.
 */

// C major scale from middle C (C4) up to C5.
const NOTES = [261.63, 293.66, 329.63, 349.23, 392.0, 440.0, 493.88, 523.25]
const MASTER = 0.5
const MAX_CLIP_SECONDS = 4 // longer uploads are faded out so a press never drones on

let ctx = null
let master = null
const raw = new Map()      // url -> Promise<ArrayBuffer | null>
const decoded = new Map()  // url -> Promise<AudioBuffer | null>

/**
 * Cloudinary serves audio in whatever format it was uploaded in; Safari can't
 * play ogg/webm. Asking for .mp3 makes Cloudinary convert it on the fly.
 */
export function playableUrl(url) {
  if (!url) return ''
  if (/^https:\/\/res\.cloudinary\.com\//.test(url) && !/\.(mp3|m4a|aac|mp4)(\?|$)/i.test(url)) {
    return url.replace(/(\.[a-z0-9]+)?(\?.*)?$/i, '.mp3$2')
  }
  return url
}

function audioContext() {
  if (ctx) return ctx
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return null
  ctx = new AC()
  master = ctx.createGain()
  master.gain.value = MASTER
  master.connect(ctx.destination)
  return ctx
}

/** Start downloading clips (no AudioContext needed yet). */
export function preloadSounds(urls) {
  for (const u of urls) {
    const url = playableUrl(u)
    if (!url || raw.has(url)) continue
    raw.set(url, fetch(url).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null))
  }
}

function bufferFor(url) {
  if (!decoded.has(url)) {
    if (!raw.has(url)) preloadSounds([url])
    decoded.set(url, raw.get(url).then((data) => {
      if (!data) return null
      // decodeAudioData detaches its input, so give it a copy (Safari also
      // wants the callback form, which the promise wrapper covers).
      return new Promise((resolve) => {
        try { ctx.decodeAudioData(data.slice(0), resolve, () => resolve(null)) } catch { resolve(null) }
      })
    }))
  }
  return decoded.get(url)
}

/** A short, soft, piano-like note. */
function playNote(freq) {
  const t = ctx.currentTime
  const out = ctx.createGain()
  out.gain.setValueAtTime(0.0001, t)
  out.gain.exponentialRampToValueAtTime(0.6, t + 0.008)
  out.gain.exponentialRampToValueAtTime(0.18, t + 0.25)
  out.gain.exponentialRampToValueAtTime(0.0001, t + 1.4)

  const tone = ctx.createBiquadFilter()
  tone.type = 'lowpass'
  tone.frequency.setValueAtTime(freq * 6, t)
  tone.frequency.exponentialRampToValueAtTime(freq * 2, t + 0.8)
  tone.connect(out)
  out.connect(master)

  // Fundamental plus a couple of quieter overtones for a warmer sound.
  ;[[1, 'triangle', 1], [2, 'sine', 0.35], [3, 'sine', 0.12]].forEach(([mult, type, level]) => {
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = type
    osc.frequency.value = freq * mult
    g.gain.value = level
    osc.connect(g).connect(tone)
    osc.start(t)
    osc.stop(t + 1.5)
  })
}

function playBuffer(buffer) {
  const t = ctx.currentTime
  const src = ctx.createBufferSource()
  const g = ctx.createGain()
  src.buffer = buffer
  src.connect(g).connect(master)
  if (buffer.duration > MAX_CLIP_SECONDS) {
    g.gain.setValueAtTime(1, t + MAX_CLIP_SECONDS - 0.3)
    g.gain.linearRampToValueAtTime(0.0001, t + MAX_CLIP_SECONDS)
    src.stop(t + MAX_CLIP_SECONDS)
  }
  src.start(t)
}

/**
 * Play key i (0–7). Call from a click / key press so the browser allows it.
 * Resolves to 'clip', 'note', or 'off' when sound can't play at all.
 */
export async function playKey(i, url) {
  if (!audioContext()) return 'off'
  if (ctx.state === 'suspended') { try { await ctx.resume() } catch { /* still locked */ } }
  if (ctx.state !== 'running') return 'off'
  const clip = playableUrl(url)
  const buffer = clip ? await bufferFor(clip) : null
  if (buffer) { playBuffer(buffer); return 'clip' }
  playNote(NOTES[((i % NOTES.length) + NOTES.length) % NOTES.length])
  return 'note'
}
