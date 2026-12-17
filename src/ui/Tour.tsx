import { useCallback, useEffect, useLayoutEffect, useState } from 'react'

// Tour guiado del primer arranque: todo se ve borroso y en gris menos la parte que se explica.
const KEY = 'doryoku-tour'
export const startTour = () => { try { localStorage.setItem(KEY, 'pending') } catch { /* nada */ } }
export const tourPending = () => { try { return localStorage.getItem(KEY) === 'pending' } catch { return false } }
const endTour = () => { try { localStorage.setItem(KEY, 'done') } catch { /* nada */ } }

const STEPS = [
  { id: 'today', h: 'Tu entreno de hoy', p: 'Aquí aparece lo que te toca cada día. Pulsa y te guío serie a serie.' },
  { id: 'week', h: 'Tu semana', p: 'Los días con tareas se marcan. Al completarlos sube tu cumplimiento y tu racha.' },
  { id: 'fab', h: 'Registra otras actividades', p: '¿Has salido a correr o a jugar al pádel? Apúntalo aquí con el botón +.' },
  { id: 'agenda', h: 'Agenda', p: 'Tu calendario: entrenos, check-ins y los mensajes que te programe Alberto.' },
  { id: 'evolucion', h: 'Evolución', p: 'Peso, medidas, fotos y cómo suben tus cargas.' },
  { id: 'mensajes', h: 'Habla con Alberto', p: 'Dudas, vídeos de técnica o cómo te ha ido. Te responde aquí.' },
]

type R = { x: number; y: number; w: number; h: number; r: number }

export default function Tour({ onClose }: { onClose: () => void }) {
  // Esperamos a que la pantalla de inicio cargue sus datos antes de ver qué partes hay para enseñar.
  const [steps, setSteps] = useState<typeof STEPS | null>(null)
  useEffect(() => {
    const t = setTimeout(() => setSteps(STEPS.filter((s) => document.querySelector(`[data-tour="${s.id}"]`))), 900)
    return () => clearTimeout(t)
  }, [])
  const [i, setI] = useState(0)
  const [rect, setRect] = useState<R | null>(null)
  const [tipH, setTipH] = useState(160)
  const step = steps?.[i]

  const measure = useCallback(() => {
    if (!step) return
    const el = document.querySelector(`[data-tour="${step.id}"]`) as HTMLElement | null
    if (!el) return setRect(null)
    const b = el.getBoundingClientRect()
    const round = parseFloat(getComputedStyle(el).borderRadius) || 16
    const pad = 6
    setRect({ x: b.left - pad, y: b.top - pad, w: b.width + pad * 2, h: b.height + pad * 2, r: Math.min(round + pad, (b.height + pad * 2) / 2) })
  }, [step])

  useLayoutEffect(() => {
    const el = step && document.querySelector(`[data-tour="${step.id}"]`)
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    measure()
    const t = setTimeout(measure, 350)
    return () => clearTimeout(t)
  }, [measure, step])
  useEffect(() => {
    addEventListener('resize', measure); addEventListener('scroll', measure, true)
    return () => { removeEventListener('resize', measure); removeEventListener('scroll', measure, true) }
  }, [measure])

  function close() { endTour(); onClose() }
  useEffect(() => { if (steps && !steps.length) { endTour(); onClose() } }, [steps, onClose])
  if (!steps || !step) return null

  const vw = innerWidth, vh = innerHeight
  const hole = rect ? `M0 0H${vw}V${vh}H0Z M${rect.x + rect.r} ${rect.y}H${rect.x + rect.w - rect.r}A${rect.r} ${rect.r} 0 0 1 ${rect.x + rect.w} ${rect.y + rect.r}V${rect.y + rect.h - rect.r}A${rect.r} ${rect.r} 0 0 1 ${rect.x + rect.w - rect.r} ${rect.y + rect.h}H${rect.x + rect.r}A${rect.r} ${rect.r} 0 0 1 ${rect.x} ${rect.y + rect.h - rect.r}V${rect.y + rect.r}A${rect.r} ${rect.r} 0 0 1 ${rect.x + rect.r} ${rect.y}Z` : `M0 0H${vw}V${vh}H0Z`
  const mask = `url("data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${vw}' height='${vh}'><path fill-rule='evenodd' fill='#000' d='${hole}'/></svg>`)}")`
  const below = rect ? rect.y + rect.h / 2 < vh / 2 : true
  const tipW = Math.min(vw - 32, 380), tipX = (vw - tipW) / 2
  const tipY = rect ? (below ? rect.y + rect.h + 16 : rect.y - 16 - tipH) : vh / 2 - tipH / 2
  const arrowX = rect ? Math.max(20, Math.min(tipW - 38, rect.x + rect.w / 2 - tipX - 9)) : -100

  return (
    <div className="tour" role="dialog" aria-modal="true" aria-label="Tour de la app">
      <div className="tour-blur" style={{ WebkitMaskImage: mask, maskImage: mask }} onClick={() => undefined} />
      {rect && <div className="tour-ring" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h, borderRadius: rect.r }} />}
      <div className="tour-tip pop" key={i} ref={(n) => { if (n && Math.abs(n.offsetHeight - tipH) > 2) setTipH(n.offsetHeight) }} style={{ left: tipX, top: tipY, width: tipW }}>
        <span className="tour-arrow" style={{ left: arrowX, ...(below ? { top: -8 } : { bottom: -8 }) }} />
        <span className="tour-k">{i + 1} de {steps.length}</span>
        <h3>{step.h}</h3>
        <p>{step.p}</p>
        <div className="tour-act">
          <button onClick={close}>Saltar</button>
          <button className="tour-next" onClick={() => (i < steps.length - 1 ? setI(i + 1) : close())}>{i < steps.length - 1 ? 'Siguiente' : 'Terminar'}</button>
        </div>
      </div>
    </div>
  )
}
