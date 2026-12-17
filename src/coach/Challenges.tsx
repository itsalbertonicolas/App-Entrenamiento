import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useSession } from '../lib/session'
import { addDays, iso, shortDate } from '../lib/format'
import { Loading } from '../ui/bits'
import { Icon } from '../ui/Icon'
import { useToast } from '../ui/Toast'
import { useClients, useList } from './data'
import { challengeProgress, type Challenge } from '../athlete/Progress'

const METRICS = [['entrenos', 'Entrenos hechos'], ['pasos', 'Pasos (suma)'], ['cardio', 'Minutos de actividad']] as const
const EMPTY = { title: '', description: '', metric: 'entrenos' as Challenge['metric'], target: '12', start_date: iso(new Date()), end_date: iso(addDays(new Date(), 30)), athlete_ids: [] as string[] }

/** Retos para los clientes: el entrenador los crea y cada cliente ve su progreso en Evolución → Logros. */
export default function Challenges() {
  const { profile } = useSession()
  const toast = useToast()
  const { clients } = useClients()
  const { rows, reload } = useList<Challenge>('challenges', '*', 'created_at')
  const [f, setF] = useState<typeof EMPTY | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  if (!rows || !clients) return <Loading />
  const real = clients.filter((c) => !c.isMe && c.status === 'activo')

  async function save() {
    if (!f) return
    if (!f.title.trim()) return toast('Ponle nombre al reto')
    const target = Number(f.target.replace(/\./g, '').replace(',', '.'))
    if (!target) return toast('Indica el objetivo')
    if (f.end_date < f.start_date) return toast('La fecha de fin es anterior al inicio')
    const { error } = await supabase.from('challenges').insert({ coach_id: profile!.id, title: f.title.trim(), description: f.description.trim() || null, metric: f.metric, target, start_date: f.start_date, end_date: f.end_date, athlete_ids: f.athlete_ids })
    if (error) return toast(error.message.includes('challenges') ? 'Falta actualizar la base de datos (SQL de la fase 3).' : error.message)
    toast('Reto creado. Tus clientes ya lo ven en Evolución → Logros.'); setF(null); reload()
  }
  async function remove(id: string) { await supabase.from('challenges').delete().eq('id', id); reload() }

  return (
    <div className="stack enter" style={{ ['--gap' as string]: '18px' }}>
      <div className="row between wrap">
        <div className="stack" style={{ ['--gap' as string]: '4px' }}><h1 className="display h1">Retos</h1><span className="small mute">Motiva a tus clientes con un objetivo y una fecha. Cada uno ve su progreso.</span></div>
        {!f && <button className="btn" onClick={() => setF(EMPTY)}><Icon name="plus" size={18} /> Nuevo reto</button>}
      </div>
      {f && (
        <section className="card stack pop">
          <div className="field"><label>Nombre</label><input className="input" placeholder="Ej.: 12 entrenos en diciembre" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
          <div className="field"><label>Descripción (opcional)</label><input className="input" placeholder="Ej.: Quien lo consiga, sesión de técnica gratis" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
          <div className="grid">
            <div className="field"><label>Qué se cuenta</label><select className="input" value={f.metric} onChange={(e) => setF({ ...f, metric: e.target.value as Challenge['metric'], target: e.target.value === 'pasos' ? '300000' : e.target.value === 'cardio' ? '600' : '12' })}>{METRICS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
            <div className="field"><label>Objetivo</label><input className="input" inputMode="numeric" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} /></div>
            <div className="field"><label>Empieza</label><input className="input" type="date" value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value })} /></div>
            <div className="field"><label>Termina</label><input className="input" type="date" value={f.end_date} onChange={(e) => setF({ ...f, end_date: e.target.value })} /></div>
          </div>
          <div className="field"><label>Para quién</label>
            <div className="row wrap" style={{ ['--gap' as string]: '6px' }}>
              <button className="chip" aria-pressed={f.athlete_ids.length === 0} onClick={() => setF({ ...f, athlete_ids: [] })}>Todos</button>
              {real.map((c) => <button key={c.id} className="chip" aria-pressed={f.athlete_ids.includes(c.id)} onClick={() => setF({ ...f, athlete_ids: f.athlete_ids.includes(c.id) ? f.athlete_ids.filter((x) => x !== c.id) : [...f.athlete_ids, c.id] })}>{c.full_name}</button>)}
            </div></div>
          <div className="row" style={{ ['--gap' as string]: '8px' }}><button className="btn ghost grow" onClick={() => setF(null)}>Cancelar</button><button className="btn grow" onClick={save}>Crear reto</button></div>
        </section>
      )}
      {rows.length === 0 && !f && <div className="card empty">Aún no has creado ningún reto.</div>}
      {[...rows].reverse().map((c) => (
        <section key={c.id} className="card stack">
          <button className="row between press" style={{ width: '100%', textAlign: 'left' }} onClick={() => setOpen(open === c.id ? null : c.id)} aria-expanded={open === c.id}>
            <span className="stack" style={{ ['--gap' as string]: '2px' }}><strong>{c.title}</strong>
              <span className="small mute">{shortDate(c.start_date)} – {shortDate(c.end_date)} · {c.target.toLocaleString('es-ES')} {METRICS.find((m) => m[0] === c.metric)![1].toLowerCase()} · {c.athlete_ids.length ? `${c.athlete_ids.length} clientes` : 'todos'}</span></span>
            <Icon name="next" size={16} />
          </button>
          {open === c.id && <ChallengeRanking c={c} people={real.filter((p) => !c.athlete_ids.length || c.athlete_ids.includes(p.id))} onDelete={() => remove(c.id)} />}
        </section>
      ))}
    </div>
  )
}

function ChallengeRanking({ c, people, onDelete }: { c: Challenge; people: { id: string; full_name: string }[]; onDelete: () => void }) {
  const [vals, setVals] = useState<{ id: string; name: string; v: number }[] | null>(null)
  useEffect(() => {
    Promise.all(people.map(async (p) => ({ id: p.id, name: p.full_name, v: await challengeProgress(p.id, c) }))).then((l) => setVals(l.sort((a, b) => b.v - a.v)))
  }, [c, people])
  if (!vals) return <span className="small mute">Calculando…</span>
  return (
    <div className="stack pop" style={{ ['--gap' as string]: '8px' }}>
      {vals.map((x) => {
        const p = Math.min(100, Math.round((x.v / c.target) * 100))
        return (
          <div key={x.id} className="stack" style={{ ['--gap' as string]: '4px' }}>
            <span className="row between small"><span>{x.name}</span><strong>{x.v.toLocaleString('es-ES')}{p >= 100 ? ' ✓' : ''}</strong></span>
            <span className="bar-track" style={{ flex: 'none' }}><span className="bar-fill" style={{ display: 'block', width: `${p}%`, background: p >= 100 ? '#F59E0B' : 'var(--blue)' }} /></span>
          </div>
        )
      })}
      <button className="btn sm ghost" style={{ alignSelf: 'flex-start', color: '#DC2626' }} onClick={onDelete}><Icon name="trash" size={14} /> Borrar reto</button>
    </div>
  )
}
