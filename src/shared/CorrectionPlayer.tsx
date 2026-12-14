import { useEffect, useRef, useState } from 'react'
import { signedUrl } from '../lib/supabase'
import { Icon } from '../ui/Icon'

/**
 * Corrección en vídeo "reproducible": en vez de grabar un vídeo nuevo (el iPhone lo graba mal),
 * se guarda la voz del entrenador + lo que hizo con el vídeo original (reproducir, pausar, saltar,
 * velocidad y dibujos) con su momento exacto. Aquí se vuelve a reproducir todo sincronizado con la voz.
 */
export type Pt = [number, number]
export type Stroke = { tool: 'pen' | 'line' | 'circle'; color: string; pts: Pt[]; times?: number[] }
export type CorrEvent =
  | { t: number; k: 'play' | 'pause' | 'seek'; vt: number }
  | { t: number; k: 'rate'; vt: number; rate: number }
  | { t: number; k: 'stroke'; s: Stroke }
  | { t: number; k: 'undo' | 'clear' }
export type CorrectionData = {
  v: 1
  video: string
  audio: string
  duration: number // ms
  aspect: number // ancho / alto del vídeo
  start: { vt: number; playing: boolean; rate: number; strokes: Stroke[] }
  events: CorrEvent[]
}

export function drawStrokes(g: CanvasRenderingContext2D, w: number, h: number, strokes: Stroke[]) {
  const lw = Math.max(3, w * 0.006)
  for (const s of strokes) {
    if (s.pts.length < 2) continue
    g.strokeStyle = s.color; g.lineWidth = lw; g.lineCap = 'round'; g.lineJoin = 'round'
    g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 4
    const P = s.pts.map(([x, y]) => [x * w, y * h] as const)
    g.beginPath()
    if (s.tool === 'circle') {
      const [a, b] = [P[0]!, P.at(-1)!]
      g.ellipse((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.abs(b[0] - a[0]) / 2, Math.abs(b[1] - a[1]) / 2, 0, 0, Math.PI * 2)
    } else if (s.tool === 'line') { g.moveTo(...P[0]!); g.lineTo(...P.at(-1)!) }
    else P.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p)))
    g.stroke(); g.shadowBlur = 0
  }
}

/** Estado del vídeo y de los dibujos en el instante T (ms desde el inicio de la grabación). */
export function stateAt(d: CorrectionData, T: number, videoDur: number) {
  let { vt, playing, rate } = d.start
  let anchor = 0
  let strokes: Stroke[] = [...d.start.strokes]
  for (const e of d.events) {
    if (e.t > T) break
    if (e.k === 'play' || e.k === 'pause' || e.k === 'seek' || e.k === 'rate') {
      vt = e.vt; anchor = e.t
      if (e.k === 'play') playing = true
      if (e.k === 'pause') playing = false
      if (e.k === 'rate') rate = e.rate
    } else if (e.k === 'stroke') {
      const times = e.s.times
      const pts = times ? e.s.pts.filter((_, i) => times[i]! <= T) : e.s.pts
      strokes.push({ ...e.s, pts })
    } else if (e.k === 'undo') strokes.pop()
    else if (e.k === 'clear') strokes = []
  }
  let cur = playing ? vt + ((T - anchor) / 1000) * rate : vt
  if (videoDur && cur >= videoDur) { cur = videoDur; playing = false }
  return { vt: cur, playing, rate, strokes }
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

// Audio por Web Audio: reloj propio, pausa y salto exactos (el <audio> del iPhone falla con estas grabaciones)
let sharedCtx: AudioContext | null = null
/** Tipo de sesión de audio del iPhone: 'playback' suena en silencio pero bloquea el micro; para grabar hay que volver a 'play-and-record'. */
export function setAudioSession(type: 'playback' | 'play-and-record' | 'auto') {
  const nav = navigator as Navigator & { audioSession?: { type: string } }
  try { if (nav.audioSession) nav.audioSession.type = type } catch { /* no soportado */ }
}
function audioCtx() {
  if (!sharedCtx) sharedCtx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)()
  return sharedCtx
}

export function CorrectionPlayer({ data, videoUrl, audioUrl, dark }: { data: CorrectionData; videoUrl: string; audioUrl: string; dark?: boolean }) {
  const video = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const buf = useRef<AudioBuffer | null>(null)
  const src = useRef<AudioBufferSourceNode | null>(null)
  const clock = useRef({ playing: false, offset: 0, startedAt: 0 }) // segundos
  const [playing, setPlaying] = useState(false)
  const [ready, setReady] = useState(false)
  const [t, setT] = useState(0)
  const [total, setTotal] = useState(data.duration / 1000)

  // Descarga y decodifica la voz
  useEffect(() => {
    let live = true
    fetch(audioUrl).then((r) => r.arrayBuffer()).then((ab) => new Promise<AudioBuffer>((res, rej) => audioCtx().decodeAudioData(ab, res, rej)))
      .then((b) => { if (!live) return; buf.current = b; setTotal(Math.max(data.duration / 1000, b.duration)); setReady(true) })
      .catch(() => { if (live) setReady(true) }) // sin voz: se reproduce igualmente la imagen
    return () => { live = false; try { src.current?.stop() } catch { /* ya parado */ } setAudioSession('auto') }
  }, [audioUrl, data.duration])

  const now = () => { const c = clock.current; return c.playing ? audioCtx().currentTime - c.startedAt : c.offset }

  const startAudio = (at: number) => {
    try { src.current?.stop() } catch { /* ya parado */ }
    src.current = null
    const b = buf.current
    if (b && at < b.duration) {
      const n = audioCtx().createBufferSource()
      n.buffer = b; n.connect(audioCtx().destination); n.start(0, at)
      src.current = n
    }
  }
  const play = async () => {
    setAudioSession('playback') // que suene aunque el iPhone esté en silencio
    const ctx = audioCtx()
    if (ctx.state !== 'running') await ctx.resume().catch(() => {})
    let at = clock.current.offset
    if (at >= total - 0.05) at = 0
    startAudio(at)
    clock.current = { playing: true, offset: at, startedAt: ctx.currentTime - at }
    setPlaying(true)
  }
  const pause = () => {
    const at = now()
    try { src.current?.stop() } catch { /* ya parado */ }
    src.current = null
    clock.current = { playing: false, offset: Math.min(at, total), startedAt: 0 }
    setPlaying(false)
    setAudioSession('auto')
  }
  const toggle = () => { if (!ready) return; if (clock.current.playing) pause(); else play() }
  const seek = (sec: number) => {
    if (clock.current.playing) { startAudio(sec); clock.current.startedAt = audioCtx().currentTime - sec }
    else clock.current.offset = sec
    setT(sec)
  }

  useEffect(() => {
    let raf = 0
    const loop = () => {
      const v = video.current, c = canvas.current
      if (v && c) {
        let T = now()
        if (clock.current.playing && T >= total) { pause(); T = total }
        const st = stateAt(data, T * 1000, v.duration || 0)
        const on = clock.current.playing
        if (v.playbackRate !== st.rate) v.playbackRate = st.rate
        if (st.playing && on) {
          if (v.paused) v.play().catch(() => {})
          if (!v.seeking && Math.abs(v.currentTime - st.vt) > 0.25) v.currentTime = st.vt
        } else {
          if (!v.paused) v.pause()
          if (!v.seeking && Math.abs(v.currentTime - st.vt) > 0.04) v.currentTime = st.vt
        }
        const w = c.clientWidth, h = c.clientHeight, k = window.devicePixelRatio || 1
        if (c.width !== Math.round(w * k) || c.height !== Math.round(h * k)) { c.width = Math.round(w * k); c.height = Math.round(h * k) }
        const g = c.getContext('2d')!
        g.clearRect(0, 0, c.width, c.height)
        drawStrokes(g, c.width, c.height, st.strokes)
        setT((old) => (Math.abs(old - T) > 0.2 ? T : old))
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [data, total]) // eslint-disable-line

  return (
    <div className="stack" style={{ ['--gap' as string]: '8px' }}>
      <div style={{ position: 'relative', width: '100%', maxHeight: '60vh', aspectRatio: String(data.aspect || 16 / 9), margin: '0 auto', background: '#000', borderRadius: 14, overflow: 'hidden', maxWidth: `calc(60vh * ${data.aspect || 16 / 9})` }} onClick={toggle}>
        <video ref={video} src={videoUrl} muted playsInline preload="auto" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'fill', display: 'block' }} />
        <canvas ref={canvas} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />
        {!playing && (
          <span className="avatar" style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%,-50%)', width: 56, height: 56, background: 'rgba(59,130,246,.92)', color: '#fff', opacity: ready ? 1 : .5 }}>
            <Icon name="play" fill size={22} />
          </span>
        )}
      </div>
      <div className="row" style={{ ['--gap' as string]: '10px', alignItems: 'center' }}>
        <button className="avatar press" style={{ width: 38, height: 38, background: '#3B82F6', color: '#fff', flexShrink: 0, opacity: ready ? 1 : .5 }} onClick={toggle} aria-label={playing ? 'Pausar' : 'Reproducir'}>
          <Icon name={playing ? 'pause' : 'play'} fill size={15} />
        </button>
        <input type="range" min={0} max={total} step={0.05} value={Math.min(t, total)} onChange={(e) => seek(Number(e.target.value))} aria-label="Posición de la corrección" style={{ flex: 1, minWidth: 0, accentColor: '#3B82F6' }} />
        <span className="tiny" style={{ color: dark ? '#A9AFBF' : 'var(--mute)', flexShrink: 0 }}>{mmss(t)} / {mmss(total)}</span>
      </div>
    </div>
  )
}

/** Carga una corrección guardada (archivo .json) y la reproduce. */
export function CorrectionView({ path }: { path: string }) {
  const [st, setSt] = useState<{ data: CorrectionData; video: string; audio: string } | 'gone' | null>(null)
  useEffect(() => {
    let live = true
    ;(async () => {
      try {
        const u = await signedUrl(path)
        const r = u ? await fetch(u) : null
        if (!r || !r.ok) throw new Error()
        const data = (await r.json()) as CorrectionData
        const [video, audio] = await Promise.all([signedUrl(data.video), signedUrl(data.audio)])
        if (!video || !audio) throw new Error()
        if (live) setSt({ data, video, audio })
      } catch { if (live) setSt('gone') }
    })()
    return () => { live = false }
  }, [path])
  if (st === 'gone') return <div className="small" style={{ opacity: .75, padding: "4px 8px" }}>Esta corrección ya ha caducado y se ha borrado.</div>
  if (!st) return <div className="small mute">Cargando corrección…</div>
  return <CorrectionPlayer data={st.data} videoUrl={st.video} audioUrl={st.audio} />
}
