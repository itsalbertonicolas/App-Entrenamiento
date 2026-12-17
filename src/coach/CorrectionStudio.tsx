import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { copyMedia, must, supabase, upload } from '../lib/supabase'
import { Icon } from '../ui/Icon'
import { useToast } from '../ui/Toast'
import { CorrectionPlayer, drawStrokes, setAudioSession, type CorrEvent, type CorrectionData, type Pt, type Stroke } from '../shared/CorrectionPlayer'

const COLORS = ['#EF4444', '#FACC15', '#22C55E', '#3B82F6', '#FFFFFF']
type Live = Stroke & { trace: [number, number, number][] } // puntos con su momento (performance.now)

/**
 * Estudio de corrección: el entrenador ve el vídeo del cliente, lo adelanta o atrasa, dibuja encima
 * y graba su voz. Se guarda la voz + todo lo que hizo con el vídeo, y el cliente lo ve reproducido igual.
 */
export default function CorrectionStudio({ src, videoPath, videoId, athleteId, logId, coachId, exercises, defaultExercise, onClose, onSaved }: {
  src: string; videoPath: string; videoId: string; athleteId: string; logId: string; coachId: string
  exercises: { id: string; name: string }[]; defaultExercise: string | null; onClose: () => void; onSaved: () => void
}) {
  const toast = useToast()
  const video = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const strokes = useRef<Stroke[]>([])
  const drawing = useRef<Live | null>(null)
  const sized = useRef(false)
  const recRef = useRef<{ start: number; events: CorrEvent[] } | null>(null)
  const [, force] = useState(0)
  const [tool, setTool] = useState<Stroke['tool']>('line')
  const [color, setColor] = useState(COLORS[0]!)
  const [playing, setPlaying] = useState(false)
  const [t, setT] = useState(0)
  const [dur, setDur] = useState(0)
  const [speed, setSpeed] = useState(1)
  const [rec, setRec] = useState<{ r: MediaRecorder; mic: MediaStream; start: number } | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [result, setResult] = useState<{ blob: Blob; url: string; data: CorrectionData } | null>(null)
  const [exId, setExId] = useState(defaultExercise ?? exercises[0]?.id ?? '')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)

  // Micrófono preparado al abrir el estudio: en iPhone, encender el micro por primera vez reconfigura el audio
  // del sistema y puede pausar el vídeo y cortar el micro a los pocos segundos. Si ya está encendido antes de grabar,
  // ese corte ocurre (si ocurre) antes de empezar, y la grabación usa un micro estable.
  const micRef = useRef<MediaStream | null>(null)
  const getMic = async () => {
    const live = micRef.current?.getAudioTracks()[0]
    if (live && live.readyState === 'live') return micRef.current!
    setAudioSession('play-and-record') // si antes se escuchó una corrección, el iPhone tendría el micro bloqueado
    micRef.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    return micRef.current
  }
  useEffect(() => {
    getMic().catch(() => { /* se vuelve a pedir al pulsar Grabar */ })
    return () => { micRef.current?.getTracks().forEach((tr) => tr.stop()); micRef.current = null; setAudioSession('auto') }
  }, []) // eslint-disable-line

  // Anota lo que hace el entrenador mientras graba (momento en ms desde que empezó a grabar)
  const now = () => (recRef.current ? performance.now() - recRef.current.start : 0)
  const log = (e: Record<string, unknown>) => { if (recRef.current) recRef.current.events.push({ t: now(), ...e } as CorrEvent) }

  // Pinta en el lienzo el fotograma actual + los dibujos, continuamente.
  useEffect(() => {
    let raf = 0
    const loop = () => {
      const v = video.current, c = canvas.current
      if (v && c && v.videoWidth) {
        if (!sized.current) { sized.current = true; const k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight)); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k) }
        const g = c.getContext('2d')!
        g.drawImage(v, 0, 0, c.width, c.height)
        drawStrokes(g, c.width, c.height, [...strokes.current, ...(drawing.current ? [drawing.current] : [])])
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
  const down = (e: RPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = pos(e)
    drawing.current = { tool, color, pts: [p], trace: [[p[0], p[1], performance.now()]] }
  }
  const move = (e: RPointerEvent<HTMLCanvasElement>) => {
    const d = drawing.current; if (!d) return
    const p = pos(e)
    d.trace.push([p[0], p[1], performance.now()])
    if (d.tool === 'pen') d.pts.push(p); else d.pts = [d.pts[0]!, p]
  }
  const up = () => {
    const d = drawing.current; drawing.current = null
    if (!d || d.pts.length < 2) return
    strokes.current.push({ tool: d.tool, color: d.color, pts: d.pts })
    const r = recRef.current
    if (r) {
      const times = d.trace.map((x) => Math.max(0, Math.round(x[2] - r.start)))
      r.events.push({ t: times[0]!, k: 'stroke', s: { tool: d.tool, color: d.color, pts: d.trace.map((x) => [x[0], x[1]] as Pt), times } })
    }
    force((x) => x + 1)
  }
  const undo = () => { strokes.current.pop(); log({ k: 'undo' }); force((x) => x + 1) }
  const clear = () => { strokes.current = []; log({ k: 'clear' }); force((x) => x + 1) }

  const seek = (s: number) => {
    const v = video.current; if (!v) return
    v.currentTime = Math.min(Math.max(0, s), v.duration || 0)
    log({ k: 'seek', vt: v.currentTime })
  }
  const toggle = () => {
    const v = video.current; if (!v) return
    if (v.paused) { if (v.ended) v.currentTime = 0; v.play(); setPlaying(true); log({ k: 'play', vt: v.currentTime }) }
    else { v.pause(); setPlaying(false); log({ k: 'pause', vt: v.currentTime }) }
  }
  const changeSpeed = (s: number) => { setSpeed(s); log({ k: 'rate', rate: s, vt: video.current?.currentTime ?? 0 }) }

  async function startRec() {
    try {
      const mic = await getMic()
      const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported(m))
      const r = new MediaRecorder(mic, mime ? { mimeType: mime, audioBitsPerSecond: 64_000 } : undefined)
      const chunks: Blob[] = []
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data)
      const v = video.current!
      const startState = { vt: v.currentTime, playing: !v.paused, rate: speed, strokes: strokes.current.map((x) => ({ ...x, pts: [...x.pts] })) }
      r.onstop = () => {
        const info = recRef.current; recRef.current = null
        const blob = new Blob(chunks, { type: (r.mimeType || mime || 'audio/webm').split(';')[0] })
        const data: CorrectionData = {
          v: 1, video: '', audio: '', duration: Math.round(info ? performance.now() - info.start : 0),
          aspect: v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : 16 / 9,
          start: startState, events: info?.events ?? [],
        }
        setResult({ blob, url: URL.createObjectURL(blob), data })
      }
      const mt = mic.getAudioTracks()[0]
      if (mt) {
        // Si el iPhone corta el micro a mitad, se para la grabación (en vez de seguir grabando silencio)
        mt.onended = () => { if (r.state === 'recording') { stopRef.current(); toast('El iPhone ha cortado el micrófono. Pulsa «Repetir» y vuelve a grabar.') } }
        mt.onmute = () => toast('El micrófono se ha silenciado')
      }
      r.start()
      recRef.current = { start: performance.now(), events: [] }
      setElapsed(0); setRec({ r, mic, start: Date.now() })
    } catch (e) {
      const n = (e as Error).name
      toast(n === 'NotAllowedError' ? 'El navegador no deja usar el micrófono. Permítelo en Ajustes > Safari > Micrófono.' : `No se pudo empezar a grabar (${n || (e as Error).message}). Cierra y abre la app.`)
    }
  }
  const stopRef = useRef(() => {})
  const stopRec = () => {
    const v = video.current
    if (v && !v.paused) { v.pause(); log({ k: 'pause', vt: v.currentTime }) }
    setPlaying(false)
    rec?.r.stop(); setRec(null)
  }
  stopRef.current = stopRec

  async function save() {
    if (!result) return
    if (!exId) return toast('Elige el ejercicio')
    setSaving(true)
    try {
      const base = `correccion/${athleteId}/${Date.now()}`
      const vext = (videoPath.split('.').pop() || 'mp4').replace(/[^\w]/g, '')
      const videoCopy = await copyMedia(videoPath, `${base}/video.${vext}`) // se guarda junto a la corrección (dura 90 días)
      const audio = await upload(`${base}/voz.${result.blob.type.includes('mp4') ? 'm4a' : 'webm'}`, result.blob)
      const data: CorrectionData = { ...result.data, video: videoCopy, audio }
      const path = await upload(`${base}/correccion.json`, new Blob([JSON.stringify(data)], { type: 'application/json' }))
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
          <span className="tiny" style={{ width: 50, textAlign: 'right', color: '#5B6170' }}>v6</span>
        </div>

        {result ? (
          <div className="stack pop" style={{ ['--gap' as string]: '12px' }}>
            <CorrectionPlayer data={result.data} videoUrl={src} audioUrl={result.url} dark />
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
              onLoadedMetadata={(e) => setDur(e.currentTarget.duration)} onEnded={(e) => { setPlaying(false); log({ k: 'pause', vt: e.currentTarget.duration || 0 }) }} />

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
                {[0.25, 0.5, 1].map((s) => <button key={s} aria-pressed={speed === s} onClick={() => changeSpeed(s)} style={speed === s ? {} : { color: '#A9AFBF' }}>{s === 1 ? '1x' : s + 'x'}</button>)}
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
                <button className="btn sm" style={{ background: '#24262F' }} onClick={undo}>Deshacer</button>
                <button className="btn sm" style={{ background: '#24262F' }} onClick={clear}>Borrar</button>
              </div>
            </div>

            {rec
              ? <button className="btn block" style={{ height: 54, fontSize: 16, background: '#DC2626' }} onClick={stopRec}>■ Terminar grabación</button>
              : <button className="btn block" style={{ height: 54, fontSize: 16 }} onClick={startRec}>● Grabar corrección con tu voz</button>}
            <span className="tiny" style={{ color: '#A9AFBF', textAlign: 'center' }}>Mientras grabas puedes reproducir, parar, ir adelante o atrás y dibujar: todo queda en la grabación junto a tu voz.</span>
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}
