import { useEffect, useRef, useState, type ReactNode } from 'react'
import { initials } from '../lib/format'
import { signedUrl } from '../lib/supabase'

export function Avatar({ name, path, size = 42 }: { name: string; path?: string | null; size?: number }) {
  const src = useSigned(path)
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.36 }}>
      {src ? <img src={src} alt="" /> : initials(name)}
    </span>
  )
}

/** true cuando el elemento está a punto de verse en pantalla (para no cargar imágenes que nadie mira). */
export function useSeen<T extends Element>() {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    const el = ref.current
    if (seen || !el) return
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect() } }, { rootMargin: '300px' })
    io.observe(el)
    return () => io.disconnect()
  }, [seen])
  return [ref, seen] as const
}

export function useSigned(path?: string | null) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    let live = true
    if (path) signedUrl(path).then((u) => live && setUrl(u))
    else setUrl('')
    return () => { live = false }
  }, [path])
  return url
}

export function Ring({ pct, size = 84, label }: { pct: number; size?: number; label?: string }) {
  const r = size / 2 - 8, c = 2 * Math.PI * r
  const [v, setV] = useState(0)
  useEffect(() => { const id = requestAnimationFrame(() => setV(pct)); return () => cancelAnimationFrame(id) }, [pct])
  return (
    <svg width={size} height={size} style={{ flexShrink: 0 }} role="img" aria-label={label ?? `${Math.round(pct)}%`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#E8EFFE" strokeWidth="9" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#3B82F6" strokeWidth="9" strokeLinecap="round" opacity={v > 0 ? 1 : 0}
        strokeDasharray={`${(c * Math.min(100, v)) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: 'stroke-dasharray 1s cubic-bezier(.2,.8,.2,1)' }} />
      <text x="50%" y="50%" dy="6" textAnchor="middle" fill="#0B0B12" fontSize="18" fontWeight="700">{Math.round(pct)}%</text>
    </svg>
  )
}

export function LineChart({ values, height = 120, labels }: { values: number[]; height?: number; labels?: string[] }) {
  if (values.length < 2) return <div className="empty small">Aún no hay suficientes datos para la gráfica.</div>
  const w = 320, pad = 8
  const mn = Math.min(...values), mx = Math.max(...values), span = mx - mn || 1
  const pts = values.map((v, i) => [pad + (i * (w - 2 * pad)) / (values.length - 1), pad + (1 - (v - mn) / span) * (height - 2 * pad)])
  const last = pts[pts.length - 1]!
  return (
    <svg viewBox={`0 0 ${w} ${height}`} width="100%" height={height} role="img" aria-label="Gráfica de evolución" className="enter">
      {[0.25, 0.5, 0.75].map((f) => <line key={f} x1="0" x2={w} y1={height * f} y2={height * f} stroke="#EEF1F6" />)}
      <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke="#2563EB" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="6" fill="#2563EB" stroke="#fff" strokeWidth="3" />
      {labels && <title>{labels.join(', ')}</title>}
    </svg>
  )
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button className="switch" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}><span /></button>
  )
}

export function Sheet({ children, onClose, title }: { children: ReactNode; onClose: () => void; title?: string }) {
  return (
    <div className="overlay sheet" role="dialog" aria-label={title}>
      <div className="overlay-inner page stack" style={{ ['--gap' as string]: '16px' }}>
        <button className="mute" style={{ alignSelf: 'flex-start', fontSize: 14 }} onClick={onClose}>Cerrar</button>
        {title && <h1 className="display h1">{title}</h1>}
        {children}
      </div>
    </div>
  )
}

export function Loading() {
  return <div className="empty">Cargando…</div>
}

export function adherenceColor(p: number) {
  return p >= 85 ? 'var(--blue)' : p >= 60 ? 'var(--mute-2)' : 'var(--warn)'
}
