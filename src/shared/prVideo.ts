import { toPng } from 'html-to-image'
import { getAudio, playImpacts } from '../lib/sfx'

/**
 * Graba la animación del récord como vídeo (con sonido) para compartirla.
 * Se fotografía la portada por capas (fondo y cada texto por separado) y se
 * vuelve a animar en un canvas con los mismos tiempos, mientras MediaRecorder graba.
 */
export type Timing = { start: number; step: number; pieceDur: number; bgDur: number }

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
type K = [number, number, number, number, number, number] // t, scale, tx, ty, opacity, blur
// Mismos fotogramas clave que @keyframes slam / magBg del CSS
const SLAM: K[] = [[0, 3.2, 0, 0, 0, 3], [.38, .93, 0, 0, 1, 0], [.48, 1.03, -5, 3, 1, 0], [.58, 1.015, 5, -3, 1, 0], [.68, 1, -4, 2, 1, 0], [.78, 1, 3, -1, 1, 0], [.88, 1, -1, 1, 1, 0], [1, 1, 0, 0, 1, 0]]
const BG: K[] = [[0, 1.12, 0, 0, 0, 0], [.4, .985, 0, 0, 1, 0], [.55, 1, -4, 3, 1, 0], [.7, 1, 4, -2, 1, 0], [.85, 1, -2, 1, 1, 0], [1, 1, 0, 0, 1, 0]]
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3)
function at(keys: K[], p: number) {
  if (p <= 0) return keys[0]!
  if (p >= 1) return keys[keys.length - 1]!
  let i = 0
  while (keys[i + 1]![0] < p) i++
  const a = keys[i]!, b = keys[i + 1]!
  const t = (p - a[0]) / (b[0] - a[0])
  const e = i === 0 ? easeOut(t) : t
  return a.map((v, j) => j === 0 ? p : lerp(v, b[j]!, e)) as K
}

async function img(url: string) {
  const im = new Image(); im.src = url; await im.decode(); return im
}

export async function recordPrVideo(mag: HTMLElement, timing: Timing, sound: { times: number[]; bigAt: number }, onProgress: (p: number) => void): Promise<File> {
  const rect = mag.getBoundingClientRect()
  const ratio = Math.min(2, 1080 / rect.width)
  const opts = { pixelRatio: ratio, cacheBust: true, filter: (n: HTMLElement) => !n.classList?.contains('no-capture') }
  const pieces = [...mag.querySelectorAll<HTMLElement>('.slam')]

  // 1) Capas
  mag.dataset.cap = 'base'
  await toPng(mag, opts) // primera pasada: carga fuentes (iPhone)
  const base = await img(await toPng(mag, opts))
  onProgress(10)
  const layers: { im: HTMLImageElement; cx: number; cy: number }[] = []
  mag.dataset.cap = 'piece'
  for (let i = 0; i < pieces.length; i++) {
    const el = pieces[i]!
    el.dataset.on = '1'
    const r = el.getBoundingClientRect()
    layers.push({ im: await img(await toPng(mag, { ...opts, backgroundColor: 'transparent' })), cx: (r.left + r.width / 2 - rect.left) * ratio, cy: (r.top + r.height / 2 - rect.top) * ratio })
    delete el.dataset.on
    onProgress(10 + Math.round(((i + 1) / pieces.length) * 40))
  }
  delete mag.dataset.cap

  // 2) Canvas + grabación
  const W = base.naturalWidth, H = base.naturalHeight
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H
  const g = cv.getContext('2d')!
  const fps = 30
  const stream = cv.captureStream(fps)
  // El sonido se manda a los altavoces y también a la pista de audio del vídeo
  let dest: MediaStreamAudioDestinationNode | null = null
  try {
    dest = getAudio().createMediaStreamDestination()
    dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t))
  } catch { dest = null }
  const mime = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m)) ?? ''
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 6_000_000 } : undefined)
  const chunks: Blob[] = []
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
  const done = new Promise<void>((res) => { rec.onstop = () => res() })

  const total = timing.start + (pieces.length) * timing.step + timing.pieceDur + 1.6
  const draw = (t: number) => {
    g.fillStyle = '#02040c'; g.fillRect(0, 0, W, H)
    const drawLayer = (im: HTMLImageElement, k: K, cx: number, cy: number) => {
      if (k[4] <= 0) return
      g.save()
      g.globalAlpha = k[4]
      if (k[5] > 0.2) g.filter = `blur(${k[5] * ratio}px)`
      g.translate(cx + k[2] * ratio, cy + k[3] * ratio)
      g.scale(k[1], k[1])
      g.drawImage(im, -cx, -cy)
      g.restore()
    }
    drawLayer(base, at(BG, (t - timing.start) / timing.bgDur), W / 2, H / 2)
    layers.forEach((l, i) => drawLayer(l.im, at(SLAM, (t - (timing.start + (i + 1) * timing.step)) / timing.pieceDur), l.cx, l.cy))
  }

  draw(0)
  rec.start(250)
  playImpacts(sound.times, sound.bigAt, dest ?? undefined)
  const t0 = performance.now()
  await new Promise<void>((res) => {
    const tick = () => {
      const t = (performance.now() - t0) / 1000
      draw(t)
      onProgress(50 + Math.min(49, Math.round((t / total) * 49)))
      if (t >= total) return res()
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  rec.stop()
  await done
  stream.getTracks().forEach((t) => t.stop())
  const type = (rec.mimeType || mime || 'video/webm').split(';')[0]!
  const ext = type.includes('mp4') ? 'mp4' : 'webm'
  return new File(chunks, `nuevo-record.${ext}`, { type })
}
