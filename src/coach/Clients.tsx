import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useClients, STATUS_STYLE } from './data'
import { must, supabase } from '../lib/supabase'
import { useSession } from '../lib/session'
import { Avatar, Loading, adherenceColor } from '../ui/bits'
import { useToast } from '../ui/Toast'

export default function Clients() {
  const { profile } = useSession()
  const { clients } = useClients()
  const toast = useToast()
  const [link, setLink] = useState('')
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<'todos' | 'activo' | 'pausado' | 'baja'>('activo')

  async function invite() {
    const inv = await must(supabase.from('invitations').insert({ coach_id: profile!.id }).select('token').single())
    const url = `${location.origin}/invitacion/${encodeURIComponent(inv.token)}`
    setLink(url)
    if (navigator.share) navigator.share({ title: 'Invitación', text: 'Únete a mi app de entrenamiento', url }).catch(() => {})
    else { await navigator.clipboard.writeText(url); toast('Enlace copiado') }
  }

  if (!clients) return <Loading />
  const list = clients.filter((c) => (filter === 'todos' || c.status === filter) && c.full_name.toLowerCase().includes(q.toLowerCase()))

  return (
    <div className="stack enter" style={{ ['--gap' as string]: '18px' }}>
      <h1 className="display h1">Clientes</h1>
      <section className="card dark row wrap" style={{ ['--gap' as string]: '14px' }}>
        <div className="stack grow" style={{ ['--gap' as string]: '4px', minWidth: 220 }}>
          <strong>Invitar a un cliente</strong>
          <span className="small" style={{ color: '#A9AFBF' }}>Cada enlace sirve para una persona. Al abrirlo crea su cuenta y rellena el formulario inicial.</span>
        </div>
        <button className="btn" onClick={invite}>Crear enlace</button>
        {link && (
          <div className="row pop" style={{ width: '100%' }}>
            <span className="grow small" style={{ background: 'var(--ink-2)', padding: '12px 14px', borderRadius: 12, fontFamily: 'ui-monospace, monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{link}</span>
            <button className="btn sm white" onClick={async () => { await navigator.clipboard.writeText(link); toast('Enlace copiado') }}>Copiar</button>
          </div>
        )}
      </section>
      <div className="row wrap">
        <input className="input" style={{ maxWidth: 280 }} placeholder="Buscar cliente" aria-label="Buscar cliente" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="seg">
          {(['activo', 'pausado', 'baja', 'todos'] as const).map((f) => <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>{f[0]!.toUpperCase() + f.slice(1)}</button>)}
        </div>
      </div>
      <section className="card" style={{ padding: '4px 16px' }}>
        {list.length === 0 && <div className="empty">No hay clientes en esta vista.</div>}
        {list.map((c) => (
          <Link key={c.id} to={`/entrenador/clientes/${c.id}`} className="list-row press" style={{ textDecoration: 'none', color: 'inherit' }}>
            <Avatar name={c.full_name} path={c.avatar_path} size={40} />
            <span className="stack grow" style={{ ['--gap' as string]: '6px' }}>
              <span className="row between"><strong style={{ fontSize: 14 }}>{c.full_name}{c.isMe && ' (yo)'}</strong>
                <span className="pill" style={{ background: STATUS_STYLE[c.status]![0], color: STATUS_STYLE[c.status]![1] }}>{c.status}</span></span>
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
