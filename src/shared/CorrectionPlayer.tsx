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

export function CorrectionPlayer({ data, videoUrl, audioUrl, dark }: { data: CorrectionData; videoUrl: string; audioUrl: string; dark?: boolean }) {
  const video = useRef<HTMLVideoElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [playing, setPlaying] = useState(false)
  const [t, setT] = useState(0)
  const total = data.duration / 1000

  useEffect(() => {
    let raf = 0
    const loop = () => {
      const v = video.current, a = audio.current, c = canvas.current
      if (v && a && c) {
        const T = a.currentTime * 1000
        const st = stateAt(data, T, v.duration || 0)
        if (v.playbackRate !== st.rate) v.playbackRate = st.rate
        if (st.playing && !a.paused) {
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
        setT((old) => (Math.abs(old - a.currentTime) > 0.2 ? a.currentTime : old))
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [data])

  const toggle = () => {
    const a = audio.current; if (!a) return
    if (a.paused) { if (a.ended || a.currentTime >= total - 0.1) a.currentTime = 0; a.play().catch(() => {}) } else a.pause()
  }
  const seek = (s: number) => { const a = audio.current; if (a) { a.currentTime = s; setT(s) } }

  return (
    <div className="stack" style={{ ['--gap' as string]: '8px' }}>
      <div style={{ position: 'relative', width: '100%', maxHeight: '60vh', aspectRatio: String(data.aspect || 16 / 9), margin: '0 auto', background: '#000', borderRadius: 14, overflow: 'hidden', maxWidth: `calc(60vh * ${data.aspect || 16 / 9})` }} onClick={toggle}>
        <video ref={video} src={videoUrl} muted playsInline preload="auto" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'fill', display: 'block' }} />
        <canvas ref={canvas} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />
        {!playing && (
          <span className="avatar" style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%,-50%)', width: 56, height: 56, background: 'rgba(59,130,246,.92)', color: '#fff' }}>
            <Icon name="play" fill size={22} />
          </span>
        )}
      </div>
      <audio ref={audio} src={audioUrl} preload="auto" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
      <div className="row" style={{ ['--gap' as string]: '10px', alignItems: 'center' }}>
        <button className="avatar press" style={{ width: 38, height: 38, background: '#3B82F6', color: '#fff', flexShrink: 0 }} onClick={toggle} aria-label={playing ? 'Pausar' : 'Reproducir'}>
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
  if (st === 'gone') return <div className="small mute">Esta corrección ya ha caducado y se ha borrado.</div>
  if (!st) return <div className="small mute">Cargando corrección…</div>
  return <CorrectionPlayer data={st.data} videoUrl={st.video} audioUrl={st.audio} />
}
