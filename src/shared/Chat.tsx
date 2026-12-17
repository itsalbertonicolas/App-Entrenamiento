import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { must, supabase, upload, type Message } from '../lib/supabase'
import { time } from '../lib/format'
import { Icon } from '../ui/Icon'
import { useSigned } from '../ui/bits'
import { shrinkVideo } from '../lib/video'
import { CorrectionView } from './CorrectionPlayer'
import { useToast } from '../ui/Toast'

/** Conversación privada entre un deportista y su entrenador. */
export default function Chat({ athleteId, meId, bottomOffset = 72, composerLeft = '50%', quick }: { athleteId: string; meId: string; bottomOffset?: number; composerLeft?: string; quick?: { id: string; title: string; body: string }[] }) {
  const [msgs, setMsgs] = useState<Message[]>([])
  const [showQuick, setShowQuick] = useState(false)
  const [draft, setDraft] = useState('')
  const [rec, setRec] = useState<MediaRecorder | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const toast = useToast()

  useEffect(() => {
    supabase.from('messages').select('*').eq('athlete_id', athleteId).order('created_at').limit(300)
      .then(({ data }) => setMsgs(data ?? []))
    const ch = supabase.channel('chat-' + athleteId)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `athlete_id=eq.${athleteId}` },
        (p) => setMsgs((m) => (m.some((x) => x.id === (p.new as Message).id) ? m : [...m, p.new as Message])))
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [athleteId])

  const first = useRef(true)
  useEffect(() => {
    if (!msgs.length) return
    end.current?.scrollIntoView({ behavior: first.current ? 'auto' : 'smooth', block: 'end' })
    first.current = false
    const unread = msgs.filter((m) => !m.read_at && m.sender_id !== meId).map((m) => m.id)
    if (unread.length) supabase.from('messages').update({ read_at: new Date().toISOString() }).in('id', unread).then()
  }, [msgs, meId])

  async function send(patch: Partial<Message>) {
    try {
      const m = await must(supabase.from('messages').insert({ athlete_id: athleteId, sender_id: meId, kind: 'text', ...patch }).select().single())
      setMsgs((x) => (x.some((y) => y.id === m.id) ? x : [...x, m as Message]))
    } catch (e) { toast((e as Error).message) }
  }

  async function sendText() {
    const body = draft.trim()
    if (!body) return
    setDraft('')
    await send({ body })
  }

  async function sendFile(file?: File) {
    if (!file) return
    const kind = file.type.startsWith('video') ? 'video' : 'image'
    try {
      let body: Blob = file
      if (kind === 'video') {
        toast('Preparando el vídeo… no cierres la app')
        body = await shrinkVideo(file)
      }
      const ext = body === file ? file.name.split('.').pop() || 'bin' : body.type.includes('mp4') ? 'mp4' : 'webm'
      const path = `${athleteId}/chat/${Date.now()}-${kind}.${ext.replace(/[^\w]/g, '')}`
      toast('Enviando…')
      await upload(path, body)
      await send({ kind, media_path: path })
    } catch (e) { toast((e as Error).message) }
  }

  async function toggleRecord() {
    if (rec) { rec.stop(); return }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const r = new MediaRecorder(stream)
      const chunks: Blob[] = []
      r.ondataavailable = (e) => chunks.push(e.data)
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        setRec(null)
        const blob = new Blob(chunks, { type: r.mimeType })
        const ext = r.mimeType.includes('mp4') ? 'm4a' : 'webm'
        const path = `${athleteId}/chat/${Date.now()}-audio.${ext}`
        await upload(path, blob)
        await send({ kind: 'audio', media_path: path })
      }
      r.start(); setRec(r)
    } catch { toast('No se pudo acceder al micrófono') }
  }

  return (
    <div className="stack" style={{ ['--gap' as string]: '10px', paddingBottom: quick && showQuick ? 130 : 80 }}>
      {msgs.length === 0 && <div className="empty small">Aún no hay mensajes. Escribe el primero.</div>}
      {msgs.map((m) => {
        const me = m.sender_id === meId
        return (
          <div key={m.id} className="enter" style={{ display: 'flex', justifyContent: me ? 'flex-end' : 'flex-start' }}>
            <div style={{ maxWidth: '78%', width: m.kind === 'text' || m.kind === 'audio' ? undefined : 'min(78%, 250px)', minWidth: 0, padding: m.kind === 'text' ? '11px 14px' : 6, borderRadius: 20, fontSize: 14, lineHeight: 1.45,
              background: me ? 'var(--blue)' : '#fff', color: me ? '#fff' : 'var(--ink)', [me ? 'borderBottomRightRadius' : 'borderBottomLeftRadius']: 6, overflowWrap: 'anywhere' }}>
              {m.kind === 'text' ? m.body : <Media m={m} />}
              <div className="tiny" style={{ opacity: .65, textAlign: 'right', marginTop: 2, padding: m.kind === 'text' ? 0 : '0 6px 2px' }}>{m.auto ? 'Respuesta automática · ' : ''}{time(m.created_at)}</div>
            </div>
          </div>
        )
      })}
      <div ref={end} style={{ scrollMarginBottom: 90 }} />
      {createPortal(<>
      {quick && showQuick && (
        <div className="chat-quick chat-dock pop" style={{ left: composerLeft, ['--dock' as string]: `${bottomOffset + 62}px`, zIndex: 71 }}>
          {quick.length === 0 && <span className="small mute" style={{ padding: '4px 6px' }}>Aún no tienes respuestas rápidas.</span>}
          {quick.map((q) => <button key={q.id} className="chip" style={{ flexShrink: 0, height: 34, fontSize: 13 }} onClick={() => { setDraft(q.body); setShowQuick(false) }}>{q.title}</button>)}
        </div>
      )}
      <div className={'row chat-composer chat-dock' + (bottomOffset === 0 ? ' chat-dock-edge' : '')} style={{ left: composerLeft, ['--dock' as string]: `${bottomOffset}px`, padding: '10px 12px', ['--gap' as string]: '8px' }}>
        <label className="avatar press" style={{ width: 42, height: 42, background: '#fff', color: 'var(--ink)', cursor: 'pointer' }} aria-label="Enviar foto o vídeo">
          <Icon name="camera" size={20} />
          <input type="file" accept="image/*,video/*" className="visually-hidden" onChange={(e) => { sendFile(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        {quick && <button className="avatar press" style={{ width: 42, height: 42, background: showQuick ? 'var(--blue-soft)' : '#fff', color: showQuick ? 'var(--blue)' : 'var(--ink)', flexShrink: 0 }} aria-label="Respuestas rápidas" aria-expanded={showQuick} onClick={() => setShowQuick(!showQuick)}><Icon name="bolt" size={19} /></button>}
        <label className="visually-hidden" htmlFor="chat-input">Mensaje</label>
        <input id="chat-input" className="input" style={{ borderRadius: 999, height: 42 }} placeholder={rec ? 'Grabando audio…' : 'Escribe un mensaje'} value={draft}
          onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && sendText()} disabled={!!rec}
          onFocus={() => setTimeout(() => end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }), 350)} />
        <button className="avatar press" style={{ width: 42, height: 42, background: rec ? 'var(--warn)' : 'var(--blue)' }}
          aria-label={draft ? 'Enviar' : rec ? 'Detener y enviar audio' : 'Grabar audio'} onClick={draft ? sendText : toggleRecord}>
          <Icon name={draft ? 'send' : rec ? 'pause' : 'mic'} size={18} />
        </button>
      </div></>, document.body)}
    </div>
  )
}

function Media({ m }: { m: Message }) {
  const [open, setOpen] = useState(false)
  const isCorr = !!m.media_path?.endsWith('.json')
  if (m.kind === 'video' || isCorr) {
    return (
      <>
        <button className="chat-thumb press" onClick={() => setOpen(true)} aria-label={isCorr ? 'Ver corrección' : 'Ver vídeo'}>
          {!isCorr && <ThumbVideo path={m.media_path} />}
          <span className="chat-thumb-play"><Icon name="play" fill size={22} /></span>
          <span className="chat-thumb-tag">⤢ Ampliar</span>
        </button>
        {m.body && <div className="small" style={{ padding: '8px 8px 4px', fontWeight: 600 }}>{m.body.startsWith('👌') ? '' : isCorr || m.body.startsWith('Corrección') ? '🎥 ' : ''}{m.body}</div>}
        {open && createPortal(
          <div className="media-viewer" role="dialog" aria-label="Vídeo">
            <button className="media-close press" onClick={() => setOpen(false)} aria-label="Cerrar"><Icon name="x" size={22} /></button>
            <div className="media-body">{isCorr ? <CorrectionView path={m.media_path!} /> : <PlainMedia m={m} big />}</div>
          </div>, document.body)}
      </>
    )
  }
  return <PlainMedia m={m} />
}

function ThumbVideo({ path }: { path: string | null }) {
  const src = useSigned(path)
  return src ? <video src={src + '#t=0.1'} muted playsInline preload="metadata" /> : null
}

function PlainMedia({ m, big }: { m: Message; big?: boolean }) {
  const src = useSigned(m.media_path)
  const [gone, setGone] = useState(false)
  if (gone) return <span className="small" style={{ padding: 8, display: 'block', opacity: .75 }}>{m.body ? m.body + ' · ' : ''}Este archivo ya ha caducado y se ha borrado.</span>
  if (!src) return <span className="small" style={{ padding: 8, display: 'block' }}>Cargando…</span>
  if (m.kind === 'audio') return <audio controls src={src} style={{ maxWidth: 240 }} />
  if (m.kind === 'video') return <video onError={() => setGone(true)} controls autoPlay={big} playsInline preload="metadata" src={src} style={{ maxWidth: '100%', maxHeight: big ? '80dvh' : 260, borderRadius: 16, display: 'block', margin: '0 auto' }} />
  return <a href={src} target="_blank" rel="noreferrer"><img src={src} alt="Foto enviada" style={{ maxWidth: '100%', maxHeight: 320, objectFit: 'cover', borderRadius: 16, display: 'block' }} /></a>
}
