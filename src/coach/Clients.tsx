import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useClients, STATUS_STYLE } from './data'
import { must, supabase } from '../lib/supabase'
import { useSession } from '../lib/session'
import { Avatar, Loading, adherenceColor } from '../ui/bits'
import { useToast } from '../ui/Toast'
import { useClientNotes } from './notes'

export default function Clients() {
  const { profile } = useSession()
  const { clients } = useClients()
  const toast = useToast()
  const [link, setLink] = useState('')
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<'todos' | 'activo' | 'pausado' | 'baja'>('activo')
  const [tag, setTag] = useState<string | null>(null)
  const { notes, allTags } = useClientNotes()

  async function invite() {
    const inv = await must(supabase.from('invitations').insert({ coach_id: profile!.id }).select('token').single())
    const url = `${location.origin}/invitacion/${encodeURIComponent(inv.token)}`
    setLink(url)
    if (navigator.share) navigator.share({ title: 'Invitación', text: 'Únete a mi app de entrenamiento', url }).catch(() => {})
    else { await navigator.clipboard.writeText(url); toast('Enlace copiado') }
  }

  if (!clients) return <Loading />
  const list = clients.filter((c) => (filter === 'todos' || c.status === filter) && c.full_name.toLowerCase().includes(q.toLowerCase()) && (!tag || notes[c.id]?.tags.includes(tag)))

  return (
    <div className="stack enter" style={{ ['--gap' as string]: '18px' }}>
      <h1 className="display h1">Clientes</h1>
      <section className="card row wrap" style={{ ['--gap' as string]: '14px' }}>
        <div className="stack grow" style={{ ['--gap' as string]: '4px', minWidth: 0, flexBasis: 200 }}>
          <strong>Invitar a un cliente</strong>
          <span className="small mute">Cada enlace sirve para una persona. Al abrirlo crea su cuenta y rellena el formulario inicial.</span>
        </div>
        <button className="btn" onClick={invite}>Crear enlace</button>
        {link && (
          <div className="row pop" style={{ width: '100%' }}>
            <span className="grow small" style={{ background: 'var(--bg)', padding: '12px 14px', borderRadius: 12, fontFamily: 'ui-monospace, monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{link}</span>
            <button className="btn sm" onClick={async () => { await navigator.clipboard.writeText(link); toast('Enlace copiado') }}>Copiar</button>
          </div>
        )}
      </section>
      <div className="row wrap">
        <input className="input" type="search" style={{ flex: '1 1 220px', maxWidth: 420 }} placeholder="Buscar cliente" aria-label="Buscar cliente" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="seg">
          {(['activo', 'pausado', 'baja', 'todos'] as const).map((f) => <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>{f[0]!.toUpperCase() + f.slice(1)}</button>)}
        </div>
      </div>
      {allTags.length > 0 && (
        <div className="row wrap" style={{ ['--gap' as string]: '6px' }} aria-label="Filtrar por etiqueta">
          <span className="small mute">Etiquetas:</span>
          {allTags.map((t) => <button key={t} className="chip" style={{ height: 32, fontSize: 13 }} aria-pressed={tag === t} onClick={() => setTag(tag === t ? null : t)}>{t}</button>)}
        </div>
      )}
      <section className="card" style={{ padding: '4px 16px' }}>
        {list.length === 0 && <div className="empty">No hay clientes en esta vista.</div>}
        {list.map((c) => (
          <Link key={c.id} to={`/entrenador/clientes/${c.id}`} className="list-row press" style={{ textDecoration: 'none', color: 'inherit' }}>
            <Avatar name={c.full_name} path={c.avatar_path} size={40} />
            <span className="stack grow" style={{ ['--gap' as string]: '6px' }}>
              <span className="row between"><strong style={{ fontSize: 14 }}>{c.full_name}{c.isMe && ' (yo)'}</strong>
                <span className="row" style={{ ['--gap' as string]: '4px' }}>
                  {(notes[c.id]?.tags ?? []).slice(0, 2).map((t) => <span key={t} className="pill hide-mobile" style={{ background: 'var(--blue-soft)', color: 'var(--blue-deep)' }}>{t}</span>)}
                  <span className="pill" style={{ background: STATUS_STYLE[c.status]![0], color: STATUS_STYLE[c.status]![1] }}>{c.status}</span>
                </span></span>
              <span className="row" style={{ ['--gap' as string]: '8px' }}>
                <span className="bar-track"><span className="bar-fill" style={{ display: 'block', width: `${c.month ?? 0}%`, background: adherenceColor(c.month ?? 0) }} /></span>
                <span className="small" style={{ fontWeight: 600, width: 40, textAlign: 'right' }}>{c.month == null ? '—' : `${c.month}%`}</span>
              </span>
            </span>
          </Link>
        ))}
      </section>
    </div>
  )
}
