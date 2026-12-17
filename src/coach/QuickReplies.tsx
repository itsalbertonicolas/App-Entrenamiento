import { useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useSession } from '../lib/session'
import { Loading, Switch } from '../ui/bits'
import { Icon } from '../ui/Icon'
import { useToast } from '../ui/Toast'
import { useList } from './data'

export type QuickReply = { id: string; title: string; body: string; keywords: string[]; auto: boolean }

const EMPTY = { id: '', title: '', body: '', keywords: '', auto: false }

/** Respuestas rápidas (se eligen en el chat) y automáticas (se envían solas si el mensaje del cliente contiene una palabra clave). */
export default function QuickReplies() {
  const { profile } = useSession()
  const toast = useToast()
  const { rows, reload } = useList<QuickReply>('quick_replies', 'id,title,body,keywords,auto', 'title')
  const [f, setF] = useState<typeof EMPTY | null>(null)
  const [busy, setBusy] = useState(false)
  if (!rows) return <Loading />

  async function save() {
    if (!f) return
    if (!f.title.trim() || !f.body.trim()) return toast('Pon un nombre y el texto de la respuesta')
    const keywords = f.keywords.split(',').map((k) => k.trim()).filter(Boolean)
    if (f.auto && !keywords.length) return toast('Para que sea automática, añade al menos una palabra clave')
    setBusy(true)
    const row = { coach_id: profile!.id, title: f.title.trim(), body: f.body.trim(), keywords, auto: f.auto }
    const { error } = f.id ? await supabase.from('quick_replies').update(row).eq('id', f.id) : await supabase.from('quick_replies').insert(row)
    setBusy(false)
    if (error) return toast(error.message.includes('quick_replies') ? 'Falta actualizar la base de datos en Supabase (SQL nuevo).' : error.message)
    toast('Respuesta guardada'); setF(null); reload()
  }
  async function remove(id: string) {
    await supabase.from('quick_replies').delete().eq('id', id); setF(null); reload()
  }

  return (
    <div className="stack enter" style={{ ['--gap' as string]: '18px' }}>
      <Link to="/entrenador/mensajes" className="small mute" style={{ textDecoration: 'none' }}>‹ Mensajes</Link>
      <div className="stack" style={{ ['--gap' as string]: '4px' }}>
        <h1 className="display h1">Respuestas rápidas</h1>
        <span className="small mute">Guárdalas una vez y envíalas desde el chat con un toque. Si activas «Automática», la app contesta sola cuando el mensaje del cliente contiene una de sus palabras clave. Si ninguna encaja, el mensaje te llega a ti como siempre.</span>
      </div>
      {!f && <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => setF(EMPTY)}><Icon name="plus" size={18} /> Nueva respuesta</button>}
      {f && (
        <section className="card stack pop">
          <div className="field"><label>Nombre</label><input className="input" placeholder="Ej.: Horario de respuesta" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
          <div className="field"><label>Texto</label><textarea className="input" rows={4} placeholder="Ej.: ¡Hola! Respondo los mensajes de lunes a viernes de 9 a 20 h. En cuanto pueda te contesto." value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></div>
          <div className="row between"><span className="stack" style={{ ['--gap' as string]: '2px' }}><strong style={{ fontSize: 14 }}>Automática</strong><span className="small mute">Se envía sola (como mucho una vez cada 12 h por cliente)</span></span>
            <Switch on={f.auto} onChange={(v) => setF({ ...f, auto: v })} label="Respuesta automática" /></div>
          {f.auto && <div className="field"><label>Palabras clave, separadas por comas</label><input className="input" placeholder="horario, a qué hora, cuándo contestas" value={f.keywords} onChange={(e) => setF({ ...f, keywords: e.target.value })} /></div>}
          <div className="row" style={{ ['--gap' as string]: '8px' }}>
            {f.id && <button className="btn ghost" onClick={() => remove(f.id)}><Icon name="trash" size={16} /></button>}
            <button className="btn ghost grow" onClick={() => setF(null)}>Cancelar</button>
            <button className="btn grow" onClick={save} disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
          </div>
        </section>
      )}
      <section className="card" style={{ padding: '4px 16px' }}>
        {rows.length === 0 && <div className="empty small">Aún no tienes respuestas guardadas.</div>}
        {rows.map((r) => (
          <button key={r.id} className="list-row press" style={{ width: '100%', textAlign: 'left' }} onClick={() => setF({ ...r, keywords: r.keywords.join(', ') })}>
            <span className="stack grow" style={{ ['--gap' as string]: '2px', minWidth: 0 }}>
              <span className="row" style={{ ['--gap' as string]: '6px' }}><strong style={{ fontSize: 14 }}>{r.title}</strong>{r.auto && <span className="pill" style={{ background: 'var(--blue-soft)', color: 'var(--blue-deep)' }}>Automática</span>}</span>
              <span className="small mute" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.body}</span>
            </span>
            <Icon name="next" size={16} />
          </button>
        ))}
      </section>
    </div>
  )
}
