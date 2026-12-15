/** Bunyi notifikasi (Web Audio, tanpa file). Browser baru mengizinkan suara setelah layar disentuh/diklik. */
let ctx: AudioContext | null = null

function audio() {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return null
    ctx = new AC()
  }
  return ctx
}

/** Panggil dari klik/sentuhan pertama agar suara diizinkan. */
export function unlockSound() {
  const a = audio()
  if (a?.state === 'suspended') void a.resume()
  return a?.state === 'running'
}

export const soundReady = () => audio()?.state === 'running'

/** Dua nada pendek. kind: 'new' = pesanan baru (dapur), 'ready' = siap diantar (kasir), 'cancel' = dibatalkan. */
export function playAlert(kind: 'new' | 'ready' | 'cancel' = 'new') {
  const a = audio()
  if (!a || a.state !== 'running') return
  const tones = kind === 'ready' ? [660, 990] : kind === 'cancel' ? [520, 330, 520] : [880, 1175, 880]
  let t = a.currentTime
  for (const f of tones) {
    const o = a.createOscillator()
    const g = a.createGain()
    o.type = 'sine'
    o.frequency.value = f
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22)
    o.connect(g).connect(a.destination)
    o.start(t)
    o.stop(t + 0.24)
    t += 0.26
  }
}
