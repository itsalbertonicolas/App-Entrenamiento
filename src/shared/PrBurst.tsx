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
  const many = list.length > 1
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

      <div className={"mag" + (list.length >= 4 ? " compact" : "")}>
        <span className="mag-date">{today}</span>
        <span className="mag-blob b1" /><span className="mag-blob b2" /><span className="mag-blob b3" />
        <h2 className="mag-title">
          <span className="mag-t1">{many ? `${list.length} nuevos` : 'Nuevo'}</span>
          <span className="mag-t2">{many ? 'Récords' : 'Récord'}</span>
          <span className="mag-t3">{many ? 'Personales' : 'Personal'}</span>
        </h2>

        {many ? (
          <div className="mag-gainrow">
            <span className="mag-star"><b>×{list.length}</b></span>
            <span className="mag-tape">récords en un<br />solo entreno</span>
          </div>
        ) : (
          <div className="mag-gainrow">
            <span className="mag-star"><b>{g.big}</b><small>{g.unit}</small></span>
            <span className="mag-tape">más que tu<br />mejor marca</span>
          </div>
        )}

        <p className="mag-hand"><span>{first ? `¡Sigue así, ${first}!` : '¡Sigue así!'}</span></p>

        {many ? (
          <div className="mag-box mag-list">
            {list.map((r) => {
              const x = gain(r)
              return (
                <div key={r.name} className="mag-li">
                  <span className="mag-li-txt"><span className="mag-ex">{r.name}</span><span className="mag-li-now">{fmtSet({ ...r.now, rir: null })}</span></span>
                  <span className="mag-chip">{x.big} {x.unit}</span>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="mag-box">
            <span className="mag-now">{fmtSet({ ...main.now, rir: null })}</span>
            <span className="mag-ex">{main.name}</span>
            <span className="mag-before">Antes: {fmtSet({ ...main.before, rir: null })}</span>
          </div>
        )}
        <button className="mag-btn press" onClick={onDone}>Ver mi entreno</button>
      </div>
    </div>, document.body)
}

