/** The new-message chime (Settings → Notifications → Alert sound). */
// A soft two-note chime made on the fly — no audio file to download.
let audioCtx = null
export function playChime() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)()
    const t = audioCtx.currentTime
    ;[[880, 0], [1320, 0.12]].forEach(([freq, at]) => {
      const osc = audioCtx.createOscillator()
      const gain = audioCtx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.0001, t + at)
      gain.gain.exponentialRampToValueAtTime(0.18, t + at + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.28)
      osc.connect(gain).connect(audioCtx.destination)
      osc.start(t + at)
      osc.stop(t + at + 0.3)
    })
  } catch { /* audio unavailable */ }
}
