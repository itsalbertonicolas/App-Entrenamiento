import { useEffect, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import type { InboxCtx } from './Inbox'
import { Icon } from '../ui/Icon'
import { useClients, type ClientRow } from './data'
import { supabase } from '../lib/supabase'
import { useSession } from '../lib/session'
import { euros, longDate } from '../lib/format'
import { Loading } from '../ui/bits'

export function useBusinessKpis() {
  const { profile } = useSession()
  const [pay, setPay] = useState<{ amount: number; paid_on: string }[]>([])
  useEffect(() => {
    if (profile) supabase.from('payments').select('amount, paid_on').eq('coach_id', profile.id).then(({ data }) => setPay(data ?? []))
  }, [profile])
  return pay
}

export function kpisFor(clients: ClientRow[], pay: { amount: number; paid_on: string }[], monthOffset = 0) {
  const now = new Date()
  const m0 = new Date(now.getFullYear(), now.getMonth() - monthOffset, 1), m1 = new Date(now.getFullYear(), now.getMonth() - monthOffset + 1, 1)
  const inM = (s: string | null) => !!s && new Date(s) >= m0 && new Date(s) < m1
  const real = clients.filter((c) => !c.isMe)
  return {
    activos: real.filter((c) => c.status === 'activo').length,
    altas: real.filter((c) => inM(c.created_at)).length,
    bajas: real.filter((c) => inM(c.ended_at)).length,
    ingresos: pay.filter((p) => inM(p.paid_on)).reduce((s, p) => s + Number(p.amount), 0),
  }
}

const BUCKETS = [
  { title: 'Necesitan atención', test: (v: number) => v < 60, bg: 'var(--warn-soft)', fg: 'var(--warn-deep)', card: '#fff', chip: '#FED7AA', track: '#FDE3CF', bar: 'var(--warn)', note: 'Escríbele o revisa su plan' },
  { title: 'Estables', test: (v: number) => v >= 60 && v < 85, bg: '#fff', fg: 'var(--ink)', card: 'var(--bg)', chip: 'var(--line-2)', track: '#E1E5EE', bar: 'var(--mute)', note: 'Algún día sin hacer' },
  { title: 'Cumpliendo', test: (v: number) => v >= 85, bg: 'var(--ink)', fg: '#fff', card: 'var(--ink-2)', chip: 'var(--blue)', track: '#2A2D38', bar: 'var(--blue-2)', note: 'Todo al día' },
]

export default function Dashboard() {
  const { profile } = useSession()
  const { clients } = useClients()
  const pay = useBusinessKpis()
  const [range, setRange] = useState<'week' | 'month'>('month')
  const { inbox } = useOutletContext<InboxCtx>()
  if (!clients) return <Loading />
  const k = kpisFor(clients, pay), prev = kpisFor(clients, pay, 1)
  const rated = clients.filter((c) => !c.isMe && c.status === 'activo' && c[range] != null).sort((a, b) => a[range]! - b[range]!)
  const noPlan = clients.filter((c) => !c.isMe && c.status === 'activo' && c[range] == null)
  const hour = new Date().getHours()

  return (
    <div className="stack enter" style={{ ['--gap' as string]: '24px' }}>
      <div className="row between wrap">
        <div className="stack" style={{ ['--gap' as string]: '4px' }}>
          <span className="small mute" style={{ textTransform: 'capitalize' }}>{longDate(new Date())}</span>
          <h1 className="display" style={{ fontSize: 30 }}>{hour < 13 ? 'Buenos días' : hour < 21 ? 'Buenas tardes' : 'Buenas noches'}, {profile?.full_name.split(' ')[0]}</h1>
        </div>
        <div className="seg">
          <button aria-pressed={range === 'week'} onClick={() => setRange('week')}>Semana</button>
          <button aria-pressed={range === 'month'} onClick={() => setRange('month')}>Mes</button>
        </div>
      </div>
      {inbox && inbox.total > 0 && (
        <Link to="/entrenador/bandeja" className="card row press" style={{ textDecoration: 'none', color: 'inherit', borderRadius: 20, ['--gap' as string]: '12px' }}>
          <span className="avatar" style={{ width: 44, height: 44, borderRadius: 14, background: 'var(--blue-soft)', color: 'var(--blue)', flexShrink: 0 }}><Icon name="bell" size={22} /></span>
          <span className="stack grow" style={{ ['--gap' as string]: '2px' }}>
            <strong>Te esperan {inbox.total} {inbox.total === 1 ? 'cosa' : 'cosas'}</strong>
            <span className="small mute">{[
              inbox.msgs.length && `${inbox.msgs.length} ${inbox.msgs.length === 1 ? 'mensaje' : 'mensajes'}`,
              inbox.videos.length && `${inbox.videos.length} ${inbox.videos.length === 1 ? 'vídeo' : 'vídeos'} sin corregir`,
              inbox.forms.length && `${inbox.forms.length} ${inbox.forms.length === 1 ? 'formulario' : 'formularios'}`,
              inbox.drops.length && `${inbox.drops.length} ${inbox.drops.length === 1 ? 'cliente ha bajado' : 'clientes han bajado'} mucho`,
              inbox.fees.length && `${inbox.fees.length} ${inbox.fees.length === 1 ? 'cuota vencida' : 'cuotas vencidas'}`,
            ].filter(Boolean).join(' · ')}</span>
          </span>
          <Icon name="next" size={18} />
        </Link>
      )}
      <div className="auto-grid" style={{ ['--min' as string]: '160px' }}>
        <Kpi label="Clientes activos" value={String(k.activos)} />
        <Kpi label="Altas este mes" value={String(k.altas)} note={`${prev.altas} el mes pasado`} />
        <Kpi label="Bajas este mes" value={String(k.bajas)} note={`${prev.bajas} el mes pasado`} />
        <Kpi label="Ingresos este mes" value={euros(k.ingresos)} note={prev.ingresos ? `${k.ingresos >= prev.ingresos ? '+' : ''}${Math.round(((k.ingresos - prev.ingresos) / prev.ingresos) * 100)}% vs mes pasado` : undefined} />
      </div>
      <section className="stack">
        <div className="row between wrap"><h2 className="h2">Cumplimiento · {range === 'week' ? 'esta semana' : 'este mes'}</h2><span className="small mute">De menos a más cumplimiento</span></div>
        {clients.filter((c) => !c.isMe).length === 0 && <div className="card empty">Aún no tienes clientes. <Link to="/entrenador/clientes">Invita al primero</Link>.</div>}
        <div className="auto-grid" style={{ ['--min' as string]: '240px' }}>
          {BUCKETS.map((b) => {
            const list = rated.filter((c) => b.test(c[range]!))
            return (
              <div key={b.title} className="stack" style={{ borderRadius: 22, padding: 16, background: b.bg, color: b.fg, ['--gap' as string]: '10px' }}>
                <div className="row between"><strong style={{ fontSize: 14 }}>{b.title}</strong><span className="pill" style={{ background: b.chip, fontSize: 12 }}>{list.length}</span></div>
                {list.map((c) => (
                  <Link key={c.id} to={`/entrenador/clientes/${c.id}`} className="stack press" style={{ background: b.card, color: b.fg, borderRadius: 14, padding: '10px 12px', textDecoration: 'none', ['--gap' as string]: '8px' }}>
                    <span className="row between" style={{ fontSize: 13 }}><strong>{c.full_name}</strong><strong>{c[range]}%</strong></span>
                    <span className="bar-track" style={{ background: b.track, flex: 'none' }}><span className="bar-fill" style={{ display: 'block', width: `${c[range]}%`, background: b.bar }} /></span>
                    <span className="tiny" style={{ opacity: .8 }}>{b.note}</span>
                  </Link>
                ))}
              </div>
            )
          })}
        </div>
        {noPlan.length > 0 && <span className="small mute">Sin tareas en este periodo: {noPlan.map((c) => c.full_name).join(', ')}</span>}
      </section>
    </div>
  )
}

export function Kpi({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="card stack" style={{ ['--gap' as string]: '6px', borderRadius: 20 }}>
      <span className="small mute">{label}</span>
      <span className="display" style={{ fontSize: 28 }}>{value}</span>
      {note && <span className="small" style={{ color: 'var(--blue)', fontWeight: 600 }}>{note}</span>}
    </div>
  )
}
