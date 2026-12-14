import { useEffect, useRef, useState } from 'react'
import { playImpacts, unlockAudio } from '../lib/sfx'
import { createPortal } from 'react-dom'
import { recordPrVideo } from './prVideo'
import { Icon } from '../ui/Icon'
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

/** Pausa entre cada golpe (s). */
const STEP = 0.32
/** Momentos de cada impacto (ms), para el sonido. */
export const impactTimes = (n: number) => Array.from({ length: n }, (_, i) => Math.round((0.25 + i * STEP) * 1000))

/**
 * Celebración de récord: la pantalla se oscurece y la portada se monta pieza a pieza.
 * Cada pieza cae "desde la pantalla" sobre la portada y tiembla como un impacto.
 */
export function PrBurst({ list, athlete, onDone }: { list: Rec[]; athlete?: string; onDone: () => void }) {
  const main = list[0]!
  const g = gain(main)
  const many = list.length > 1
  const first = (athlete ?? '').trim().split(/\s+/)[0] ?? ''
  const today = new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }).replace('.', '')
  // Orden de los golpes: 0 fondo, luego cada texto
  let n = 0
  const at = () => ({ ['--d' as string]: `${0.25 + n++ * STEP}s` })
  const bg = at()
  const t1 = at(), t2 = at(), t3 = at(), gainS = at(), hand = at(), box = at()
  const btn = { ['--d' as string]: `${0.25 + n * STEP + 0.15}s` }
  const magRef = useRef<HTMLDivElement>(null)
  const hits = n // número de golpes (fondo + textos)
  // Cada pieza toca la portada a ~38% de su animación: ahí suena el golpe. "RÉCORD" es el golpe grande.
  const soundTimes = Array.from({ length: hits }, (_, i) => 0.25 + i * STEP + (i === 0 ? 0.24 : 0.16))
  useEffect(() => { playImpacts(soundTimes, 2) }, [hits]) // eslint-disable-line react-hooks/exhaustive-deps

  const [vid, setVid] = useState<{ pct: number } | { file: File; url: string } | { error: string } | null>(null)
  async function makeVideo() {
    const el = magRef.current
    if (!el || vid) return
    unlockAudio()
    setVid({ pct: 0 })
    try {
      const file = await recordPrVideo(el, { start: 0.25, step: STEP, pieceDur: 0.42, bgDur: 0.6 }, { times: soundTimes, bigAt: 2 }, (pct) => setVid({ pct }))
      setVid({ file, url: URL.createObjectURL(file) })
    } catch (e) {
      console.error(e)
      setVid({ error: 'No se ha podido crear el vídeo en este dispositivo.' })
    }
  }
  async function share(file: File, url: string) {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] }).catch(() => {})
    } else {
      const a = document.createElement('a'); a.href = url; a.download = file.name; a.click()
    }
  }
  function closeVid() { if (vid && 'url' in vid) URL.revokeObjectURL(vid.url); setVid(null) }

  return createPortal(
    <div className="prb" role="dialog" aria-label="Nuevo récord personal">
      <div ref={magRef} className={'mag' + (list.length >= 4 ? ' compact' : '')} style={bg}>
        <button className="mag-save press no-capture" style={btn} onClick={makeVideo}><Icon name="share" size={15} stroke={2.4} /> Compartir</button>
        <span className="mag-date">{today}</span>
        <span className="mag-blob b1" /><span className="mag-blob b2" /><span className="mag-blob b3" />
        <h2 className="mag-title">
          <span className="mag-t1"><span className="slam" style={t1}>{many ? `${list.length} nuevos` : 'Nuevo'}</span></span>
          <span className="mag-t2 slam" style={t2}>{many ? 'Récords' : 'Récord'}</span>
          <span className="mag-t3 slam" style={t3}>{many ? 'Personales' : 'Personal'}</span>
        </h2>

        <div className="mag-gainrow slam" style={gainS}>
          {many ? <>
            <span className="mag-star-wrap"><span className="mag-star"><b>×{list.length}</b></span>
            </span><span className="mag-tape">récords en un<br />solo entreno</span>
          </> : <>
            <span className="mag-star-wrap"><span className="mag-star"><b>{g.big}</b><small>{g.unit}</small></span>
            </span><span className="mag-tape">más que tu<br />mejor marca</span>
          </>}
        </div>

        <p className="mag-hand slam" style={hand}><span>{first ? `¡Sigue así, ${first}!` : '¡Sigue así!'}</span></p>

        {many ? (
          <div className="mag-box mag-list slam" style={box}>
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
          <div className="mag-box slam" style={box}>
            <span className="mag-now">{fmtSet({ ...main.now, rir: null })}</span>
            <span className="mag-ex">{main.name}</span>
            <span className="mag-before">Antes: {fmtSet({ ...main.before, rir: null })}</span>
          </div>
        )}
        <button className="mag-btn press no-capture" style={btn} onClick={onDone}>Ver mi entreno</button>
      </div>
      {vid && (
        <div className="vid-sheet" role="dialog" aria-label="Compartir vídeo">
          {'pct' in vid && (
            <div className="vid-wait">
              <span className="vid-spin" />
              <strong>Creando tu vídeo… {vid.pct}%</strong>
              <span className="small" style={{ opacity: .7 }}>Tarda unos segundos. No cierres la app.</span>
            </div>
          )}
          {'error' in vid && (
            <div className="vid-wait">
              <strong>{vid.error}</strong>
              <button className="mag-btn" onClick={closeVid}>Volver</button>
            </div>
          )}
          {'file' in vid && (
            <div className="vid-ready">
              <video src={vid.url} autoPlay loop muted playsInline />
              <button className="vid-share press" onClick={() => share(vid.file, vid.url)}><Icon name="share" size={18} stroke={2.4} /> Compartir en Instagram</button>
              <span className="small" style={{ opacity: .7, textAlign: 'center' }}>Se abrirá el menú de compartir. Elige Instagram (historia o publicación) o "Guardar vídeo".</span>
              <button className="vid-close" onClick={closeVid}>Cerrar</button>
            </div>
          )}
        </div>
      )}
    </div>, document.body)
}
