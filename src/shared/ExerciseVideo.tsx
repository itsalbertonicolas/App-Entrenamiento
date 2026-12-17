import { useState } from 'react'
import { signedUrl } from '../lib/supabase'
import { youtubeId } from '../lib/format'
import { useSeen, useSigned } from '../ui/bits'
import { Icon } from '../ui/Icon'

type Ex = { name: string; video_url: string | null; video_path?: string | null; poster_path?: string | null }

export const hasVideo = (ex?: Ex | null) => !!ex && (!!ex.video_path || !!youtubeId(ex.video_url))

/**
 * Vídeo de un ejercicio. Si es un vídeo propio, primero se ve solo la imagen (muy ligera) y el vídeo
 * no se descarga hasta que se pulsa. Si no, se usa el enlace de YouTube.
 */
export function ExerciseVideo({ ex, autoPlay = false }: { ex: Ex; autoPlay?: boolean }) {
  const poster = useSigned(ex.poster_path)
  // El enlace del vídeo se pide junto con la imagen (sin descargar nada): al pulsar, empieza al instante
  const ready = useSigned(ex.video_path)
  const [src, setSrc] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const yt = youtubeId(ex.video_url)
  const box = { aspectRatio: '16/9', borderRadius: 16, overflow: 'hidden', background: '#000', position: 'relative' as const }
  if (ex.video_path) {
    if (src) return <div className="pop" style={box}><video src={src} poster={poster || undefined} preload="auto" controls autoPlay playsInline loop muted={autoPlay} style={{ width: '100%', height: '100%', objectFit: 'contain' }} /></div>
    return (
      <button className="pop press" style={{ ...box, width: '100%', display: 'block', background: poster ? `#111 url(${poster}) center/cover` : '#111' }} aria-label={`Ver vídeo de ${ex.name}`}
        onClick={async () => { if (ready) return setSrc(ready); setLoading(true); const u = await signedUrl(ex.video_path!); setLoading(false); if (u) setSrc(u) }}>
        <span className="avatar" style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%,-50%)', width: 56, height: 56, background: 'rgba(255,255,255,.92)', color: 'var(--ink)' }}>
          {loading ? <span className="tiny">…</span> : <Icon name="play" fill size={24} />}
        </span>
      </button>
    )
  }
  if (!yt) return null
  return (
    <div className="pop" style={box}>
      <iframe title={ex.name} width="100%" height="100%" src={`https://www.youtube-nocookie.com/embed/${yt}?rel=0&playsinline=1`} allow="encrypted-media; picture-in-picture" allowFullScreen style={{ border: 0 }} />
    </div>
  )
}

/** Miniatura cuadrada para la lista de ejercicios del entreno. */
export function ExerciseThumb({ ex, onClick, open }: { ex?: Ex | null; onClick: () => void; open: boolean }) {
  const [ref, seen] = useSeen<HTMLButtonElement>()
  const poster = useSigned(seen ? ex?.poster_path : null)
  const yt = youtubeId(ex?.video_url ?? null)
  const img = poster || (yt && seen ? `https://i.ytimg.com/vi/${yt}/mqdefault.jpg` : '')
  const any = hasVideo(ex)
  return (
    <button ref={ref} className="avatar press" style={{ width: any ? 76 : 52, height: 52, flexShrink: 0, borderRadius: 14, background: img ? `#111 url(${img}) center/cover` : any ? '#111' : 'var(--line-2)', color: any ? '#fff' : 'var(--mute-2)', position: 'relative', overflow: 'hidden', boxShadow: any ? 'inset 0 0 0 100px rgba(0,0,0,.28)' : 'none' }}
      onClick={onClick} aria-label={open ? 'Ocultar vídeo' : 'Ver vídeo'} aria-expanded={open} disabled={!any}><Icon name="play" fill size={20} /></button>
  )
}
