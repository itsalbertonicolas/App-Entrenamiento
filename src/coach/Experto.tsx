import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useSession } from '../lib/session'
import { VISOR_POR_DEFECTO, importarLibro, leerPagina, paginasCargadas, pideLiteral } from '../lib/libro'
import { Icon } from '../ui/Icon'
import { useToast } from '../ui/Toast'

type Hallazgo = { n: number; titulo: string; fragmento: string }
type Msg =
  | { role: 'user'; text: string }
  | { role: 'resultados'; hallazgos: Hallazgo[] }
  | { role: 'aviso'; text: string }
  | { role: 'pagina'; n: number; titulo: string; texto: string }

const GUARDADO = 'experto-chat'
const EJEMPLOS = ['series semanales hipertrofia', '¿Qué pone en la página 300?', 'progresión principiante', 'entrenar al fallo']

/** Experto: buscador en forma de chat sobre el libro del curso. Todo es texto literal del libro, sin IA y sin coste. */
export default function Experto() {
  const { profile } = useSession()
  const toast = useToast()
  const [msgs, setMsgs] = useState<Msg[]>(() => { try { return JSON.parse(localStorage.getItem(GUARDADO) ?? '[]') as Msg[] } catch { return [] } })
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [total, setTotal] = useState<number | null>(null)
  const [verPagina, setVerPagina] = useState<number | null>(null)
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => { void paginasCargadas().then(setTotal) }, [])
  useEffect(() => { localStorage.setItem(GUARDADO, JSON.stringify(msgs.slice(-60))); end.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs])

  async function enviar(q = draft) {
    const text = q.trim()
    if (!text || busy) return
    setDraft('')
    const next: Msg[] = [...msgs, { role: 'user', text }]
    setMsgs(next)
    setBusy(true)
    try {
      const lit = pideLiteral(text)
      if (lit) {
        const { data } = await supabase.from('libro_paginas').select('n, titulo, texto').gte('n', lit[0]).lte('n', lit[1]).order('n')
        const pags = (data ?? []) as { n: number; titulo: string; texto: string }[]
        setMsgs([...next, ...(pags.length ? pags.map((p) => ({ role: 'pagina' as const, ...p })) : [{ role: 'aviso' as const, text: 'Esa página no existe en el libro.' }])])
        return
      }
      const { data, error } = await supabase.rpc('buscar_libro', { q: text, k: 10 })
      if (error) throw new Error('No se pudo buscar en el libro')
      const hallazgos = (data ?? []) as Hallazgo[]
      setMsgs([...next, hallazgos.length ? { role: 'resultados', hallazgos } : { role: 'aviso', text: 'El libro no menciona esas palabras. Prueba con otras (por ejemplo un sinónimo) o pide una página concreta.' }])
    } catch (e) {
      toast((e as Error).message)
      setMsgs(next.slice(0, -1)); setDraft(text)
    } finally { setBusy(false) }
  }

  if (total === 0) return <CargarLibro coachId={profile!.id} onDone={(n) => setTotal(n)} />

  return (
    <div className="stack enter" style={{ ['--gap' as string]: '14px', paddingBottom: 90 }}>
      <div className="row between">
        <span className="stack" style={{ ['--gap' as string]: '2px' }}>
          <h1 className="display h1">Experto</h1>
          <span className="small mute">Busca en el Manual Experto en Culturismo Natural{total ? ` · ${total} páginas` : ''}</span>
        </span>
        {msgs.length > 0 && <button className="btn sm ghost" onClick={() => setMsgs([])}><Icon name="reset" size={16} />Nueva</button>}
      </div>

      {msgs.length === 0 && (
        <div className="card stack" style={{ maxWidth: 640 }}>
          <strong>Pregúntale lo que quieras del libro</strong>
          <span className="small mute">Escribe un tema o una pregunta y te enseña las páginas donde el libro habla de ello, con el texto tal cual. Si le pides una página, te la muestra entera, palabra por palabra. No usa IA ni internet: solo lo que pone el libro.</span>
          <div className="stack" style={{ ['--gap' as string]: '8px' }}>
            {EJEMPLOS.map((e) => <button key={e} className="btn ghost" style={{ justifyContent: 'flex-start', height: 'auto', padding: '10px 14px', textAlign: 'left' }} onClick={() => enviar(e)}>{e}</button>)}
          </div>
        </div>
      )}

      <div className="stack" style={{ ['--gap' as string]: '12px', maxWidth: 760 }}>
        {msgs.map((m, i) => m.role === 'user' ? (
          <div key={i} style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <div style={{ background: 'var(--blue)', color: '#fff', padding: '10px 14px', borderRadius: '18px 18px 4px 18px', maxWidth: '85%', whiteSpace: 'pre-wrap' }}>{m.text}</div>
          </div>
        ) : m.role === 'pagina' ? (
          <div key={i} className="card stack" style={{ ['--gap' as string]: '8px' }}>
            <div className="row between"><strong>Página {m.n}</strong><span className="pill" style={{ background: 'var(--blue-soft)', color: 'var(--blue-deep)' }}>Texto literal del libro</span></div>
            {m.titulo && <span className="small mute">{m.titulo}</span>}
            <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.55, fontSize: 15 }}>{m.texto || 'Esta página solo tiene imágenes, no hay texto que mostrar.'}</div>
          </div>
        ) : m.role === 'aviso' ? (
          <div key={i} className="card small mute">{m.text}</div>
        ) : (
          <div key={i} className="stack" style={{ ['--gap' as string]: '8px' }}>
            <span className="tiny mute">{m.hallazgos.length === 1 ? '1 página' : `${m.hallazgos.length} páginas`} del libro, de más a menos relevante · texto literal</span>
            {m.hallazgos.map((h) => (
              <button key={h.n} className="card stack press" style={{ ['--gap' as string]: '6px', textAlign: 'left', width: '100%' }} onClick={() => setVerPagina(h.n)}>
                <span className="row between"><strong>Página {h.n}</strong><span className="small" style={{ color: 'var(--blue-deep)' }}>Ver página entera</span></span>
                {h.titulo && <span className="small mute">{h.titulo}</span>}
                <span style={{ lineHeight: 1.55, fontSize: 15, whiteSpace: 'pre-wrap' }}><Resaltado texto={h.fragmento} /></span>
              </button>
            ))}
          </div>
        ))}
        {busy && <div className="card small mute">Buscando en el libro…</div>}
        <div ref={end} />
      </div>

      <div className="row" style={{ position: 'sticky', bottom: 'calc(84px + env(safe-area-inset-bottom))', background: 'var(--bg)', padding: '10px 0', ['--gap' as string]: '8px', maxWidth: 760 }}>
        <label className="visually-hidden" htmlFor="experto-input">Pregunta</label>
        <input id="experto-input" className="input" style={{ borderRadius: 999 }} placeholder="Busca un tema o pide una página…" value={draft} disabled={busy}
          onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void enviar() }} />
        <button className="avatar press" style={{ width: 46, height: 46, background: 'var(--blue)', color: '#fff', flexShrink: 0 }} onClick={() => enviar()} disabled={busy || !draft.trim()} aria-label="Preguntar"><Icon name="send" size={20} /></button>
      </div>

      {verPagina != null && <PaginaModal key={verPagina} n={verPagina} onClose={() => setVerPagina(null)} onGo={setVerPagina} />}
    </div>
  )
}

/** Pinta en negrita las palabras que Postgres marca entre [[ ]]. El texto no cambia. */
function Resaltado({ texto }: { texto: string }) {
  return <>{texto.split(/(\[\[.*?\]\])/).map((t, i) => t.startsWith('[[') ? <mark key={i} style={{ background: 'var(--blue-soft)', color: 'inherit', borderRadius: 3 }}>{t.slice(2, -2)}</mark> : t)}</>
}

function PaginaModal({ n, onClose, onGo }: { n: number; onClose: () => void; onGo: (n: number) => void }) {
  const [p, setP] = useState<{ n: number; titulo: string; texto: string } | null | undefined>(undefined)
  useEffect(() => { void leerPagina(n).then(setP) }, [n])
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal sheet stack" role="dialog" aria-label={`Página ${n}`} onClick={(e) => e.stopPropagation()} style={{ maxWidth: 680 }}>
        <div className="row between">
          <strong>Página {n}</strong>
          <span className="row" style={{ ['--gap' as string]: '6px' }}>
            <button className="btn sm ghost" onClick={() => onGo(n - 1)} disabled={n <= 1} aria-label="Página anterior"><Icon name="back" size={16} /></button>
            <button className="btn sm ghost" onClick={() => onGo(n + 1)} aria-label="Página siguiente"><Icon name="next" size={16} /></button>
            <button className="btn sm ghost" onClick={onClose} aria-label="Cerrar"><Icon name="x" size={16} /></button>
          </span>
        </div>
        {p === undefined ? <span className="small mute">Cargando…</span> : !p ? <span className="small mute">Esa página no existe.</span> : (
          <>
            {p.titulo && <span className="small mute">{p.titulo}</span>}
            <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.55, fontSize: 15 }}>{p.texto || 'Esta página solo tiene imágenes, no hay texto que mostrar.'}</div>
          </>
        )}
      </div>
    </div>
  )
}

/** Primera vez: carga el libro desde su visor online (unos segundos). */
function CargarLibro({ coachId, onDone }: { coachId: string; onDone: (n: number) => void }) {
  const toast = useToast()
  const [url, setUrl] = useState(VISOR_POR_DEFECTO)
  const [prog, setProg] = useState<number | null>(null)
  async function go() {
    setProg(0)
    try { const n = await importarLibro(coachId, url, setProg); toast(`Libro cargado: ${n} páginas`); onDone(n) }
    catch (e) { toast((e as Error).message); setProg(null) }
  }
  return (
    <div className="stack enter" style={{ ['--gap' as string]: '18px' }}>
      <h1 className="display h1">Experto</h1>
      <section className="card stack" style={{ maxWidth: 640 }}>
        <strong>Cargar el libro</strong>
        <span className="small mute">Se guarda en tu cuenta y solo tú puedes verlo. Solo hay que hacerlo una vez.</span>
        <div className="field"><label htmlFor="ex-url">Enlace del visor del libro</label><input id="ex-url" className="input" value={url} onChange={(e) => setUrl(e.target.value)} /></div>
        <button className="btn" onClick={go} disabled={prog != null}>{prog == null ? 'Cargar libro' : `Cargando… ${Math.round(prog * 100)}%`}</button>
      </section>
    </div>
  )
}
