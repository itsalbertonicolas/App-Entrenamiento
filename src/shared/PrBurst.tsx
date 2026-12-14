import { useMemo } from 'react'
import { createPortal } from 'react-dom'
import { fmtSet, type SetVal } from '../lib/training'

type Rec = { name: string; now: SetVal; before: SetVal }

/** Celebración de récord: oscurece la pantalla y explota desde el centro. */
export function PrBurst({ list, onDone }: { list: Rec[]; onDone: () => void }) {
  const parts = useMemo(() => Array.from({ length: 64 }, (_, i) => {
    const a = (i / 64) * Math.PI * 2 + (i % 3) * 0.13
    const d = 150 + ((i * 53) % 190)
    return { x: Math.cos(a) * d, y: Math.sin(a) * d, s: 5 + (i % 4) * 3, c: ['#FACC15', '#F59E0B', '#60A5FA', '#FFFFFF', '#FDE68A'][i % 5], dl: (i % 6) * 0.02, r: i % 3 === 0 }
  }), [])
  return createPortal(
    <div className="prb" role="dialog" aria-label="Nuevo récord">
      <div className="prb-stage" aria-hidden="true">
        <span className="prb-flash" />
        <span className="prb-ring" /><span className="prb-ring r2" /><span className="prb-ring r3" />
        <span className="prb-rays" />
        {parts.map((p, i) => (
          <span key={i} className="prb-p" style={{ ['--x' as string]: `${p.x}px`, ['--y' as string]: `${p.y}px`, width: p.s, height: p.r ? p.s * 2 : p.s, borderRadius: p.r ? 2 : '50%', background: p.c, animationDelay: `${0.18 + p.dl}s` }} />
        ))}
        <span className="prb-word">Nuevo<br />récord<br /><small>personal</small></span>
      </div>
      <div className="prb-body">
        <div className="stack" style={{ width: '100%', ['--gap' as string]: '10px' }}>
          {list.map((r, i) => (
            <div key={r.name} className="prb-card" style={{ animationDelay: `${1.05 + i * 0.12}s` }}>
              <span className="prb-ex">{r.name}</span>
              <span className="prb-now num">{fmtSet({ ...r.now, rir: null })}</span>
              <span className="prb-before">Antes: {fmtSet({ ...r.before, rir: null })}</span>
            </div>
          ))}
        </div>
        <button className="prb-btn press" onClick={onDone}>Ver mi entreno</button>
      </div>
    </div>, document.body)
}
