import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { must, supabase, upload } from '../lib/supabase'
import { Icon } from '../ui/Icon'
import { useToast } from '../ui/Toast'

type Pt = [number, number]
type Stroke = { tool: 'pen' | 'line' | 'circle'; color: string; pts: Pt[] }
const COLORS = ['#EF4444', '#FACC15', '#22C55E', '#3B82F6', '#FFFFFF']

/**
 * Estudio de corrección: el entrenador ve el vídeo del cliente, lo adelanta o atrasa, dibuja encima
 * y graba la imagen (vídeo + dibujos) con su voz. Al guardar, llega al cliente por el chat.
 */
export default function CorrectionStudio({ src, videoId, athleteId, logId, coachId, exercises, defaultExercise, onClose, onSaved }: {
  src: string; videoId: string; athleteId: string; logId: string; coachId: string
  exercises: { id: string; name: string }[]; defaultExercise: string | null; onClose: () => void; onSaved: () => void
}) {
  const toast = useToast()
  const video = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const strokes = useRef<Stroke[]>([])
  const drawing = useRef<Stroke | null>(null)
  const sized = useRef(false)
  const tick = useRef(0)
  const track = useRef<(MediaStreamTrack & { requestFrame?: () => void }) | null>(null)
  const [, force] = useState(0)
  const [tool, setTool] = useState<Stroke['tool']>('line')
  const [color, setColor] = useState(COLORS[0]!)
  const [playing, setPlaying] = useState(false)
  const [t, setT] = useState(0)
  const [dur, setDur] = useState(0)
  const [speed, setSpeed] = useState(1)
  const [rec, setRec] = useState<{ r: MediaRecorder; mic: MediaStream; start: number } | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [result, setResult] = useState<{ blob: Blob; url: string } | null>(null)
  const [exId, setExId] = useState(defaultExercise ?? exercises[0]?.id ?? '')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)

  // Pinta en el lienzo el fotograma actual + los dibujos, continuamente (también sirve de fuente para la grabación).
  useEffect(() => {
    let raf = 0
    const loop = () => {
      const v = video.current, c = canvas.current
      if (v && c && v.videoWidth) {
        if (!sized.current) { sized.current = true; const k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight)); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k) }
        const g = c.getContext('2d')!
        g.drawImage(v, 0, 0, c.width, c.height)
        const lw = Math.max(3, c.width * 0.006)
        for (const s of [...strokes.current, ...(drawing.current ? [drawing.current] : [])]) {
          g.strokeStyle = s.color; g.lineWidth = lw; g.lineCap = 'round'; g.lineJoin = 'round'
          g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 4
          const P = s.pts.map(([x, y]) => [x * c.width, y * c.height] as const)
          g.beginPath()
          if (s.tool === 'circle' && P.length > 1) {
            const [a, b] = [P[0]!, P.at(-1)!]
            g.ellipse((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.abs(b[0] - a[0]) / 2, Math.abs(b[1] - a[1]) / 2, 0, 0, Math.PI * 2)
          } else if (s.tool === 'line' && P.length > 1) { g.moveTo(...P[0]!); g.lineTo(...P.at(-1)!) }
          else P.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p)))
          g.stroke(); g.shadowBlur = 0
        }
        // píxel casi invisible que cambia en cada fotograma: el iPhone deja de grabar imagen si el dibujo no cambia (vídeo en pausa)
        tick.current = (tick.current + 1) % 2
        g.fillStyle = tick.current ? 'rgba(0,0,0,0.02)' : 'rgba(255,255,255,0.02)'; g.fillRect(c.width - 1, c.height - 1, 1, 1)
        track.current?.requestFrame?.() // fuerza un fotograma aunque el vídeo esté en pausa
        setT((old) => (Math.abs(old - v.currentTime) > 0.03 ? v.currentTime : old))
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])

  useEffect(() => { if (video.current) video.current.playbackRate = speed }, [speed])
  useEffect(() => {
    if (!rec) return
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - rec.start) / 1000)), 250)
    return () => clearInterval(id)
  }, [rec])
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url) }, [result])

  const pos = (e: RPointerEvent<HTMLCanvasElement>): Pt => {
    const r = e.currentTarget.getBoundingClientRect()
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]
  }
  const down = (e: RPointerEvent<HTMLCanvasElement>) => { e.currentTarget.setPointerCapture(e.pointerId); drawing.current = { tool, color, pts: [pos(e)] } }
  const move = (e: RPointerEvent<HTMLCanvasElement>) => {
    const d = drawing.current; if (!d) return
    const p = pos(e)
    if (d.tool === 'pen') d.pts.push(p); else d.pts = [d.pts[0]!, p]
  }
  const up = () => { const d = drawing.current; drawing.current = null; if (d && d.pts.length > 1) { strokes.current.push(d); force((x) => x + 1) } }

  const seek = (s: number) => { const v = video.current; if (v) v.currentTime = Math.min(Math.max(0, s), v.duration || 0) }
  const toggle = () => { const v = video.current; if (!v) return; if (v.paused) { v.play(); setPlaying(true) } else { v.pause(); setPlaying(false) } }

  async function startRec() {
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
      const stream = (canvas.current as HTMLCanvasElement & { captureStream(fps?: number): MediaStream }).captureStream(30)
      track.current = stream.getVideoTracks()[0] ?? null
      mic.getAudioTracks().forEach((tr) => stream.addTrack(tr))
      const mime = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m)) ?? ''
      const r = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 2_000_000, audioBitsPerSecond: 96_000 })
      const chunks: Blob[] = []
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data)
      r.onstop = () => {
        track.current = null
        mic.getTracks().forEach((tr) => tr.stop())
        const blob = new Blob(chunks, { type: (r.mimeType || mime || 'video/webm').split(';')[0] })
        setResult({ blob, url: URL.createObjectURL(blob) })
      }
      r.start() // sin trozos: en el iPhone los trozos dejan el vídeo cortado
      setElapsed(0); setRec({ r, mic, start: Date.now() })
    } catch { toast('No se pudo usar el micrófono. Revisa los permisos del navegador.') }
  }
  const stopRec = () => { rec?.r.stop(); setRec(null); video.current?.pause(); setPlaying(false) }

  async function save() {
    if (!result) return
    if (!exId) return toast('Elige el ejercicio')
    setSaving(true)
    try {
      const ext = result.blob.type.includes('mp4') ? 'mp4' : 'webm'
      const path = await upload(`correccion/${athleteId}/${Date.now()}.${ext}`, result.blob)
      const exName = exercises.find((x) => x.id === exId)?.name ?? 'ejercicio'
      const c = await must(supabase.from('corrections').insert({ log_id: logId, exercise_id: exId, coach_id: coachId, body: note.trim() || 'Corrección en vídeo', video_path: path, technique_video_id: videoId }).select('id').single())
      await must(supabase.from('messages').insert({ athlete_id: athleteId, sender_id: coachId, kind: 'video', media_path: path, body: `Corrección · ${exName}${note.trim() ? ': ' + note.trim() : ''}`, correction_id: c.id }))
      toast('Corrección guardada y enviada al chat del cliente')
      onSaved()
    } catch (e) { toast((e as Error).message) } finally { setSaving(false) }
  }

  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

  return createPortal(
    <div className="overlay" style={{ background: '#0B0B12', color: '#fff', zIndex: 45 }} role="dialog" aria-label="Corrección en vídeo">
      <div className="stack" style={{ maxWidth: 900, margin: '0 auto', padding: '14px 14px 28px', ['--gap' as string]: '12px' }}>
        <div className="row between">
          <button className="small" style={{ color: '#A9AFBF' }} onClick={() => { if (rec) stopRec(); onClose() }}>‹ Cerrar</button>
          <strong>Corrección en vídeo</strong>
          <span className="tiny" style={{ width: 50, textAlign: 'right', color: '#5B6170' }}>v3</span>
        </div>

        {result ? (
          <div className="stack pop" style={{ ['--gap' as string]: '12px' }}>
            <video src={result.url} controls playsInline style={{ width: '100%', maxHeight: '58vh', borderRadius: 14, background: '#000' }} />
            {exercises.length > 1 && (
              <div className="row wrap" style={{ ['--gap' as string]: '6px' }}>
                {exercises.map((x) => <button key={x.id} className="chip" aria-pressed={exId === x.id} onClick={() => setExId(x.id)}>{x.name}</button>)}
              </div>
            )}
            <textarea className="input" rows={2} placeholder="Nota para el cliente (opcional)" value={note} onChange={(e) => setNote(e.target.value)} style={{ background: '#1A1C24', color: '#fff', border: 0 }} />
            <div className="row">
              <button className="btn ghost" style={{ background: '#24262F', color: '#fff' }} onClick={() => setResult(null)} disabled={saving}>Repetir</button>
              <button className="btn grow" style={{ height: 54, fontSize: 16 }} onClick={save} disabled={saving}>{saving ? 'Guardando…' : 'Guardar corrección'}</button>
            </div>
          </div>
        ) : (
          <>
            <div style={{ position: 'relative', display: 'flex', justifyContent: 'center', background: '#000', borderRadius: 14, overflow: 'hidden' }}>
              <canvas ref={canvas} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
                style={{ display: 'block', maxWidth: '100%', maxHeight: '58vh', width: 'auto', height: 'auto', touchAction: 'none', cursor: 'crosshair' }} />
              {rec && <span className="pop" style={{ position: 'absolute', top: 10, left: 10, background: '#DC2626', color: '#fff', padding: '4px 10px', borderRadius: 999, fontSize: 12, fontWeight: 700 }}>● REC {mmss(elapsed)}</span>}
            </div>
            <video ref={video} src={src} playsInline muted preload="auto" crossOrigin="anonymous" style={{ position: 'fixed', left: 0, top: 0, width: 2, height: 2, opacity: 0, pointerEvents: 'none' }}
              onLoadedMetadata={(e) => setDur(e.currentTarget.duration)} onEnded={() => setPlaying(false)} />

            <input type="range" min={0} max={dur || 0} step={0.01} value={t} onChange={(e) => seek(Number(e.target.value))} aria-label="Posición del vídeo" style={{ width: '100%', accentColor: '#3B82F6' }} />
            <div className="row between wrap" style={{ ['--gap' as string]: '8px', justifyContent: 'center' }}>
              <span className="tiny" style={{ color: '#A9AFBF', minWidth: 70 }}>{mmss(t)} / {mmss(dur)}</span>
              <div className="row" style={{ ['--gap' as string]: '6px' }}>
                <button className="btn sm" style={{ background: '#24262F' }} onClick={() => seek(t - 1)} aria-label="Atrás 1 segundo">-1s</button>
                <button className="btn sm" style={{ background: '#24262F' }} onClick={() => seek(t - 1 / 30)} aria-label="Fotograma anterior">‹</button>
                <button className="avatar press" style={{ width: 46, height: 46, background: '#3B82F6' }} onClick={toggle} aria-label={playing ? 'Pausar' : 'Reproducir'}><Icon name={playing ? 'pause' : 'play'} fill size={18} /></button>
                <button className="btn sm" style={{ background: '#24262F' }} onClick={() => seek(t + 1 / 30)} aria-label="Fotograma siguiente">›</button>
                <button className="btn sm" style={{ background: '#24262F' }} onClick={() => seek(t + 1)} aria-label="Adelante 1 segundo">+1s</button>
              </div>
              <div className="seg" style={{ background: '#24262F' }}>
                {[0.25, 0.5, 1].map((s) => <button key={s} aria-pressed={speed === s} onClick={() => setSpeed(s)} style={speed === s ? {} : { color: '#A9AFBF' }}>{s === 1 ? '1x' : s + 'x'}</button>)}
              </div>
            </div>

            <div className="row wrap between" style={{ ['--gap' as string]: '8px' }}>
              <div className="seg" style={{ background: '#24262F' }}>
                {([['line', 'Línea'], ['pen', 'Libre'], ['circle', 'Círculo']] as const).map(([k, l]) => <button key={k} aria-pressed={tool === k} onClick={() => setTool(k)} style={tool === k ? {} : { color: '#A9AFBF' }}>{l}</button>)}
              </div>
              <div className="row" style={{ ['--gap' as string]: '6px' }}>
                {COLORS.map((c) => <button key={c} aria-label={`Color ${c}`} aria-pressed={color === c} onClick={() => setColor(c)} style={{ width: 28, height: 28, borderRadius: '50%', background: c, border: color === c ? '3px solid #fff' : '2px solid #24262F', boxShadow: color === c ? '0 0 0 2px #3B82F6' : 'none' }} />)}
              </div>
              <div className="row" style={{ ['--gap' as string]: '6px' }}>
                <button className="btn sm" style={{ background: '#24262F' }} onClick={() => { strokes.current.pop(); force((x) => x + 1) }}>Deshacer</button>
                <button className="btn sm" style={{ background: '#24262F' }} onClick={() => { strokes.current = []; force((x) => x + 1) }}>Borrar</button>
              </div>
            </div>

            {rec
              ? <button className="btn block" style={{ height: 54, fontSize: 16, background: '#DC2626' }} onClick={stopRec}>■ Terminar grabación</button>
              : <button className="btn block" style={{ height: 54, fontSize: 16 }} onClick={startRec}>● Grabar corrección (imagen + voz)</button>}
            <span className="tiny" style={{ color: '#A9AFBF', textAlign: 'center' }}>Mientras grabas puedes reproducir, parar, ir adelante o atrás y dibujar: todo queda en la grabación junto a tu voz.</span>
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}
