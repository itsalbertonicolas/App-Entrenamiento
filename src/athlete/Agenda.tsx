import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useSession } from '../lib/session'
import { must, supabase } from '../lib/supabase'
import { DAYS, addDays, iso, longDate, startOfWeek } from '../lib/format'
import { KIND_LABEL, useWeek } from './data'
import { Icon } from '../ui/Icon'
import { useToast } from '../ui/Toast'

export default function Agenda() {
  const { profile } = useSession()
  const [params, setParams] = useSearchParams()
  const sel = params.get('d') ?? iso(new Date())
  const ws = useMemo(() => startOfWeek(new Date(sel + 'T12:00')), [sel])
  const { items, reload } = useWeek(profile?.id, ws)
  const toast = useToast()
  const day = (items ?? []).filter((i) => i.date === sel)

  async function toggle(id: string, done: boolean) {
    await must(supabase.from('calendar_items').update({ done_at: done ? null : new Date().toISOString() }).eq('id', id))
    if (!done) toast('¡Hecho!')
    reload()
  }

  const go = (d: Date) => setParams({ d: iso(d) }, { replace: true })

  return (
    <main className="page stack" style={{ ['--gap' as string]: '18px' }}>
      <div className="row between">
        <h1 className="display h1">Agenda</h1>
        <div className="row" style={{ ['--gap' as string]: '4px' }}>
          <button className="btn sm ghost" aria-label="Semana anterior" onClick={() => go(addDays(ws, -7))}><Icon name="back" size={18} /></button>
          <button className="btn sm ghost" onClick={() => go(new Date())}>Hoy</button>
          <button className="btn sm ghost" aria-label="Semana siguiente" onClick={() => go(addDays(ws, 7))}><Icon name="next" size={18} /></button>
        </div>
      </div>
      <div className="grid" style={{ ['--cols' as string]: 7, gap: 6 }}>
        {DAYS.map((l, i) => {
          const d = addDays(ws, i), k = iso(d), on = k === sel
          const has = (items ?? []).some((x) => x.date === k && x.kind !== 'rest')
          return (
            <button key={k} className="press stack" aria-pressed={on} onClick={() => go(d)}
              style={{ ['--gap' as string]: '4px', alignItems: 'center', padding: '10px 0', borderRadius: 16, background: on ? 'var(--blue)' : '#fff', color: on ? '#fff' : 'var(--ink)' }}>
              <span className="tiny" style={{ opacity: .7 }}>{l}</span>
              <span style={{ fontSize: 16, fontWeight: 600 }}>{d.getDate()}</span>
              <span style={{ width: 5, height: 5, borderRadius: '50%', background: has ? 'var(--blue-2)' : 'transparent' }} />
            </button>
          )
        })}
      </div>
      <span className="small mute" style={{ fontWeight: 500, textTransform: 'capitalize' }}>{longDate(sel + 'T12:00')}</span>
      {items && day.length === 0 && <div className="card empty">Nada programado. Día de descanso.</div>}
      {day.map((t, idx) => {
        const isW = t.kind === 'workout'
        const strong = isW && !t.done_at
        const body = (
          <>
            <span className="avatar" style={{ width: 46, height: 46, borderRadius: 15, fontSize: 11, background: strong ? 'rgba(255,255,255,.18)' : t.done_at ? 'var(--blue)' : 'var(--line-2)', color: strong || t.done_at ? '#fff' : 'var(--ink)' }}>
              {t.done_at ? <Icon name="check" size={20} stroke={2.6} /> : <Icon name={isW ? 'dumbbell' : t.kind === 'checkin' ? 'chart' : 'check'} size={20} />}
            </span>
            <span className="stack grow" style={{ ['--gap' as string]: '3px' }}>
              <span style={{ fontWeight: 600, fontSize: 15 }}>{t.workouts?.name ?? t.title ?? KIND_LABEL[t.kind]}</span>
              <span className="small" style={{ opacity: .75 }}>{KIND_LABEL[t.kind]}{t.done_at ? ' · hecho' : ''}</span>
            </span>
            <span className="small" style={{ fontWeight: 600 }}>{isW ? (t.done_at ? 'Ver' : 'Empezar') : t.done_at ? 'Deshacer' : 'Marcar'}</span>
          </>
        )
        const style = { borderRadius: 22, padding: 18, textDecoration: 'none', textAlign: 'left' as const, background: strong ? 'var(--blue)' : '#fff', color: strong ? '#fff' : 'var(--ink)', animationDelay: `${idx * 60}ms` }
        if (isW) return <Link key={t.id} to={`/entreno/${t.id}`} className="row press enter" style={style}>{body}</Link>
        if (t.kind === 'checkin' && !t.done_at) return (
          <div key={t.id} className="stack enter" style={{ ['--gap' as string]: '6px' }}>
            <Link to={`/evolucion?revision=${t.id}`} className="row press" style={style}>{body}</Link>
          </div>
        )
        return <button key={t.id} className="row press enter" style={style} onClick={() => toggle(t.id, !!t.done_at)}>{body}</button>
      })}
    </main>
  )
}
