import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useClients } from './data'
import { supabase } from '../lib/supabase'
import { useSession } from '../lib/session'
import { shortDate } from '../lib/format'
import { feeStatus, type Fee } from './fees'
import { kpisFor, useBusinessKpis, Kpi } from './Dashboard'
import { euros } from '../lib/format'
import { Loading } from '../ui/bits'

export default function Business() {
  const { clients } = useClients()
  const pay = useBusinessKpis()
  const { profile } = useSession()
  const [fees, setFees] = useState<Fee[]>([])
  const [pays, setPays] = useState<{ athlete_id: string; paid_on: string }[]>([])
  useEffect(() => {
    if (!profile) return
    supabase.from('client_fees').select('athlete_id, amount, due_day, active').eq('coach_id', profile.id).eq('active', true).then(({ data }) => setFees((data ?? []) as Fee[]))
    supabase.from('payments').select('athlete_id, paid_on').eq('coach_id', profile.id).order('paid_on', { ascending: false }).limit(500).then(({ data }) => setPays(data ?? []))
  }, [profile])
  if (!clients) return <Loading />
  const months = Array.from({ length: 6 }, (_, i) => 5 - i).map((off) => {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - off)
    return { label: d.toLocaleDateString('es-ES', { month: 'short' }), ...kpisFor(clients, pay, off) }
  })
  const k = months.at(-1)!
  const maxI = Math.max(1, ...months.map((m) => m.ingresos)), maxF = Math.max(1, ...months.map((m) => Math.max(m.altas, m.bajas)))
  const real = clients.filter((c) => !c.isMe)
  return (
    <div className="stack enter" style={{ ['--gap' as string]: '20px' }}>
      <h1 className="display h1">Negocio</h1>
      <div className="auto-grid" style={{ ['--min' as string]: '160px' }}>
        <Kpi label="Clientes activos" value={String(k.activos)} />
        <Kpi label="Pausados" value={String(real.filter((c) => c.status === 'pausado').length)} />
        <Kpi label="Altas / bajas (mes)" value={`${k.altas} / ${k.bajas}`} />
        <Kpi label="Ingresos (mes)" value={euros(k.ingresos)} />
      </div>
      <div className="auto-grid" style={{ ['--min' as string]: '300px' }}>
        <section className="card stack">
          <strong>Ingresos mensuales</strong>
          <div className="row" style={{ height: 200, alignItems: 'flex-end', ['--gap' as string]: '12px' }} role="img" aria-label={months.map((m) => `${m.label}: ${euros(m.ingresos)}`).join(', ')}>
            {months.map((m, i) => (
              <div key={i} className="stack grow" style={{ alignItems: 'center', justifyContent: 'flex-end', height: '100%', ['--gap' as string]: '6px' }}>
                <span className="tiny mute" style={{ fontWeight: 600 }}>{m.ingresos ? euros(m.ingresos) : ''}</span>
                <div style={{ width: '100%', maxWidth: 46, height: `${(m.ingresos / maxI) * 140}px`, minHeight: 2, borderRadius: '10px 10px 4px 4px', background: i === 5 ? 'var(--blue)' : '#C9D6F5', transition: 'height .8s var(--ease)' }} />
                <span className="small mute">{m.label}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="card stack">
          <strong>Altas y bajas</strong>
          {months.map((m, i) => (
            <div key={i} className="grid" style={{ gridTemplateColumns: '40px 1fr', alignItems: 'center' }}>
              <span className="small mute">{m.label}</span>
              <span className="row" style={{ ['--gap' as string]: '4px' }}>
                <span style={{ height: 12, borderRadius: 4, background: 'var(--blue)', width: `${(m.altas / maxF) * 60}%` }} />
                <span style={{ height: 12, borderRadius: 4, background: 'var(--warn)', width: `${(m.bajas / maxF) * 30}%` }} />
                <span className="tiny mute">+{m.altas} / −{m.bajas}</span>
              </span>
            </div>
          ))}
          <span className="tiny mute">Azul: altas · Naranja: bajas</span>
        </section>
      </div>
      <section className="card stack">
        <div className="row between"><strong>Cuotas</strong>{fees.length > 0 && <span className="small mute">{euros(fees.reduce((s, f) => s + Number(f.amount), 0))} al mes</span>}</div>
        {fees.length === 0 && <span className="small mute">Configura la cuota mensual de cada cliente en su ficha (pestaña Pagos) y aquí verás quién está al día y quién no.</span>}
        {fees.map((f) => ({ f, c: real.find((x) => x.id === f.athlete_id), st: feeStatus(f, pays) })).filter((x) => x.c && x.c.status === 'activo').sort((a, b) => Number(b.st.overdue) - Number(a.st.overdue) || b.st.days - a.st.days).map(({ f, c, st }) => (
          <Link key={f.athlete_id} to={`/entrenador/clientes/${f.athlete_id}?tab=pagos`} className="list-row press" style={{ textDecoration: 'none', color: 'inherit' }}>
            <span className="grow"><strong style={{ fontSize: 14 }}>{c!.full_name}</strong><br /><span className="small mute">{euros(Number(f.amount))} · vence el día {f.due_day}</span></span>
            <span className="pill" style={{ background: st.overdue ? 'var(--warn-soft)' : 'var(--blue-soft)', color: st.overdue ? 'var(--warn-deep)' : 'var(--blue-deep)' }}>{st.overdue ? `Vencida ${st.days} d` : st.paid ? `Al día · ${shortDate(st.next)}` : 'Vence hoy'}</span>
          </Link>
        ))}
      </section>
      <div className="card small mute" style={{ lineHeight: 1.5 }}><strong style={{ color: 'var(--ink)' }}>Cobros:</strong> los pagos se registran a mano en la ficha de cada cliente (pestaña Pagos). El cobro automático con suscripción se podrá activar más adelante.</div>
    </div>
  )
}
