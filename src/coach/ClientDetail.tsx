import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { must, supabase, type CalendarItem, type Profile, type Workout } from '../lib/supabase'
import { useSession } from '../lib/session'
import { DAYS, addDays, euros, iso, longDate, num, shortDate, startOfWeek } from '../lib/format'
import { hardColor, useStreak } from '../lib/training'
import { Avatar, LineChart, Loading } from '../ui/bits'
import { Icon } from '../ui/Icon'
import { useToast } from '../ui/Toast'
import { EvolutionView } from '../athlete/Evolution'
import { KIND_LABEL } from '../athlete/data'
import Chat from '../shared/Chat'
import { STATUS_STYLE, useList } from './data'

const TABS = [['resumen', 'Resumen'], ['agenda', 'Agenda'], ['entrenos', 'Entrenos'], ['evolucion', 'Evolución'], ['archivos', 'Archivos'], ['mensajes', 'Mensajes'], ['pagos', 'Pagos']] as const

export default function ClientDetail() {
  const { id = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') ?? 'resumen'
  const { profile: me } = useSession()
  const [p, setP] = useState<Profile | null>(null)
  const load = useCallback(() => supabase.from('profiles').select('*').eq('id', id).single().then(({ data }) => setP(data)), [id])
  useEffect(() => { load() }, [load])
  if (!p || !me) return <Loading />
  const isMe = p.id === me.id

  return (
    <div className="stack enter" style={{ ['--gap' as string]: '18px' }}>
      <Link to="/entrenador/clientes" className="small mute" style={{ textDecoration: 'none' }}>‹ Clientes</Link>
      <div className="row">
        <Avatar name={p.full_name} path={p.avatar_path} size={56} />
        <div className="stack grow" style={{ ['--gap' as string]: '2px' }}>
          <h1 className="display" style={{ fontSize: 26 }}>{p.full_name}{isMe && ' (yo)'}</h1>
          <span className="small mute">{p.goal || 'Sin objetivo indicado'} · cliente desde {shortDate(p.created_at)}</span>
        </div>
      </div>
      <div className="row wrap" style={{ ['--gap' as string]: '6px' }}>
        {TABS.filter(([k]) => !(isMe && (k === 'mensajes' || k === 'pagos'))).map(([k, l]) => (
          <button key={k} className="chip" style={{ flexShrink: 0 }} aria-pressed={tab === k} onClick={() => setParams({ tab: k }, { replace: true })}>{l}</button>
        ))}
      </div>
      <div key={tab} className="enter">
        {tab === 'resumen' && <Summary p={p} onChange={load} isMe={isMe} />}
        {tab === 'agenda' && <AgendaTab athleteId={p.id} />}
        {tab === 'entrenos' && <LogsTab athleteId={p.id} />}
        {tab === 'evolucion' && <EvolutionView athleteId={p.id} canEdit={false} />}
        {tab === 'archivos' && <FilesTab athleteId={p.id} />}
        {tab === 'mensajes' && <div style={{ maxWidth: 640 }}><Chat athleteId={p.id} meId={me.id} bottomOffset={window.innerWidth > 860 ? 0 : 72} /></div>}
        {tab === 'pagos' && <PaymentsTab athleteId={p.id} coachId={me.id} />}
      </div>
    </div>
  )
}

function Summary({ p, onChange, isMe }: { p: Profile; onChange: () => void; isMe: boolean }) {
  const [intake, setIntake] = useState<Record<string, string> | null>(null)
  const toast = useToast()
  useEffect(() => { supabase.from('intake_forms').select('answers').eq('athlete_id', p.id).maybeSingle().then(({ data }) => setIntake(data?.answers ?? null)) }, [p.id])
  async function status(s: Profile['status']) {
    await must(supabase.from('profiles').update({ status: s, ended_at: s === 'baja' ? new Date().toISOString() : null }).eq('id', p.id))
    toast('Estado actualizado'); onChange()
  }
  const LABELS: Record<string, string> = { nombre: 'Nombre', nacimiento: 'Nacimiento', altura: 'Altura (cm)', telefono: 'Teléfono', objetivo: 'Objetivo', dias: 'Días por semana', lugar: 'Dónde entrena', lesiones: 'Lesiones', experiencia: 'Experiencia', salud: 'Otros' }
  return (
    <div className="auto-grid" style={{ ['--min' as string]: '300px', alignItems: 'start' }}>
      {!isMe && (
        <section className="card stack">
          <span className="h2" style={{ fontSize: 15 }}>Estado</span>
          <div className="row wrap" style={{ ['--gap' as string]: '6px' }}>
            {(['activo', 'pausado', 'baja'] as const).map((s) => (
              <button key={s} className="chip" aria-pressed={p.status === s} onClick={() => status(s)}
                style={p.status === s ? { background: STATUS_STYLE[s]![1], borderColor: STATUS_STYLE[s]![1] } : {}}>{s[0]!.toUpperCase() + s.slice(1)}</button>
            ))}
          </div>
        </section>
      )}
      <section className="card stack" style={{ ['--gap' as string]: '4px' }}>
        <span className="h2" style={{ fontSize: 15, paddingBottom: 6 }}>Formulario inicial</span>
        {!intake ? <span className="small mute">No lo ha rellenado todavía.</span> :
          Object.entries(LABELS).filter(([k]) => intake[k]).map(([k, l]) => (
            <div key={k} className="stack" style={{ padding: '8px 0', borderTop: '1px solid var(--line-2)', ['--gap' as string]: '2px' }}>
              <span className="tiny mute">{l}</span><span style={{ fontSize: 14, whiteSpace: 'pre-wrap' }}>{intake[k]}</span>
            </div>
          ))}
      </section>
    </div>
  )
}

function AgendaTab({ athleteId }: { athleteId: string }) {
  const toast = useToast()
  const [from, setFrom] = useState(() => startOfWeek())
  const [items, setItems] = useState<CalendarItem[]>([])
  const [acts, setActs] = useState<{ id: string; date: string; kind: string; duration_min: number }[]>([])
  const { rows: workouts } = useList<Workout>('workouts', 'id,name', 'name')
  const { rows: programs } = useList<{ id: string; name: string; weeks: number }>('programs', 'id,name,weeks', 'name')
  const [add, setAdd] = useState({ date: iso(new Date()), kind: 'workout', workout_id: '', title: '' })
  const [asg, setAsg] = useState({ program: '', start: iso(addDays(startOfWeek(), 7)) })
  const days = useMemo(() => Array.from({ length: 28 }, (_, i) => addDays(from, i)), [from])

  const load = useCallback(async () => {
    const { data } = await supabase.from('calendar_items').select('*, workouts(id,name)').eq('athlete_id', athleteId)
      .gte('date', iso(from)).lte('date', iso(addDays(from, 27))).order('date')
    setItems((data ?? []) as CalendarItem[])
    const { data: a } = await supabase.from('activities').select('id,date,kind,duration_min').eq('athlete_id', athleteId)
      .gte('date', iso(from)).lte('date', iso(addDays(from, 27))).order('created_at')
    setActs(a ?? [])
  }, [athleteId, from])
  useEffect(() => { load() }, [load])

  async function addItem() {
    if (add.kind === 'workout' && !add.workout_id) return toast('Elige un entrenamiento')
    await must(supabase.from('calendar_items').insert({ athlete_id: athleteId, date: add.date, kind: add.kind, workout_id: add.kind === 'workout' ? add.workout_id : null, title: add.title || null }))
    toast('Añadido a la agenda'); load()
  }
  async function assign() {
    if (!asg.program) return toast('Elige un programa')
    const { data, error } = await supabase.rpc('assign_program', { p_program: asg.program, p_athlete: athleteId, p_start: asg.start })
    if (error) return toast(error.message)
    toast(`Programa asignado (${data} tareas)`); setFrom(startOfWeek(new Date(asg.start + 'T12:00'))); load()
  }
  async function remove(id: string) { await must(supabase.from('calendar_items').delete().eq('id', id)); load() }

  return (
    <div className="stack" style={{ ['--gap' as string]: '16px' }}>
      <div className="auto-grid" style={{ ['--min' as string]: '280px' }}>
        <section className="card stack">
          <span className="h2" style={{ fontSize: 15 }}>Asignar programa</span>
          <select className="input" aria-label="Programa" value={asg.program} onChange={(e) => setAsg({ ...asg, program: e.target.value })}>
            <option value="">Elige un programa…</option>
            {(programs ?? []).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.weeks} sem)</option>)}
          </select>
          <div className="field"><label htmlFor="as-start">Empieza el (lunes recomendado)</label><input id="as-start" type="date" className="input" value={asg.start} onChange={(e) => setAsg({ ...asg, start: e.target.value })} /></div>
          <button className="btn" onClick={assign}>Asignar</button>
        </section>
        <section className="card stack">
          <span className="h2" style={{ fontSize: 15 }}>Añadir un día suelto</span>
          <div className="grid">
            <input type="date" aria-label="Fecha" className="input" value={add.date} onChange={(e) => setAdd({ ...add, date: e.target.value })} />
            <select className="input" aria-label="Tipo" value={add.kind} onChange={(e) => setAdd({ ...add, kind: e.target.value })}>
              {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </div>
          {add.kind === 'workout'
            ? <select className="input" aria-label="Entrenamiento" value={add.workout_id} onChange={(e) => setAdd({ ...add, workout_id: e.target.value })}>
                <option value="">Elige un entrenamiento…</option>{(workouts ?? []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
            : <input className="input" aria-label="Título" placeholder="Título (opcional)" value={add.title} onChange={(e) => setAdd({ ...add, title: e.target.value })} />}
          <button className="btn" onClick={addItem}>Añadir</button>
        </section>
      </div>
      <div className="row between">
        <button className="btn sm ghost" onClick={() => setFrom(addDays(from, -28))}><Icon name="back" size={16} /> Antes</button>
        <span className="small mute">{shortDate(from)} – {shortDate(addDays(from, 27))}</span>
        <button className="btn sm ghost" onClick={() => setFrom(addDays(from, 28))}>Después <Icon name="next" size={16} /></button>
      </div>
      <div className="card cal-card">
        <div className="grid cal-grid" style={{ gridTemplateColumns: 'repeat(7, minmax(0, 1fr))' }}>
          {DAYS.map((d) => <span key={d} className="small mute" style={{ textAlign: 'center', fontWeight: 600 }}>{d}</span>)}
          {days.map((d) => {
            const k = iso(d), list = items.filter((i) => i.date === k)
            return (
              <div key={k} className="stack" style={{ minHeight: 70, minWidth: 0, background: k === iso(new Date()) ? 'var(--blue-soft)' : 'var(--bg)', borderRadius: 12, padding: 6, ['--gap' as string]: '4px' }}>
                <span className="tiny mute">{d.getDate()}</span>
                {list.map((i) => (
                  <span key={i.id} className="row tiny" style={{ ['--gap' as string]: '4px', background: i.kind === 'workout' ? 'var(--blue)' : i.kind === 'checkin' ? 'var(--ink)' : '#fff', color: i.kind === 'workout' || i.kind === 'checkin' ? '#fff' : 'var(--ink)', padding: '3px 4px', borderRadius: 6, fontWeight: 600, minWidth: 0, opacity: i.done_at ? .55 : 1 }}>
                    <span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.done_at ? '✓ ' : ''}{i.workouts?.name ?? i.title ?? KIND_LABEL[i.kind]}</span>
                    <button aria-label="Quitar" onClick={() => remove(i.id)} style={{ opacity: .7 }}><Icon name="x" size={12} /></button>
                  </span>
                ))}
                {acts.filter((a) => a.date === k).map((a) => (
                  <span key={a.id} className="tiny" title={`${a.kind} · ${a.duration_min} min`} style={{ background: '#E9F8EF', color: '#166534', padding: '3px 4px', borderRadius: 6, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.kind} {a.duration_min}′</span>
                ))}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function LogsTab({ athleteId }: { athleteId: string }) {
  const [logs, setLogs] = useState<{ id: string; performed_at: string; rating: number | null; workouts: { name: string } | null; corrections: { id: string }[] }[] | null>(null)
  const streak = useStreak(athleteId)
  useEffect(() => {
    supabase.from('workout_logs').select('id, performed_at, rating, workouts(name), corrections(id)').eq('athlete_id', athleteId).order('performed_at', { ascending: false }).limit(50)
      .then(({ data }) => setLogs((data ?? []) as never))
  }, [athleteId])
  if (!logs) return <Loading />
  if (!logs.length) return <div className="card empty">Todavía no ha registrado entrenos.</div>
  const rated = logs.filter((l) => l.rating != null).slice(0, 12).reverse()
  const avg = rated.length ? rated.slice(-5).reduce((a, l) => a + l.rating!, 0) / Math.min(5, rated.length) : null
  return (
    <div className="stack" style={{ ['--gap' as string]: '14px' }}>
      <div className="auto-grid" style={{ ['--min' as string]: '240px', alignItems: 'stretch' }}>
        <section className="card row" style={{ ['--gap' as string]: '12px' }}>
          <span className="avatar" style={{ width: 44, height: 44, background: 'linear-gradient(135deg,#FB923C,#EF4444)', color: '#fff', flexShrink: 0 }}><Icon name="flame" size={22} /></span>
          <span className="stack" style={{ ['--gap' as string]: '2px' }}>
            <span className="tiny mute">Racha</span>
            <span style={{ fontWeight: 700 }}>{streak == null ? '…' : streak === 1 ? '1 semana cumpliendo' : `${streak} semanas seguidas`}</span>
          </span>
        </section>
        <section className="card stack" style={{ ['--gap' as string]: '6px' }}>
          <div className="row between"><span className="tiny mute">Dureza percibida (1 a 10)</span>{avg != null && <span className="pill" style={{ background: `color-mix(in srgb, ${hardColor(Math.round(avg))} 16%, white)`, color: hardColor(Math.round(avg)), fontWeight: 700 }}>Media {num(avg)}</span>}</div>
          {rated.length >= 2 ? <LineChart values={rated.map((l) => l.rating!)} height={60} /> : <span className="small mute">Aparecerá cuando valore al menos 2 entrenos.</span>}
        </section>
      </div>
      <section className="card" style={{ padding: '4px 16px' }}>
        {logs.map((l) => (
          <Link key={l.id} to={`/entrenador/correcciones?log=${l.id}`} className="list-row press" style={{ textDecoration: 'none', color: 'inherit' }}>
            <span className="stack grow" style={{ ['--gap' as string]: '2px' }}><strong style={{ fontSize: 14 }}>{l.workouts?.name ?? 'Entrenamiento'}</strong><span className="small mute" style={{ textTransform: 'capitalize' }}>{longDate(l.performed_at)}</span></span>
            {l.rating != null && <span className="pill" style={{ background: `color-mix(in srgb, ${hardColor(l.rating)} 16%, white)`, color: hardColor(l.rating), fontWeight: 700 }}>{l.rating}/10</span>}
            <span className="pill" style={{ background: l.corrections.length ? 'var(--blue-soft)' : 'var(--line-2)', color: l.corrections.length ? 'var(--blue-deep)' : 'var(--mute)' }}>{l.corrections.length ? 'Corregido' : 'Sin corregir'}</span>
          </Link>
        ))}
      </section>
    </div>
  )
}

function FilesTab({ athleteId }: { athleteId: string }) {
  const toast = useToast()
  const { rows: resources } = useList<{ id: string; title: string; kind: string }>('resources', 'id,title,kind', 'title')
  const [assigned, setAssigned] = useState<string[]>([])
  const load = useCallback(() => supabase.from('resource_assignments').select('resource_id').eq('athlete_id', athleteId).then(({ data }) => setAssigned((data ?? []).map((r) => r.resource_id))), [athleteId])
  useEffect(() => { load() }, [load])
  async function toggle(id: string, on: boolean) {
    if (on) await must(supabase.from('resource_assignments').delete().eq('resource_id', id).eq('athlete_id', athleteId))
    else await must(supabase.from('resource_assignments').insert({ resource_id: id, athlete_id: athleteId }))
    toast(on ? 'Quitado' : 'Compartido'); load()
  }
  if (!resources) return <Loading />
  if (!resources.length) return <div className="card empty">Aún no tienes recursos. <Link to="/entrenador/recursos">Sube tu primer PDF o vídeo</Link>.</div>
  return (
    <section className="card" style={{ padding: '4px 16px' }}>
      {resources.map((r) => {
        const on = assigned.includes(r.id)
        return (
          <div key={r.id} className="list-row">
            <span className="grow"><strong style={{ fontSize: 14 }}>{r.title}</strong> <span className="small mute">· {r.kind.toUpperCase()}</span></span>
            <button className={`btn sm ${on ? 'ghost' : ''}`} onClick={() => toggle(r.id, on)}>{on ? 'Quitar' : 'Compartir'}</button>
          </div>
        )
      })}
    </section>
  )
}

function PaymentsTab({ athleteId, coachId }: { athleteId: string; coachId: string }) {
  const toast = useToast()
  const [rows, setRows] = useState<{ id: string; amount: number; paid_on: string; note: string | null }[]>([])
  const [f, setF] = useState({ amount: '', paid_on: iso(new Date()), note: '' })
  const load = useCallback(() => supabase.from('payments').select('*').eq('athlete_id', athleteId).order('paid_on', { ascending: false }).then(({ data }) => setRows(data ?? [])), [athleteId])
  useEffect(() => { load() }, [load])
  async function save() {
    const amount = Number(f.amount.replace(',', '.'))
    if (!amount) return toast('Indica el importe')
    await must(supabase.from('payments').insert({ coach_id: coachId, athlete_id: athleteId, amount, paid_on: f.paid_on, note: f.note || null }))
    setF({ ...f, amount: '', note: '' }); toast('Pago registrado'); load()
  }
  return (
    <div className="auto-grid" style={{ ['--min' as string]: '280px', alignItems: 'start' }}>
      <section className="card stack">
        <span className="h2" style={{ fontSize: 15 }}>Registrar pago</span>
        <div className="grid">
          <input className="input" inputMode="decimal" aria-label="Importe en euros" placeholder="Importe (€)" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
          <input className="input" type="date" aria-label="Fecha" value={f.paid_on} onChange={(e) => setF({ ...f, paid_on: e.target.value })} />
        </div>
        <input className="input" aria-label="Nota" placeholder="Nota (opcional)" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        <button className="btn" onClick={save}>Guardar</button>
      </section>
      <section className="card" style={{ padding: '4px 16px' }}>
        {rows.length === 0 && <div className="empty small">Sin pagos registrados.</div>}
        {rows.map((r) => <div key={r.id} className="list-row between"><span>{shortDate(r.paid_on)}{r.note && <span className="small mute"> · {r.note}</span>}</span><strong>{euros(Number(r.amount))}</strong></div>)}
      </section>
    </div>
  )
}
