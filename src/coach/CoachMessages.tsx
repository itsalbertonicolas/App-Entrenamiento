import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useSession } from '../lib/session'
import { time, shortDate } from '../lib/format'
import { useClients } from './data'
import { Avatar, Loading } from '../ui/bits'

export default function CoachMessages() {
  const { profile } = useSession()
  const { clients } = useClients()
  const [last, setLast] = useState<Record<string, { body: string | null; kind: string; created_at: string; unread: number }>>({})
  useEffect(() => {
    supabase.from('messages').select('athlete_id, body, kind, created_at, read_at, sender_id').order('created_at', { ascending: false }).limit(500).then(({ data }) => {
      const m: typeof last = {}
      for (const x of data ?? []) {
        m[x.athlete_id] ??= { body: x.body, kind: x.kind, created_at: x.created_at, unread: 0 }
        if (!x.read_at && x.sender_id !== profile?.id) m[x.athlete_id]!.unread++
      }
      setLast(m)
    })
  }, [profile])
  if (!clients) return <Loading />
  const list = clients.filter((c) => !c.isMe).sort((a, b) => (last[b.id]?.created_at ?? '').localeCompare(last[a.id]?.created_at ?? ''))
  const today = new Date().toDateString()
  return (
    <div className="stack enter" style={{ ['--gap' as string]: '18px' }}>
      <h1 className="display h1">Mensajes</h1>
      <section className="card" style={{ padding: '4px 16px' }}>
        {list.length === 0 && <div className="empty">Sin clientes todavía.</div>}
        {list.map((c) => {
          const l = last[c.id]
          return (
            <Link key={c.id} to={`/entrenador/clientes/${c.id}?tab=mensajes`} className="list-row press" style={{ textDecoration: 'none', color: 'inherit' }}>
              <Avatar name={c.full_name} path={c.avatar_path} size={44} />
              <span className="stack grow" style={{ ['--gap' as string]: '2px' }}>
                <span className="row between"><strong style={{ fontSize: 14 }}>{c.full_name}</strong>{l && <span className="tiny mute">{new Date(l.created_at).toDateString() === today ? time(l.created_at) : shortDate(l.created_at)}</span>}</span>
                <span className="small mute" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l ? (l.kind === 'text' ? l.body : l.kind === 'audio' ? 'Audio' : l.kind === 'video' ? 'Vídeo' : 'Foto') : 'Sin mensajes'}</span>
              </span>
              {l?.unread ? <span className="pill" style={{ background: 'var(--blue)', color: '#fff' }}>{l.unread}</span> : null}
            </Link>
          )
        })}
      </section>
    </div>
  )
}
