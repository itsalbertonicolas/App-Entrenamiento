import { type ReactNode, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { authHeaders, supabase } from '../lib/supabase'
import { useSession } from '../lib/session'
import { VISOR_POR_DEFECTO, imagenPagina, importarLibro, leerPagina, paginasCargadas, pideLiteral } from '../lib/libro'
import { Icon } from '../ui/Icon'
import { useToast } from '../ui/Toast'

type Hallazgo = { n: number; titulo: string; fragmento: string }
type Msg =
  | { role: 'user'; text: string }
  | { role: 'resultados'; hallazgos: Hallazgo[]; consulta?: string; ia?: Record<number, string> | string }
  | { role: 'aviso'; text: string }
  | { role: 'respuesta'; texto: string; paginas: number[]; consulta: string }
  | { role: 'pagina'; n: number; titulo: string; texto: string; imagen?: string }

const GUARDADO = 'experto-chat'
type Favorito = { id: string; carpeta: string; consulta: string; tipo: 'pagina' | 'respuesta' | 'consulta'; pagina: number | null; texto: string; paginas: number[] }
/** Lo que se guarda en favoritos: una página del libro o una respuesta de la IA (con su pregunta como título). */
type NuevoFav = { tipo: 'pagina'; pagina: number; consulta: string } | { tipo: 'respuesta'; texto: string; paginas: number[]; consulta: string }
const COLS_FAV = 'id, carpeta, consulta, tipo, pagina, texto, paginas'
const claveFav = (x: NuevoFav) => x.tipo === 'pagina' ? `p${x.pagina}` : `r${x.texto.slice(0, 60)}`
const esMismo = (f: Favorito, x: NuevoFav) => f.tipo === x.tipo && (x.tipo === 'pagina' ? f.pagina === x.pagina : f.texto === x.texto)
const tituloFav = (f: Favorito | NuevoFav) => f.tipo === 'pagina' ? `Página ${f.pagina}${f.consulta ? ` · ${f.consulta}` : ''}` : f.consulta

/** Experto: buscador en forma de chat sobre el libro del curso. Todo es texto literal del libro, sin IA y sin coste. */
export default function Experto() {
  const { profile } = useSession()
  const toast = useToast()
  const [msgs, setMsgs] = useState<Msg[]>(() => { try { return JSON.parse(localStorage.getItem(GUARDADO) ?? '[]') as Msg[] } catch { return [] } })
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [total, setTotal] = useState<number | null>(null)
  const [verPagina, setVerPagina] = useState<number | null>(null)
  const [verConsulta, setVerConsulta] = useState('')
  const [favs, setFavs] = useState<Favorito[]>([])
  const [guardar, setGuardar] = useState<NuevoFav | null>(null)
  const [verRespuesta, setVerRespuesta] = useState<Favorito | null>(null)
  const [brillo, setBrillo] = useState('')
  const [verFavs, setVerFavs] = useState(false)
  const [explicando, setExplicando] = useState<string | null>(null)
  const end = useRef<HTMLDivElement>(null)

  /** Botón para guardar una página o una respuesta en favoritos (relleno si ya está guardada). */
  const Guardar = ({ item }: { item: NuevoFav }) => {
    const ya = favs.some((f) => esMismo(f, item))
    return (
      <button className="btn sm ghost" style={{ height: 30, padding: '0 10px' }} onClick={() => setGuardar(item)} aria-label="Guardar en favoritos">
        <span className={`ex-star${ya ? ' on' : ''}${brillo === claveFav(item) ? ' brilla' : ''}`}><Icon name="star" size={15} fill={ya} /></span>{ya ? 'En favoritos' : 'Guardar'}
      </button>
    )
  }

  async function desarrollar(i: number, n: number) {
    const m = msgs[i]
    const clave = `${i}-${n}`
    if (m?.role !== 'resultados' || !m.consulta || explicando != null) return
    setExplicando(clave)
    try {
      const r = await fetch('/api/explicar', { method: 'POST', headers: { ...(await authHeaders()), 'content-type': 'application/json' },
        body: JSON.stringify({ pregunta: m.consulta, paginas: [n] }) })
      const d = (await r.json().catch(() => ({}))) as { texto?: string; error?: string }
      if (!r.ok || !d.texto) throw new Error(d.error ?? 'La IA no está disponible ahora mismo')
      setMsgs((all) => all.map((x, j) => j === i && x.role === 'resultados' ? { ...x, ia: { ...(typeof x.ia === 'object' ? x.ia : {}), [n]: d.texto! } } : x))
    } catch (e) { toast((e as Error).message) } finally { setExplicando(null) }
  }


  const cargarFavs = () => supabase.from('libro_favoritos').select(COLS_FAV).order('carpeta').order('created_at')
    .then(({ data }) => setFavs((data ?? []) as Favorito[]))
  useEffect(() => { void supabase.from('libro_favoritos').select(COLS_FAV).order('carpeta').order('created_at')
    .then(({ data }) => setFavs((data ?? []) as Favorito[])) }, [])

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
        const { data } = await supabase.from('libro_paginas').select('n, titulo, texto, imagen').gte('n', lit[0]).lte('n', lit[1]).order('n')
        const pags = (data ?? []) as { n: number; titulo: string; texto: string; imagen: string }[]
        setMsgs([...next, ...(pags.length ? pags.map((p) => ({ role: 'pagina' as const, ...p })) : [{ role: 'aviso' as const, text: 'Esa página no existe en el libro.' }])])
        return
      }
      // La IA lee la pregunta entera y busca la parte del libro que trata ese tema.
      const r = await fetch('/api/preguntar', { method: 'POST', headers: { ...(await authHeaders()), 'content-type': 'application/json' }, body: JSON.stringify({ pregunta: text }) })
      const d = (await r.json().catch(() => ({}))) as { texto?: string; paginas?: number[]; error?: string }
      if (r.ok && d.texto) { setMsgs([...next, { role: 'respuesta', texto: d.texto, paginas: d.paginas ?? [], consulta: text }]); return }
      // Sin IA (cupo agotado o caída): búsqueda por palabras, que siempre funciona.
      const { data, error } = await supabase.rpc('buscar_libro', { q: text, k: 10 })
      if (error) throw new Error('No se pudo buscar en el libro')
      const hallazgos = (data ?? []) as Hallazgo[]
      const aviso: Msg = { role: 'aviso', text: `${d.error ?? 'La IA no ha podido responder.'} Te enseño las páginas donde salen esas palabras.` }
      setMsgs([...next, aviso, hallazgos.length ? { role: 'resultados', hallazgos, consulta: text } : { role: 'aviso', text: 'El libro no menciona esas palabras. Prueba con otras o pide una página concreta.' }])
    } catch (e) {
      toast((e as Error).message)
      setMsgs(next.slice(0, -1)); setDraft(text)
    } finally { setBusy(false) }
  }

  if (total === 0) return <CargarLibro coachId={profile!.id} onDone={(n) => setTotal(n)} />

  return (
    <div className="stack enter" style={{ ['--gap' as string]: '14px', paddingBottom: 80 }}>
      <div className="row between">
        <span className="stack" style={{ ['--gap' as string]: '2px' }}>
          <h1 className="display h1">Experto</h1>
          <span className="small mute">Busca en el Manual Experto en Culturismo Natural{total ? ` · ${total} páginas` : ''}</span>
        </span>
        <span className="row" style={{ ['--gap' as string]: '6px' }}>
          <button className="btn sm ghost" onClick={() => setVerFavs(true)}><Icon name="star" size={16} />Favoritos{favs.length ? ` (${favs.length})` : ''}</button>
          {msgs.length > 0 && <button className="btn sm ghost" onClick={() => setMsgs([])}><Icon name="reset" size={16} />Nueva</button>}
        </span>
      </div>

      {msgs.length === 0 && (
        <div className="card" style={{ maxWidth: 640, textAlign: 'center', padding: '28px 18px' }}>
          <strong style={{ fontSize: 18 }}>¿Qué necesitas?</strong>
        </div>
      )}

      <div className="stack" style={{ ['--gap' as string]: '12px', maxWidth: 760 }}>
        {msgs.map((m, i) => m.role === 'user' ? (
          <div key={i} className="stack" style={{ ['--gap' as string]: '4px', alignItems: 'flex-end' }}>
            <div style={{ background: 'var(--blue)', color: '#fff', padding: '10px 14px', borderRadius: '18px 18px 4px 18px', maxWidth: '85%', whiteSpace: 'pre-wrap' }}>{m.text}</div>
          </div>
        ) : m.role === 'pagina' ? (
          <div key={i} className="card stack" style={{ ['--gap' as string]: '8px' }}>
            <div className="row between"><strong>Página {m.n}</strong><Guardar item={{ tipo: 'pagina', pagina: m.n, consulta: m.titulo }} /></div>
            {m.imagen && <img src={imagenPagina(m.imagen)} alt={`Página ${m.n} del libro`} loading="lazy" style={{ width: '100%', borderRadius: 8, border: '1px solid var(--line-2)', background: '#fff' }} />}
            {m.titulo && <span className="small mute">{m.titulo}</span>}
            <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.55, fontSize: 15 }}>{m.texto || 'Esta página solo tiene imágenes, no hay texto que mostrar.'}</div>
          </div>
        ) : m.role === 'respuesta' ? (
          <div key={i} className="card stack" style={{ ['--gap' as string]: '10px' }}>
            <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6, fontSize: 15 }}><ConPaginas texto={m.texto} onPagina={(n) => { setVerConsulta(m.consulta); setVerPagina(n) }} /></div>
            <div className="row" style={{ justifyContent: 'flex-end' }}><Guardar item={{ tipo: 'respuesta', texto: m.texto, paginas: m.paginas, consulta: m.consulta }} /></div>
            {m.paginas.length > 0 && (
              <div className="stack" style={{ ['--gap' as string]: '6px', borderTop: '1px solid var(--line-2)', paddingTop: 10 }}>
                <span className="tiny mute">Sacado de estas páginas. Ábrelas para comprobarlo en el libro:</span>
                <div className="row" style={{ flexWrap: 'wrap', ['--gap' as string]: '6px' }}>
                  {m.paginas.map((n) => <button key={n} className="btn sm ghost" onClick={() => { setVerConsulta(m.consulta); setVerPagina(n) }}><Icon name="file" size={14} />Ver página {n}</button>)}
                </div>
              </div>
            )}
          </div>
        ) : m.role === 'aviso' ? (
          <div key={i} className="card small mute">{m.text}</div>
        ) : (
          <div key={i} className="stack" style={{ ['--gap' as string]: '8px' }}>
            <span className="tiny mute">{m.hallazgos.length === 1 ? '1 página' : `${m.hallazgos.length} páginas`} del libro, de más a menos relevante · texto literal</span>
            {m.hallazgos.map((h) => {
              const ia = typeof m.ia === 'object' ? m.ia[h.n] : undefined
              const cargando = explicando === `${i}-${h.n}`
              return (
                <div key={h.n} className="card stack" style={{ ['--gap' as string]: '6px' }}>
                  <div className="row between" style={{ ['--gap' as string]: '8px' }}>
                    <span className="row" style={{ ['--gap' as string]: '10px' }}>
                      <strong>Página {h.n}</strong>
                      {m.consulta && !ia && (
                        <button className="btn sm" style={{ height: 30, padding: '0 12px' }} onClick={() => desarrollar(i, h.n)} disabled={explicando != null}>
                          {cargando ? 'Desarrollando…' : 'Desarrollar'}
                        </button>
                      )}
                    </span>
                    <span className="row" style={{ ['--gap' as string]: '4px' }}>
                      <Guardar item={{ tipo: 'pagina', pagina: h.n, consulta: h.titulo }} />
                      <button className="btn sm ghost" style={{ color: 'var(--blue-deep)' }} onClick={() => { setVerConsulta(m.consulta ?? ''); setVerPagina(h.n) }}>Ver página entera</button>
                    </span>
                  </div>
                  {h.titulo && <span className="small mute">{h.titulo}</span>}
                  <span style={{ lineHeight: 1.6, fontSize: 15, whiteSpace: 'pre-wrap' }}><Resaltado texto={h.fragmento} /></span>
                  {ia && (
                    <div className="stack" style={{ ['--gap' as string]: '6px', borderLeft: '3px solid var(--blue)', paddingLeft: 12, marginTop: 4 }}>
                      <span className="tiny mute">Desarrollo de la IA a partir de esta página. Compruébalo en el texto literal.</span>
                      <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.55, fontSize: 15 }}><ConPaginas texto={ia} onPagina={setVerPagina} /></div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        ))}
        {busy && <div className="card small mute">Buscando en el libro… (con la IA tarda unos segundos)</div>}
        <div ref={end} />
      </div>

      {createPortal(<div className="experto-bar">
        <div className="row" style={{ ['--gap' as string]: '8px', maxWidth: 760, width: '100%' }}>
        <label className="visually-hidden" htmlFor="experto-input">Pregunta</label>
        <input id="experto-input" className="input" style={{ borderRadius: 999 }} placeholder="Busca un tema o pide una página…" value={draft} disabled={busy}
          onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void enviar() }} />
        <button className="avatar press" style={{ width: 46, height: 46, background: 'var(--blue)', color: '#fff', flexShrink: 0 }} onClick={() => enviar()} disabled={busy || !draft.trim()} aria-label="Preguntar"><Icon name="send" size={20} /></button>
        </div>
      </div>, document.body)}

      {guardar != null && <GuardarFavorito item={guardar} favs={favs} onClose={() => setGuardar(null)} onSaved={() => { const k = claveFav(guardar); setGuardar(null); void cargarFavs().then(() => { setBrillo(k); setTimeout(() => setBrillo(''), 900) }) }} />}
      {verFavs && <Favoritos favs={favs} onClose={() => setVerFavs(false)} onChange={cargarFavs} onAbrir={(f) => {
        setVerFavs(false)
        if (f.tipo === 'pagina' && f.pagina) { setVerConsulta(''); setVerPagina(f.pagina) }
        else if (f.tipo === 'respuesta') setVerRespuesta(f)
        else void enviar(f.consulta)
      }} />}
      {verRespuesta && (
        <Capa onClose={() => setVerRespuesta(null)} label="Respuesta guardada" ancho={680}>
            <div className="row between"><strong>{verRespuesta.consulta}</strong><button className="btn sm ghost" onClick={() => setVerRespuesta(null)} aria-label="Cerrar"><Icon name="x" size={16} /></button></div>
            <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6, fontSize: 15 }}><ConPaginas texto={verRespuesta.texto} onPagina={(n) => { setVerConsulta(verRespuesta.consulta); setVerPagina(n) }} /></div>
            {verRespuesta.paginas.length > 0 && (
              <div className="row" style={{ flexWrap: 'wrap', ['--gap' as string]: '6px' }}>
                {verRespuesta.paginas.map((n) => <button key={n} className="btn sm ghost" onClick={() => { setVerConsulta(verRespuesta.consulta); setVerPagina(n) }}><Icon name="file" size={14} />Ver página {n}</button>)}
              </div>
            )}
        </Capa>
      )}
      {verPagina != null && <PaginaModal key={verPagina} n={verPagina} consulta={verConsulta} guardar={(titulo) => <Guardar item={{ tipo: 'pagina', pagina: verPagina, consulta: titulo }} />} onClose={() => { setVerPagina(null); setVerConsulta('') }} onGo={setVerPagina} />}
    </div>
  )
}

function carpetasDe(favs: Favorito[]) {
  return [...new Set(favs.map((f) => f.carpeta).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'))
}

/** Guarda una búsqueda en una carpeta (existente o nueva) o sin carpeta. */
function GuardarFavorito({ item, favs, onClose, onSaved }: { item: NuevoFav; favs: Favorito[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const carpetas = carpetasDe(favs)
  const [carpeta, setCarpeta] = useState('')
  const [nueva, setNueva] = useState('')
  const [busy, setBusy] = useState(false)
  const destino = nueva.trim() || carpeta
  const yaEn = favs.filter((f) => esMismo(f, item))
  async function go() {
    setBusy(true)
    if (yaEn.some((f) => f.carpeta === destino)) { setBusy(false); toast('Ya está en esa carpeta'); return }
    const fila: Partial<Favorito> = item.tipo === 'pagina' ? { tipo: 'pagina', pagina: item.pagina, consulta: item.consulta, carpeta: destino }
      : { tipo: 'respuesta', texto: item.texto, paginas: item.paginas, consulta: item.consulta, carpeta: destino }
    const { error } = await supabase.from('libro_favoritos').insert(fila)
    setBusy(false)
    if (error) { toast('No se pudo guardar'); return }
    toast(destino ? `Guardado en ${destino}` : 'Guardado en favoritos')
    onSaved()
  }
  return (
    <Capa onClose={onClose} label="Guardar en favoritos" ancho={520}>
        <div className="row between"><strong>Guardar en favoritos</strong><button className="btn sm ghost" onClick={onClose} aria-label="Cerrar"><Icon name="x" size={16} /></button></div>
        <span className="small" style={{ background: 'var(--blue-soft)', color: 'var(--blue-deep)', padding: '8px 12px', borderRadius: 12 }}>
          {item.tipo === 'pagina' ? <><strong>Página {item.pagina}</strong>{item.consulta ? ` · ${item.consulta}` : ''}</> : <><strong>{item.consulta}</strong><br />{item.texto.slice(0, 140)}{item.texto.length > 140 ? '…' : ''}</>}
        </span>
        {yaEn.length > 0 && <span className="tiny mute">Ya está en: {yaEn.map((f) => f.carpeta || 'Sin carpeta').join(', ')}</span>}
        <span className="small mute">Carpeta</span>
        <div className="row" style={{ flexWrap: 'wrap', ['--gap' as string]: '6px' }}>
          {['', ...carpetas].map((c) => (
            <button key={c || '-'} className={`btn sm ${!nueva.trim() && carpeta === c ? '' : 'ghost'}`} onClick={() => { setCarpeta(c); setNueva('') }}>
              <Icon name="folder" size={14} />{c || 'Sin carpeta'}
            </button>
          ))}
        </div>
        <div className="field"><label htmlFor="fav-nueva">O crea una carpeta nueva</label>
          <input id="fav-nueva" className="input" placeholder="Por ejemplo: Anatomía" value={nueva} onChange={(e) => setNueva(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void go() }} /></div>
        <button className="btn" onClick={go} disabled={busy}>{busy ? 'Guardando…' : destino ? `Guardar en ${destino}` : 'Guardar sin carpeta'}</button>
    </Capa>
  )
}

/** Lista de favoritos por carpetas: tocar una búsqueda la repite; se pueden mover y borrar. */
function Favoritos({ favs, onClose, onChange, onAbrir }: { favs: Favorito[]; onClose: () => void; onChange: () => PromiseLike<void>; onAbrir: (f: Favorito) => void }) {
  const toast = useToast()
  const carpetas = carpetasDe(favs)
  const grupos = [...carpetas, ''].map((c) => ({ c, items: favs.filter((f) => f.carpeta === c) })).filter((g) => g.items.length)
  const [abiertas, setAbiertas] = useState<Set<string>>(() => new Set(grupos.map((g) => g.c)))
  const [mover, setMover] = useState<Favorito | null>(null)
  function toggle(c: string) { setAbiertas((s) => { const n = new Set(s); if (n.has(c)) n.delete(c); else n.add(c); return n }) }
  async function borrar(f: Favorito) {
    const { error } = await supabase.from('libro_favoritos').delete().eq('id', f.id)
    if (error) toast('No se pudo borrar'); else await onChange()
  }
  async function moverA(f: Favorito, carpeta: string) {
    setMover(null)
    if (carpeta === f.carpeta) return
    const { error } = await supabase.from('libro_favoritos').update({ carpeta }).eq('id', f.id)
    if (error) toast(error.code === '23505' ? 'Ya está en esa carpeta' : 'No se pudo mover'); else await onChange()
  }
  async function renombrar(c: string) {
    const nombre = window.prompt('Nuevo nombre de la carpeta', c)?.trim()
    if (!nombre || nombre === c) return
    const { error } = await supabase.from('libro_favoritos').update({ carpeta: nombre }).eq('carpeta', c)
    if (error) toast('No se pudo renombrar'); else await onChange()
  }
  return (
    <Capa onClose={onClose} label="Favoritos" ancho={560}>
        <div className="row between"><strong>Favoritos</strong><button className="btn sm ghost" onClick={onClose} aria-label="Cerrar"><Icon name="x" size={16} /></button></div>
        {!favs.length && <span className="small mute">Aún no tienes nada guardado. Pulsa "Guardar" en una página o en una respuesta.</span>}
        {grupos.map((g) => (
          <div key={g.c || '-'} className="stack" style={{ ['--gap' as string]: '6px' }}>
            <div className="row between">
              <button className="row press" style={{ ['--gap' as string]: '8px', background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit' }} onClick={() => toggle(g.c)}>
                <span style={{ display: 'inline-flex', transform: abiertas.has(g.c) ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}><Icon name="next" size={14} /></span><Icon name="folder" size={16} /><strong>{g.c || 'Sin carpeta'}</strong><span className="tiny mute">{g.items.length}</span>
              </button>
              {g.c && <button className="btn sm ghost" onClick={() => renombrar(g.c)} aria-label={`Renombrar carpeta ${g.c}`}><Icon name="edit" size={14} /></button>}
            </div>
            {abiertas.has(g.c) && g.items.map((f) => (
              <div key={f.id} className="stack" style={{ ['--gap' as string]: '6px', paddingLeft: 24 }}>
                <div className="row" style={{ ['--gap' as string]: '6px' }}>
                  <button className="btn ghost" style={{ flex: 1, justifyContent: 'flex-start', height: 'auto', padding: '8px 12px', textAlign: 'left' }} onClick={() => onAbrir(f)}>
                    <Icon name={f.tipo === 'pagina' ? 'file' : f.tipo === 'respuesta' ? 'chat' : 'reset'} size={14} />{tituloFav(f)}
                  </button>
                  <button className="btn sm ghost" onClick={() => setMover(mover?.id === f.id ? null : f)} aria-label="Mover a otra carpeta"><Icon name="folder" size={14} /></button>
                  <button className="btn sm ghost" onClick={() => borrar(f)} aria-label="Quitar de favoritos"><Icon name="trash" size={14} /></button>
                </div>
                {mover?.id === f.id && (
                  <div className="row" style={{ flexWrap: 'wrap', ['--gap' as string]: '6px' }}>
                    <span className="tiny mute">Mover a:</span>
                    {['', ...carpetas].filter((c) => c !== f.carpeta).map((c) => <button key={c || '-'} className="btn sm ghost" onClick={() => moverA(f, c)}>{c || 'Sin carpeta'}</button>)}
                    <button className="btn sm ghost" onClick={() => { const n = window.prompt('Nombre de la carpeta nueva')?.trim(); if (n) void moverA(f, n) }}><Icon name="plus" size={14} />Nueva</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        ))}
    </Capa>
  )
}

/** Convierte "(pág. 52)" de la respuesta de la IA en botones que abren la página. */
function ConPaginas({ texto, onPagina }: { texto: string; onPagina: (n: number) => void }) {
  return <>{texto.split(/(p[áa]g(?:ina)?s?\.?\s*\d{1,3})/i).map((t, i) => {
    const n = /\d{1,3}/.exec(t)?.[0]
    return i % 2 && n ? <button key={i} className="pill press" style={{ background: 'var(--blue-soft)', color: 'var(--blue-deep)', margin: '0 2px' }} onClick={() => onPagina(+n)}>pág. {n}</button> : t
  })}</>
}

const MARCA = { background: '#FFE14D', color: '#1a1a1a', borderRadius: 3, padding: '0 2px', fontWeight: 600 } as const

/** Ventana centrada encima de todo, con el fondo difuminado. Se pinta en el body para que nada la descoloque. */
function Capa({ onClose, label, ancho, children }: { onClose: () => void; label: string; ancho: number; children: ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  return createPortal(
    <div className="ex-back" onClick={onClose}>
      <div className="ex-modal stack" role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()} style={{ maxWidth: ancho }}>{children}</div>
    </div>, document.body)
}

/** Resalta en amarillo las palabras que Postgres marca entre [[ ]]. El texto no cambia. */
function Resaltado({ texto }: { texto: string }) {
  return <>{texto.split(/(\[\[.*?\]\])/).map((t, i) => t.startsWith('[[') ? <mark key={i} style={MARCA}>{t.slice(2, -2)}</mark> : t)}</>
}

const sinTildes = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const VACIAS = new Set(['para', 'como', 'cual', 'cuál', 'cuales', 'cuantas', 'cuantos', 'donde', 'sobre', 'entre', 'desde', 'hasta', 'pone', 'dice', 'libro', 'pagina', 'paginas', 'que', 'los', 'las', 'del', 'una', 'uno', 'con', 'por', 'sus', 'más', 'mas'])

/** Resalta en amarillo, dentro de una página entera, las palabras buscadas (sin tener en cuenta tildes ni terminaciones). */
function ResaltarConsulta({ texto, consulta }: { texto: string; consulta: string }) {
  const raices = sinTildes(consulta).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !VACIAS.has(w))
    .map((w) => w.length > 5 ? w.slice(0, w.length - 2) : w)
  if (!raices.length) return <>{texto}</>
  return <>{texto.split(/([\p{L}\p{N}]+)/u).map((t, i) => {
    const w = sinTildes(t)
    return i % 2 && raices.some((r) => w.startsWith(r)) ? <mark key={i} style={MARCA}>{t}</mark> : t
  })}</>
}

function PaginaModal({ n, consulta, guardar, onClose, onGo }: { n: number; consulta: string; guardar: (titulo: string) => ReactNode; onClose: () => void; onGo: (n: number) => void }) {
  const [p, setP] = useState<{ n: number; titulo: string; texto: string; imagen?: string } | null | undefined>(undefined)
  useEffect(() => { void leerPagina(n).then(setP) }, [n])
  return (
    <Capa onClose={onClose} label={`Página ${n}`} ancho={680}>
        <div className="row between">
          <strong>Página {n}</strong>
          <span className="row" style={{ ['--gap' as string]: '6px' }}>
            {p && guardar(p.titulo)}
            <button className="btn sm ghost" onClick={() => onGo(n - 1)} disabled={n <= 1} aria-label="Página anterior"><Icon name="back" size={16} /></button>
            <button className="btn sm ghost" onClick={() => onGo(n + 1)} aria-label="Página siguiente"><Icon name="next" size={16} /></button>
            <button className="btn sm ghost" onClick={onClose} aria-label="Cerrar"><Icon name="x" size={16} /></button>
          </span>
        </div>
        {p === undefined ? <span className="small mute">Cargando…</span> : !p ? <span className="small mute">Esa página no existe.</span> : (
          <>
            {p.imagen && <img src={imagenPagina(p.imagen)} alt={`Página ${n} del libro`} loading="lazy" style={{ width: '100%', borderRadius: 8, border: '1px solid var(--line-2)', background: '#fff' }} />}
            {p.titulo && <span className="small mute">{p.titulo}</span>}
            {p.imagen && p.texto && <span className="tiny mute">Texto de la página, con lo que buscaste en amarillo:</span>}
            <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.55, fontSize: 15 }}>{p.texto ? <ResaltarConsulta texto={p.texto} consulta={consulta} /> : 'Esta página solo tiene imágenes, no hay texto que mostrar.'}</div>
          </>
        )}
    </Capa>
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
