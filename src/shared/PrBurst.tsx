import { useMemo } from 'react'
import { createPortal } from 'react-dom'
import { fmtSet, type SetVal } from '../lib/training'
import '@fontsource/anton/latin-400.css'
import '@fontsource/permanent-marker/latin-400.css'

type Rec = { name: string; now: SetVal; before: SetVal }

const fmtNum = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',')
/** Lo que ha mejorado, en corto: "+5 kg" o "+2 reps". */
function gain(r: Rec) {
  const dw = (r.now.weight ?? 0) - (r.before.weight ?? 0)
  if (dw > 0) return { big: `+${fmtNum(dw)}`, unit: 'kg' }
  const dr = (r.now.reps ?? 0) - (r.before.reps ?? 0)
  return { big: `+${Math.max(dr, 1)}`, unit: dr === 1 ? 'rep' : 'reps' }
}

/** Momento de la explosión (ms). Aquí sonará el sonido. */
export const BURST_AT = 2000

/**
 * Celebración de récord: la pantalla se oscurece, un destello carga en el centro
 * unos 2 segundos, explota y sale una portada de revista con el récord.
 */
export function PrBurst({ list, athlete, onDone }: { list: Rec[]; athlete?: string; onDone: () => void }) {
  const main = list[0]!
  const g = gain(main)
  const first = (athlete ?? '').trim().split(/\s+/)[0] ?? ''
  const today = new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }).replace('.', '')
  const sparks = useMemo(() => Array.from({ length: 70 }, (_, i) => {
    const a = (i / 70) * Math.PI * 2 + (i % 3) * 0.11
    const d = 170 + ((i * 53) % 220)
    return { x: Math.cos(a) * d, y: Math.sin(a) * d, s: 4 + (i % 4) * 3, c: ['#FACC15', '#F59E0B', '#60A5FA', '#FFFFFF', '#FDE68A'][i % 5], dl: (i % 7) * 0.015, r: i % 3 === 0 }
  }), [])
  const inward = useMemo(() => Array.from({ length: 18 }, (_, i) => {
    const a = (i / 18) * Math.PI * 2
    return { x: Math.cos(a) * 150, y: Math.sin(a) * 150, dl: (i % 6) * 0.28 }
  }), [])

  return createPortal(
    <div className="prb" role="dialog" aria-label="Nuevo récord personal">
      <div className="prb-fx" aria-hidden="true">
        {inward.map((p, i) => <span key={i} className="prb-in" style={{ ['--x' as string]: `${p.x}px`, ['--y' as string]: `${p.y}px`, animationDelay: `${p.dl}s` }} />)}
        <span className="prb-core" />
        <span className="prb-flash" />
        <span className="prb-ring" /><span className="prb-ring r2" /><span className="prb-ring r3" />
        {sparks.map((p, i) => (
          <span key={i} className="prb-p" style={{ ['--x' as string]: `${p.x}px`, ['--y' as string]: `${p.y}px`, width: p.s, height: p.r ? p.s * 2 : p.s, borderRadius: p.r ? 2 : '50%', background: p.c, animationDelay: `${BURST_AT / 1000 + p.dl}s` }} />
        ))}
      </div>

      <div className="mag">
        <span className="mag-date">{today}</span>
        <span className="mag-blob b1" /><span className="mag-blob b2" /><span className="mag-blob b3" />
        <h2 className="mag-title">
          <span className="mag-t1">Nuevo</span>
          <span className="mag-t2">Récord</span>
          <span className="mag-t3">Personal</span>
        </h2>

        <div className="mag-gainrow">
          <span className="mag-star"><b>{g.big}</b><small>{g.unit}</small></span>
          <span className="mag-tape">más que tu<br />mejor marca</span>
        </div>

        {first ? <p className="mag-hand"><span>{phrase(first, main.name)}</span></p> : <p className="mag-hand"><span>¡Sigues mejorando!</span></p>}

        <div className="mag-box">
          <span className="mag-now">{fmtSet({ ...main.now, rir: null })}</span>
          <span className="mag-ex">{main.name}</span>
          <span className="mag-before">Antes: {fmtSet({ ...main.before, rir: null })}</span>
        </div>
        {list.length > 1 && (
          <div className="mag-more">
            {list.slice(1).map((r) => <span key={r.name}><b>{r.name}</b> · {fmtSet({ ...r.now, rir: null })}</span>)}
          </div>
        )}
        <button className="mag-btn press" onClick={onDone}>Ver mi entreno</button>
      </div>
    </div>, document.body)
}

const PHRASES = [
  (n: string) => `¡${n}, lo has vuelto a conseguir!`,
  (n: string) => `${n}, sigues mejorando. ¡A por más!`,
  (n: string) => `¡Imparable, ${n}!`,
  (n: string) => `${n}, el esfuerzo da frutos.`,
  (n: string) => `¡Eres más fuerte que ayer, ${n}!`,
]
function phrase(name: string, seed: string) {
  const i = [...(name + seed + new Date().getDate())].reduce((a, c) => a + c.charCodeAt(0), 0) % PHRASES.length
  return PHRASES[i]!(name)
}
