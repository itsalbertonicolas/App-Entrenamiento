import { useEffect, useRef, useState } from 'react'
import { playImpacts } from '../lib/sfx'
import { createPortal } from 'react-dom'
import { toPng } from 'html-to-image'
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

  // La foto se prepara sola al terminar la animación, para que "Compartir" abra el menú al momento
  const photo = useRef<Promise<File | null> | null>(null)
  const makePhoto = () => {
    if (photo.current) return photo.current
    const el = magRef.current
    if (!el) return Promise.resolve(null)
    const opts = { pixelRatio: Math.min(3, 1080 / el.offsetWidth), cacheBust: true, filter: (node: HTMLElement) => !node.classList?.contains('no-capture') }
    photo.current = (async () => {
      try {
        await toPng(el, opts) // primera pasada: carga las fuentes (iPhone)
        const url = await toPng(el, opts)
        const blob = await (await fetch(url)).blob()
        return new File([blob], 'nuevo-record.png', { type: 'image/png' })
      } catch { photo.current = null; return null }
    })()
    return photo.current
  }
  useEffect(() => {
    const t = setTimeout(() => void makePhoto(), (0.25 + n * STEP + 0.9) * 1000)
    return () => clearTimeout(t)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const [ready, setReady] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  async function sharePhoto(file: File) {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] }).catch(() => {})
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click()
    }
  }
  async function onShare() {
    if (busy) return
    setBusy(true)
    const file = await makePhoto()
    setBusy(false)
    if (!file) return
    // Si la foto ya estaba lista se comparte directo; si no, el iPhone pide un segundo toque
    try { await sharePhoto(file) } catch { setReady(file) }
  }

  return createPortal(
    <div className="prb" role="dialog" aria-label="Nuevo récord personal">
      <div ref={magRef} className={'mag' + (list.length >= 4 ? ' compact' : '')} style={bg}>
        <button className="mag-save press no-capture" style={btn} onClick={onShare} disabled={busy}><Icon name="share" size={15} stroke={2.4} /> {busy ? 'Preparando…' : 'Compartir'}</button>
        <span className="mag-date">{today}</span>
        <span className="mag-blob b1" /><span className="mag-blob b2" /><span className="mag-blob b3" />
        <h2 className="mag-title">
          <span className="mag-t1"><span className="slam relief" style={t1} data-text={many ? `${list.length} nuevos` : 'Nuevo'}>{many ? `${list.length} nuevos` : 'Nuevo'}</span></span>
          <span className="mag-t2 slam relief" style={t2} data-text={many ? 'Récords' : 'Récord'}>{many ? 'Récords' : 'Récord'}</span>
          <span className="mag-t3 slam" style={t3}>{many ? 'Personales' : 'Personal'}</span>
        </h2>

        <div className="mag-gainrow slam" style={gainS}>
          {many ? <>
            <span className="mag-star-wrap"><span className="mag-star mag-star-sh" aria-hidden="true" /><span className="mag-star"><b>×{list.length}</b></span>
            </span><span className="mag-tape">récords en un<br />solo entreno</span>
          </> : <>
            <span className="mag-star-wrap"><span className="mag-star mag-star-sh" aria-hidden="true" /><span className="mag-star"><b>{g.big}</b><small>{g.unit}</small></span>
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
      {ready && (
        <div className="vid-sheet" role="dialog" aria-label="Compartir foto">
          <div className="vid-ready">
            <button className="vid-share press" onClick={() => { void sharePhoto(ready); setReady(null) }}><Icon name="share" size={18} stroke={2.4} /> Compartir foto</button>
            <button className="vid-close" onClick={() => setReady(null)}>Cancelar</button>
          </div>
        </div>
      )}
    </div>, document.body)
}
