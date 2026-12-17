import { useCallback, useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { must, supabase, type Profile } from '../lib/supabase'
import { useSession } from '../lib/session'
import { euros, iso, longDate, num, shortDate } from '../lib/format'
import { hardColor, useStreak } from '../lib/training'
import { Avatar, LineChart, Loading } from '../ui/bits'
import { Icon } from '../ui/Icon'
import { useToast } from '../ui/Toast'
import { EvolutionView } from '../athlete/Evolution'
import { STATUS_STYLE, useList } from './data'
import PlanCalendar from './PlanCalendar'

const TABS = [['planificacion', 'Planificación'], ['entrenos', 'Entrenos'], ['evolucion', 'Evolución'], ['resumen', 'Información'], ['archivos', 'Archivos'], ['pagos', 'Pagos']] as const

export default function ClientDetail() {
  const { id = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab')
  const tab = !raw || raw === 'agenda' || raw === 'mensajes' ? 'planificacion' : raw
  const { profile: me } = useSession()
  const [p, setP] = useState<Profile | null>(null)
  const load = useCallback(() => supabase.from('profiles').select('*').eq('id', id).single().then(({ data }) => setP(data)), [id])
  useEffect(() => { load() }, [load])
  if (!p || !me) return <Loading />
  const isMe = p.id === me.id

  return (
    <div className="stack enter" style={{ ['--gap' as string]: '14px' }}>
      <Link to="/entrenador/clientes" className="small mute" style={{ textDecoration: 'none' }}>‹ Clientes</Link>
      <div className="row" style={{ ['--gap' as string]: '12px' }}>
        <Avatar name={p.full_name} path={p.avatar_path} size={46} />
        <div className="stack grow" style={{ ['--gap' as string]: '1px', minWidth: 0 }}>
          <h1 className="display" style={{ fontSize: 21, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.full_name}{isMe && ' (yo)'}</h1>
          <span className="small mute" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.goal || 'Sin objetivo indicado'} · cliente desde {shortDate(p.created_at)}</span>
        </div>
      </div>
      <div className="tab-scroll" role="tablist">
        {TABS.filter(([k]) => !(isMe && k === 'pagos')).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className="chip" style={{ flexShrink: 0 }} aria-pressed={tab === k} onClick={() => setParams({ tab: k }, { replace: true })}>{l}</button>
        ))}
      </div>
      <div key={tab} className="enter">
        {tab === 'resumen' && <Summary p={p} onChange={load} isMe={isMe} />}
        {tab === 'planificacion' && <PlanCalendar athleteId={p.id} />}
        {tab === 'entrenos' && <LogsTab athleteId={p.id} />}
        {tab === 'evolucion' && <EvolutionView athleteId={p.id} canEdit={false} />}
        {tab === 'archivos' && <FilesTab athleteId={p.id} />}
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
  const LABELS: Record<string, string> = { nombre: 'Nombre', nacimiento: 'Nacimiento', altura: 'Altura (cm)', telefono: 'Teléfono', objetivo: 'Objetivo', dias: 'Días por semana', lugar: 'Dónde entrena', lesiones: 'Lesiones', experiencia: 'Experiencia', salud: 'Otros', peso: 'Peso inicial (kg)', parq_resultado: 'PAR-Q (salud)', salud_declarada: 'Declara que su información de salud es cierta' }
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
        {intake?.parq_resultado?.startsWith('Necesita') && <span className="small" style={{ background: 'var(--warn-soft)', color: 'var(--warn-deep)', borderRadius: 12, padding: '10px 12px', fontWeight: 600 }}>Ha respondido Sí en el PAR-Q: pídele el visto bueno de su médico antes de empezar.</span>}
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
