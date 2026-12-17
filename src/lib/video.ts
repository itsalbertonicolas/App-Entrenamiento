/**
 * Reduce un vídeo antes de enviarlo por el chat (máx. 720p, ~1,5 Mbps).
 * Se reproduce en segundo plano y se vuelve a grabar, así que tarda lo mismo que dura el vídeo.
 * Si el navegador no puede, se atasca o el resultado no es más pequeño, se envía el original.
 */
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

type ShrinkOpts = { always?: boolean; maxSide?: number; bitrate?: number }

/**
 * Prepara un vídeo para subirlo: MP4 (H.264 + AAC u Opus) de como mucho 720p, con el índice al principio para que
 * empiece a reproducirse sin descargarlo entero.
 * Primero lo intenta con el codificador del propio móvil (WebCodecs), que va mucho más rápido que reproducir el vídeo;
 * si el navegador no puede, usa el método antiguo (tarda lo que dura el vídeo) y, si tampoco, sube el original.
 * `always`: se convierte aunque ya sea pequeño (vídeos de la biblioteca, que se verán muchas veces).
 */
export async function shrinkVideo(file: File, onProgress?: (pct: number) => void, opts: ShrinkOpts = {}): Promise<Blob> {
  if (!file.type.startsWith('video/') && !/\.(mov|mp4|m4v|webm)$/i.test(file.name)) return file
  if (!opts.always && file.size < 8 * 1024 * 1024) return file
  const fast = await fastConvert(file, onProgress, opts).catch(() => null)
  if (fast) return fast.size < file.size || opts.always ? fast : file
  return slowShrink(file, onProgress, opts)
}

async function fastConvert(file: File, onProgress: ((pct: number) => void) | undefined, { maxSide = 1280, bitrate = 1_500_000 }: ShrinkOpts): Promise<Blob | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined') return null
  const mb = await import('mediabunny')
  if (!(await mb.canEncodeVideo('avc', { bitrate }))) return null
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS })
  try {
    const duration = await input.computeDuration()
    if (!duration || duration > 600) return null
    const target = new mb.BufferTarget()
    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target })
    const conversion = await mb.Conversion.init({
      input, output, tracks: 'primary', showWarnings: false,
      video: async (track) => {
        const w = track.displayWidth, h = track.displayHeight
        const k = Math.min(1, maxSide / Math.max(w, h))
        const fps = (await track.computePacketStats(60).catch(() => null))?.averagePacketRate ?? 30
        return {
          codec: 'avc', bitrate, forceTranscode: true, keyFrameInterval: 2,
          ...(k < 1 ? (w >= h ? { width: Math.round((w * k) / 2) * 2 } : { height: Math.round((h * k) / 2) * 2 }) : {}),
          ...(fps > 32 ? { frameRate: 30 } : {}),
        }
      },
      // AAC es lo más compatible; si el navegador no lo sabe codificar, Opus (también se oye en iPhone)
      audio: { codec: (await mb.canEncodeAudio('aac')) ? 'aac' : 'opus', bitrate: 96_000 },
    })
    // Si no puede con el vídeo o con el sonido (en vez de perder el sonido) se usa el otro método
    if (!conversion.isValid || conversion.discardedTracks.some((d) => d.reason !== 'max_track_count_reached' && d.reason !== 'max_track_count_of_type_reached')) return null
    conversion.onProgress = (p) => onProgress?.(Math.min(99, Math.round(p * 100)))
    await conversion.execute()
    if (!target.buffer) return null
    onProgress?.(100)
    return new Blob([target.buffer], { type: 'video/mp4' })
  } finally { input.dispose() }
}

async function slowShrink(file: File, onProgress: ((pct: number) => void) | undefined, { maxSide = 1280, bitrate = 1_500_000 }: ShrinkOpts): Promise<Blob> {
  if (typeof MediaRecorder === 'undefined' || !('captureStream' in HTMLCanvasElement.prototype)) return file
  const mime = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m))
  if (!mime) return file
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  Object.assign(video.style, { position: 'fixed', left: '-9999px', width: '2px', height: '2px', opacity: '0' })
  video.src = url; video.playsInline = true; video.preload = 'auto'
  document.body.appendChild(video)
  let ctx: AudioContext | null = null
  try {
    const meta = new Promise<void>((res, rej) => { video.onloadedmetadata = () => res(); video.onerror = () => rej(new Error('vídeo')) })
    video.load() // iPhone no carga nada si no se le pide
    await Promise.race([meta, wait(15000).then(() => { throw new Error('tiempo') })])
    if (!video.duration || !isFinite(video.duration) || video.duration > 300) return file
    const k = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round((video.videoWidth * k) / 2) * 2; canvas.height = Math.round((video.videoHeight * k) / 2) * 2
    const g = canvas.getContext('2d')!
    const stream = (canvas as HTMLCanvasElement & { captureStream(fps?: number): MediaStream }).captureStream(30)
    try {
      ctx = new AudioContext()
      // En iPhone, resume() sin un toque reciente se queda esperando para siempre: se espera como mucho 1,5 s
      await Promise.race([ctx.resume().catch(() => {}), wait(1500)])
      if (ctx.state === 'running') {
        const dest = ctx.createMediaStreamDestination()
        ctx.createMediaElementSource(video).connect(dest) // el audio va a la grabación, no a los altavoces
        dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t))
      } else { ctx.close().catch(() => {}); ctx = null } // con el audio parado, el vídeo tampoco avanzaría
    } catch { /* sin audio */ }
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bitrate, audioBitsPerSecond: 96_000 })
    const chunks: Blob[] = []
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    const done = new Promise<void>((res) => { rec.onstop = () => res() })
    let raf = 0
    const draw = () => { g.drawImage(video, 0, 0, canvas.width, canvas.height); onProgress?.(Math.min(99, Math.round((video.currentTime / video.duration) * 100))); raf = requestAnimationFrame(draw) }
    const play = () => Promise.race([video.play(), wait(5000).then(() => { throw new Error('tiempo') })])
    rec.start(1000)
    try { await play() } catch {
      // el iPhone puede bloquear la reproducción con sonido: se sigue sin sonido
      video.muted = true
      try { await play() } catch (e) { rec.stop(); stream.getTracks().forEach((t) => t.stop()); throw e }
    }
    draw()
    const ended = new Promise<void>((res) => { video.onended = () => res() })
    // Si el vídeo deja de avanzar 8 s (app en segundo plano, ahorro de batería…), se abandona y se sube el original
    let last = -1, lastAt = Date.now(), dog = 0
    const stalled = new Promise<never>((_, rej) => {
      dog = window.setInterval(() => {
        if (video.currentTime !== last) { last = video.currentTime; lastAt = Date.now() }
        else if (Date.now() - lastAt > 8000) rej(new Error('atascado'))
      }, 1000)
    })
    const stuck = wait(video.duration * 3000 + 20000).then(() => { throw new Error('tiempo') })
    try { await Promise.race([ended, stalled, stuck]) } catch (e) { clearInterval(dog); cancelAnimationFrame(raf); rec.stop(); stream.getTracks().forEach((t) => t.stop()); throw e }
    clearInterval(dog)
    cancelAnimationFrame(raf)
    rec.stop(); await done
    stream.getTracks().forEach((t) => t.stop())
    const out = new Blob(chunks, { type: mime.split(';')[0] })
    onProgress?.(100)
    return out.size > 0 && out.size < file.size ? out : file
  } catch { return file } finally {
    video.remove(); URL.revokeObjectURL(url); ctx?.close().catch(() => {})
  }
}

/** Fotograma del vídeo (al segundo 0,5) en JPEG pequeño, para mostrarlo antes de cargar el vídeo. */
export async function videoPoster(file: Blob): Promise<Blob | null> {
  const url = URL.createObjectURL(file)
  const v = document.createElement('video')
  v.src = url; v.muted = true; v.playsInline = true; v.preload = 'auto'
  try {
    await Promise.race([new Promise<void>((res, rej) => { v.onloadeddata = () => res(); v.onerror = () => rej(new Error('vídeo')) }), wait(10000).then(() => { throw new Error('tiempo') })])
    v.currentTime = Math.min(0.5, (v.duration || 1) / 2)
    await Promise.race([new Promise<void>((res) => { v.onseeked = () => res() }), wait(5000)])
    const k = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight))
    const c = document.createElement('canvas')
    c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k)
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height)
    return await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.75))
  } catch { return null } finally { URL.revokeObjectURL(url) }
}
