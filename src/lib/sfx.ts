/**
 * Sonidos de la celebración de récord, generados con Web Audio (sin archivos).
 * - Golpe: un "thump" grave y corto para cada texto que cae.
 * - Gran golpe: impacto más fuerte con chispazo, para la palabra RÉCORD.
 */
let ctx: AudioContext | null = null

function audio() {
  if (!ctx) ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)()
  return ctx
}

/** Llamar dentro de un toque del usuario (iPhone no deja sonar audio sin él). */
export function unlockAudio() {
  try {
    const c = audio()
    if (c.state === 'suspended') void c.resume()
    // Un silencio mínimo termina de "desbloquear" el audio en iOS
    const b = c.createBuffer(1, 1, 22050), s = c.createBufferSource()
    s.buffer = b; s.connect(c.destination); s.start(0)
  } catch { /* sin audio */ }
}

/* Sonido personalizado (lo sube cada usuario en su perfil) */
let custom: { path: string; buf: AudioBuffer } | null = null
export async function loadCustomSound(path: string | null | undefined, urlFor: (p: string) => Promise<string>) {
  if (!path) { custom = null; return null }
  if (custom?.path === path) return custom.buf
  try {
    const data = await (await fetch(await urlFor(path))).arrayBuffer()
    const buf = await audio().decodeAudioData(data)
    custom = { path, buf }
    return buf
  } catch { custom = null; return null }
}
/** Reproduce un sonido (máx. 4 s), p. ej. para probarlo en el perfil. */
export function playBuffer(buf: AudioBuffer, when = 0) {
  const c = audio()
  if (c.state === 'suspended') void c.resume()
  const s = c.createBufferSource(), g = c.createGain()
  s.buffer = buf; s.connect(g).connect(c.destination)
  const t = c.currentTime + when
  g.gain.setValueAtTime(1, t + Math.min(buf.duration, 4) - 0.15)
  g.gain.linearRampToValueAtTime(0, t + Math.min(buf.duration, 4))
  s.start(t); s.stop(t + Math.min(buf.duration, 4))
}

let noise: AudioBuffer | null = null
function noiseBuf(c: AudioContext) {
  if (noise) return noise
  noise = c.createBuffer(1, c.sampleRate * 0.6, c.sampleRate)
  const d = noise.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  return noise
}

function thump(c: AudioContext, out: AudioNode, t: number, big: boolean) {
  // Cuerpo grave: tono que cae rápido
  const o = c.createOscillator(), g = c.createGain()
  o.type = 'sine'
  o.frequency.setValueAtTime(big ? 170 : 140, t)
  o.frequency.exponentialRampToValueAtTime(big ? 38 : 50, t + (big ? 0.35 : 0.18))
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(big ? 1 : 0.7, t + 0.008)
  g.gain.exponentialRampToValueAtTime(0.0001, t + (big ? 0.55 : 0.25))
  o.connect(g).connect(out); o.start(t); o.stop(t + 0.6)

  // Golpe seco: ruido filtrado muy corto
  const n = c.createBufferSource(), f = c.createBiquadFilter(), ng = c.createGain()
  n.buffer = noiseBuf(c)
  f.type = 'lowpass'; f.frequency.value = big ? 2600 : 1400
  ng.gain.setValueAtTime(big ? 0.55 : 0.35, t)
  ng.gain.exponentialRampToValueAtTime(0.0001, t + (big ? 0.22 : 0.09))
  n.connect(f).connect(ng).connect(out); n.start(t); n.stop(t + 0.3)

  if (big) {
    // Chispazo brillante que se apaga despacio
    const h = c.createBufferSource(), hf = c.createBiquadFilter(), hg = c.createGain()
    h.buffer = noiseBuf(c)
    hf.type = 'highpass'; hf.frequency.value = 5000
    hg.gain.setValueAtTime(0.0001, t)
    hg.gain.exponentialRampToValueAtTime(0.22, t + 0.01)
    hg.gain.exponentialRampToValueAtTime(0.0001, t + 0.6)
    h.connect(hf).connect(hg).connect(out); h.start(t); h.stop(t + 0.6)
  }
}

/** Programa los golpes. `times` en segundos desde ahora; `bigAt` = índice del gran golpe. */
export function playImpacts(times: number[], bigAt: number) {
  try {
    const c = audio()
    if (c.state === 'suspended') void c.resume()
    const comp = c.createDynamicsCompressor()
    const master = c.createGain(); master.gain.value = 0.9
    comp.connect(master).connect(c.destination)
    const t0 = c.currentTime + 0.02
    times.forEach((s, i) => {
      // Con sonido propio: en el golpe grande suena ese sonido (más un golpe normal debajo)
      const big = i === bigAt
      thump(c, comp, t0 + s, big && !custom)
      if (big && custom) playBuffer(custom.buf, t0 + s - c.currentTime)
    })
  } catch { /* sin audio */ }
}
