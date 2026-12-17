/**
 * Reduce un vídeo antes de enviarlo por el chat (máx. 720p, ~1,5 Mbps).
 * Se reproduce en segundo plano y se vuelve a grabar, así que tarda lo mismo que dura el vídeo.
 * Si el navegador no puede, o el resultado no es más pequeño, se envía el original.
 */
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export async function shrinkVideo(file: File, onProgress?: (pct: number) => void): Promise<Blob> {
  if (!file.type.startsWith('video/') || file.size < 8 * 1024 * 1024) return file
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
    const k = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round((video.videoWidth * k) / 2) * 2; canvas.height = Math.round((video.videoHeight * k) / 2) * 2
    const g = canvas.getContext('2d')!
    const stream = (canvas as HTMLCanvasElement & { captureStream(fps?: number): MediaStream }).captureStream(30)
    try {
      ctx = new AudioContext()
      await ctx.resume().catch(() => {})
      const dest = ctx.createMediaStreamDestination()
      ctx.createMediaElementSource(video).connect(dest) // el audio va a la grabación, no a los altavoces
      dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t))
    } catch { /* sin audio */ }
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 1_500_000, audioBitsPerSecond: 96_000 })
    const chunks: Blob[] = []
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    const done = new Promise<void>((res) => { rec.onstop = () => res() })
    let raf = 0
    const draw = () => { g.drawImage(video, 0, 0, canvas.width, canvas.height); onProgress?.(Math.min(99, Math.round((video.currentTime / video.duration) * 100))); raf = requestAnimationFrame(draw) }
    rec.start(1000)
    try { await video.play() } catch {
      // el iPhone puede bloquear la reproducción con sonido: se sigue sin sonido
      video.muted = true
      await video.play()
    }
    draw()
    const ended = new Promise<void>((res) => { video.onended = () => res() })
    const stuck = wait(video.duration * 3000 + 20000).then(() => { throw new Error('tiempo') })
    try { await Promise.race([ended, stuck]) } catch (e) { cancelAnimationFrame(raf); rec.stop(); stream.getTracks().forEach((t) => t.stop()); throw e }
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
