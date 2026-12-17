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
import { useClientNotes } from './notes'
import { feeStatus, type Fee } from './fees'

const TABS = [['planificacion', 'Planificación'], ['entrenos', 'Entrenos'], ['evolucion', 'Evolución'], ['resumen', 'Información'], ['notas', 'Notas privadas'], ['archivos', 'Archivos'], ['pagos', 'Pagos']] as const

export default function ClientDetail() {
  const { id = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab')
  const tab = !raw || raw === 'agenda' || raw === 'mensajes' ? 'planificacion' : raw
  const { profile: me } = useSession()
  const [p, setP] = useState<Profile | null>(null)
  const load = useCallback(() => supabase.from('profiles').select('*').eq('id', id).single().then(({ data }) => setP(data)), [id])
  useEffect(() => { load() }, [load])
  const cn = useClientNotes()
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
      {!isMe && <TagEditor tags={cn.notes[p.id]?.tags ?? []} all={cn.allTags} onSave={(tags) => cn.save(p.id, { tags })} />}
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
        {tab === 'notas' && <NotesTab key={p.id} value={cn.notes[p.id]?.notes ?? ''} updated={cn.notes[p.id]?.updated_at} missing={cn.missing} onSave={(notes) => cn.save(p.id, { notes })} />}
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
      <FeeCard athleteId={athleteId} coachId={coachId} payments={rows.map((r) => ({ athlete_id: athleteId, paid_on: r.paid_on }))} />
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

/** Etiquetas del cliente (p. ej. "Online", "Presencial", "Lesión rodilla"). Solo las ve el entrenador. */
function TagEditor({ tags, all, onSave }: { tags: string[]; all: string[]; onSave: (t: string[]) => Promise<void> }) {
  const toast = useToast()
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  async function set(next: string[]) { try { await onSave(next) } catch (e) { toast((e as Error).message) } }
  async function add(t: string) {
    const v = t.trim()
    setText(''); setAdding(false)
    if (v && !tags.some((x) => x.toLowerCase() === v.toLowerCase())) await set([...tags, v])
  }
  const suggestions = all.filter((t) => !tags.includes(t) && t.toLowerCase().includes(text.toLowerCase())).slice(0, 6)
  return (
    <div className="row wrap" style={{ ['--gap' as string]: '6px' }}>
      {tags.map((t) => (
        <span key={t} className="pill row" style={{ background: 'var(--blue-soft)', color: 'var(--blue-deep)', ['--gap' as string]: '4px' }}>
          {t}<button aria-label={`Quitar etiqueta ${t}`} onClick={() => set(tags.filter((x) => x !== t))} style={{ display: 'inline-flex', color: 'inherit' }}><Icon name="x" size={12} /></button>
        </span>
      ))}
      {adding ? (
        <span className="stack" style={{ ['--gap' as string]: '6px' }}>
          <input className="input" autoFocus style={{ height: 34, width: 180 }} placeholder="Nueva etiqueta" aria-label="Nueva etiqueta" value={text}
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void add(text); if (e.key === 'Escape') setAdding(false) }} onBlur={() => setTimeout(() => setAdding(false), 150)} />
          {suggestions.length > 0 && <span className="row wrap" style={{ ['--gap' as string]: '4px' }}>{suggestions.map((t) => <button key={t} className="chip" style={{ height: 28, fontSize: 12 }} onMouseDown={(e) => e.preventDefault()} onClick={() => add(t)}>{t}</button>)}</span>}
        </span>
      ) : <button className="pill" style={{ background: 'var(--line-2)', color: 'var(--mute)' }} onClick={() => setAdding(true)}>+ Etiqueta</button>}
    </div>
  )
}

function NotesTab({ value, updated, missing, onSave }: { value: string; updated?: string; missing: boolean; onSave: (v: string) => Promise<void> }) {
  const toast = useToast()
  const [text, setText] = useState(value)
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    try { await onSave(text); toast('Notas guardadas') } catch (e) { toast((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <section className="card stack">
      <div className="stack" style={{ ['--gap' as string]: '2px' }}>
        <span className="h2" style={{ fontSize: 15 }}>Notas privadas</span>
        <span className="small mute">Solo las ves tú. El cliente nunca las verá.{updated && ` Última edición: ${shortDate(updated)}.`}</span>
      </div>
      {missing && <span className="small" style={{ background: 'var(--warn-soft)', color: 'var(--warn-deep)', borderRadius: 12, padding: '10px 12px' }}>Falta ejecutar el SQL nuevo en Supabase para poder guardar notas y etiquetas.</span>}
      <textarea className="input" rows={10} placeholder={'Lo que quieras recordar de este cliente:\nle molesta la rodilla izquierda en sentadilla profunda, prefiere entrenar por la mañana…'} value={text} onChange={(e) => setText(e.target.value)} aria-label="Notas privadas" />
      <button className="btn" onClick={save} disabled={busy || text === value}>{busy ? 'Guardando…' : 'Guardar notas'}</button>
    </section>
  )
}

/** Cuota mensual del cliente y si está al día. */
function FeeCard({ athleteId, coachId, payments }: { athleteId: string; coachId: string; payments: { athlete_id: string; paid_on: string }[] }) {
  const toast = useToast()
  const [fee, setFee] = useState<Fee | null>(null)
  const [f, setF] = useState({ amount: '', due_day: '1' })
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    supabase.from('client_fees').select('athlete_id, amount, due_day, active').eq('athlete_id', athleteId).maybeSingle().then(({ data, error }) => {
      setMissing(!!error); setFee(data as Fee | null)
      if (data) setF({ amount: String(data.amount).replace('.', ','), due_day: String(data.due_day) })
    })
  }, [athleteId])
  async function save(active = true) {
    const amount = Number(f.amount.replace(',', '.'))
    if (active && !amount) return toast('Indica el importe de la cuota')
    const row = { athlete_id: athleteId, coach_id: coachId, amount: amount || 0, due_day: Number(f.due_day), active, updated_at: new Date().toISOString() }
    const { error } = await supabase.from('client_fees').upsert(row)
    if (error) return toast(error.message.includes('client_fees') ? 'Falta actualizar la base de datos (SQL de la fase 3).' : error.message)
    setFee(row); toast(active ? 'Cuota guardada' : 'Cuota desactivada')
  }
  const st = fee?.active ? feeStatus(fee, payments) : null
  return (
    <section className="card stack">
      <span className="h2" style={{ fontSize: 15 }}>Cuota mensual</span>
      {missing && <span className="small mute">Ejecuta el SQL de la fase 3 en Supabase para controlar las cuotas.</span>}
      {st && <span className="small" style={{ borderRadius: 12, padding: '10px 12px', fontWeight: 600, background: st.overdue ? 'var(--warn-soft)' : 'var(--blue-soft)', color: st.overdue ? 'var(--warn-deep)' : 'var(--blue-deep)' }}>
        {st.overdue ? `Vencida hace ${st.days} ${st.days === 1 ? 'día' : 'días'} (vencía el ${shortDate(st.due)})` : st.paid ? `Al día. Próximo vencimiento: ${shortDate(st.next)}` : 'Vence hoy'}
      </span>}
      <div className="grid">
        <input className="input" inputMode="decimal" aria-label="Importe de la cuota" placeholder="Importe (€/mes)" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        <select className="input" aria-label="Día de vencimiento" value={f.due_day} onChange={(e) => setF({ ...f, due_day: e.target.value })}>
          {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>Vence el día {d}</option>)}
        </select>
      </div>
      <div className="row" style={{ ['--gap' as string]: '8px' }}>
        {fee?.active && <button className="btn ghost" onClick={() => save(false)}>Desactivar</button>}
        <button className="btn grow" onClick={() => save(true)}>{fee?.active ? 'Guardar cambios' : 'Activar cuota'}</button>
      </div>
    </section>
  )
}
