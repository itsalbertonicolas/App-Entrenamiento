import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { must, supabase, type CalendarItem, type Workout } from '../lib/supabase'
import { DAYS, addDays, iso, startOfWeek } from '../lib/format'
import { Icon } from '../ui/Icon'
import { useToast } from '../ui/Toast'
import { useList } from './data'

/** Tipos de tarea: color, nombre e icono. Los mismos colores se usan en el calendario y en la leyenda. */
export const TASK: Record<string, { label: string; color: string; icon: string }> = {
  workout: { label: 'Entrenamiento', color: '#3B82F6', icon: 'dumbbell' },
  cardio: { label: 'Cardio', color: '#EF4444', icon: 'flame' },
  video: { label: 'Vídeo', color: '#F97316', icon: 'play' },
  document: { label: 'Documento', color: '#1E3A8A', icon: 'file' },
  checkin: { label: 'Registrar evolución', color: '#06B6D4', icon: 'chart' },
  message: { label: 'Mensaje programado', color: '#A855F7', icon: 'chat' },
  form: { label: 'Formulario', color: '#0F766E', icon: 'edit' },
  task: { label: 'Tarea', color: '#64748B', icon: 'check' },
  rest: { label: 'Descanso', color: '#94A3B8', icon: 'check' },
}
const ADD_KINDS = ['workout', 'cardio', 'video', 'document', 'checkin', 'program', 'message', 'form'] as const
type AddKind = (typeof ADD_KINDS)[number]
const ADD_LABEL: Record<AddKind, { label: string; color: string }> = {
  workout: TASK.workout!, cardio: TASK.cardio!, video: TASK.video!, document: TASK.document!, checkin: TASK.checkin!,
  program: { label: 'Asignar programa', color: '#0B0B12' }, message: { label: 'Programar mensaje', color: TASK.message!.color }, form: TASK.form!,
}
const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']

type Item = CalendarItem & { resources?: { title: string } | null }
type Act = { id: string; date: string; kind: string; duration_min: number }

export default function PlanCalendar({ athleteId }: { athleteId: string }) {
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const [dir, setDir] = useState<'l' | 'r' | ''>('')
  const [items, setItems] = useState<Item[]>([])
  const [acts, setActs] = useState<Act[]>([])
  const [day, setDay] = useState<string | null>(null)
  const today = iso(new Date())

  // Semanas visibles (de lunes a domingo) que cubren el mes
  const days = useMemo(() => {
    const first = startOfWeek(month)
    const last = new Date(month.getFullYear(), month.getMonth() + 1, 0)
    const n = Math.ceil((Math.round((last.getTime() - first.getTime()) / 864e5) + 1) / 7) * 7
    return Array.from({ length: n }, (_, i) => addDays(first, i))
  }, [month])
  const from = iso(days[0]!), to = iso(days.at(-1)!)

  const load = useCallback(async () => {
    const [{ data }, { data: a }] = await Promise.all([
      supabase.from('calendar_items').select('*, workouts(id,name), resources(title)').eq('athlete_id', athleteId).gte('date', from).lte('date', to).order('date'),
      supabase.from('activities').select('id,date,kind,duration_min').eq('athlete_id', athleteId).gte('date', from).lte('date', to).order('created_at'),
    ])
    setItems((data ?? []) as Item[]); setActs((a ?? []) as Act[])
  }, [athleteId, from, to])
  useEffect(() => { load() }, [load])

  const go = (n: number) => { setDir(n > 0 ? 'l' : 'r'); setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1)) }
  const goToday = () => { const d = new Date(); setDir(''); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)) }
  const touch = useRef<{ x: number; y: number } | null>(null)

  const inMonth = items.filter((i) => i.date.slice(0, 7) === iso(month).slice(0, 7) && i.kind !== 'rest' && i.kind !== 'message')
  const done = inMonth.filter((i) => i.done_at).length
  const pending = inMonth.filter((i) => !i.done_at && i.date < today).length

  const label = (i: Item) => i.kind === 'workout' ? i.workouts?.name ?? 'Entrenamiento' : i.kind === 'video' || i.kind === 'document' ? i.resources?.title ?? TASK[i.kind]!.label : i.title || TASK[i.kind]?.label || 'Tarea'

  return (
    <div className="stack" style={{ ['--gap' as string]: '14px' }}>
      <div className="row between" style={{ ['--gap' as string]: '8px' }}>
        <h2 className="display" style={{ fontSize: 20 }}>{MONTHS[month.getMonth()]} {month.getFullYear()}</h2>
        <div className="row" style={{ ['--gap' as string]: '6px' }}>
          <button className="avatar press" style={{ width: 38, height: 38, background: '#fff', color: 'var(--ink)', border: '1px solid var(--line)' }} onClick={() => go(-1)} aria-label="Mes anterior"><Icon name="back" size={18} /></button>
          <button className="avatar press" style={{ width: 38, height: 38, background: '#fff', color: 'var(--ink)', border: '1px solid var(--line)' }} onClick={() => go(1)} aria-label="Mes siguiente"><Icon name="next" size={18} /></button>
          <button className="btn sm ghost" style={{ height: 38 }} onClick={goToday}>Hoy</button>
        </div>
      </div>

      <div className="card row" style={{ padding: '10px 14px', borderRadius: 18, ['--gap' as string]: '0px' }}>
        <span className="row grow" style={{ ['--gap' as string]: '10px' }}>
          <span className="avatar" style={{ width: 30, height: 30, background: '#E9F8EF', color: '#16A34A', flexShrink: 0 }}><Icon name="check" size={15} stroke={2.6} /></span>
          <span className="stack" style={{ ['--gap' as string]: '0px' }}><strong className="display" style={{ fontSize: 17 }}>{done}</strong><span className="tiny mute">Completadas</span></span>
        </span>
        <span style={{ width: 1, alignSelf: 'stretch', background: 'var(--line-2)', margin: '0 12px' }} />
        <span className="row grow" style={{ ['--gap' as string]: '10px' }}>
          <span className="avatar" style={{ width: 30, height: 30, background: '#FFF4E5', color: '#EA580C', flexShrink: 0, fontWeight: 800, fontSize: 14 }}>!</span>
          <span className="stack" style={{ ['--gap' as string]: '0px' }}><strong className="display" style={{ fontSize: 17 }}>{pending}</strong><span className="tiny mute">Sin completar</span></span>
        </span>
      </div>

      <div className="card plan-card" onTouchStart={(e) => { touch.current = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY } }}
        onTouchEnd={(e) => { const t = touch.current; touch.current = null; if (!t) return; const dx = e.changedTouches[0]!.clientX - t.x, dy = e.changedTouches[0]!.clientY - t.y; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1) }}>
        <div className="plan-grid plan-head">{DAYS.map((d) => <span key={d}>{d}</span>)}</div>
        <div key={iso(month)} className={'plan-grid ' + (dir === 'l' ? 'slide-l' : dir === 'r' ? 'slide-r' : '')}>
          {days.map((d) => {
            const k = iso(d), list = items.filter((i) => i.date === k), da = acts.filter((a) => a.date === k)
            const out = d.getMonth() !== month.getMonth()
            return (
              <button key={k} className={'plan-cell press' + (k === today ? ' today' : '') + (out ? ' out' : '')} onClick={() => setDay(k)} aria-label={`Día ${d.getDate()}, ${list.length} tareas. Añadir tarea`}>
                <span className="plan-n">{d.getDate()}</span>
                {list.map((i) => (
                  <span key={i.id} className="plan-chip" style={{ background: TASK[i.kind]?.color ?? '#64748B', opacity: i.done_at && i.kind !== 'message' ? .45 : 1 }}>
                    {label(i)}
                  </span>
                ))}
                {da.map((a) => <span key={a.id} className="plan-chip" style={{ background: '#22C55E' }}>{a.kind}</span>)}
              </button>
            )
          })}
        </div>
      </div>

      <div className="row wrap" style={{ ['--gap' as string]: '6px 12px' }}>
        {(['workout', 'cardio', 'video', 'document', 'checkin', 'message', 'form'] as const).map((k) => (
          <span key={k} className="row tiny mute" style={{ ['--gap' as string]: '5px' }}><span style={{ width: 9, height: 9, borderRadius: 3, background: TASK[k]!.color }} />{TASK[k]!.label}</span>
        ))}
        <span className="row tiny mute" style={{ ['--gap' as string]: '5px' }}><span style={{ width: 9, height: 9, borderRadius: 3, background: '#22C55E' }} />Actividad del cliente</span>
      </div>

      {day && <DaySheet athleteId={athleteId} date={day} items={items.filter((i) => i.date === day)} acts={acts.filter((a) => a.date === day)} label={label}
        onClose={() => setDay(null)} onChange={load} />}
    </div>
  )
}

function DaySheet({ athleteId, date, items, acts, label, onClose, onChange }: {
  athleteId: string; date: string; items: Item[]; acts: Act[]; label: (i: Item) => string; onClose: () => void; onChange: () => void
}) {
  const toast = useToast()
  const { rows: workouts } = useList<Workout>('workouts', 'id,name', 'name')
  const { rows: programs } = useList<{ id: string; name: string; weeks: number }>('programs', 'id,name,weeks', 'name')
  const { rows: resources } = useList<{ id: string; title: string; kind: string }>('resources', 'id,title,kind', 'title')
  const [open, setOpen] = useState<AddKind | null>(null)
  const [repeat, setRepeat] = useState(1)
  const [f, setF] = useState({ workout: '', resource: '', program: '', title: '', text: '' })
  const [cardio, setCardio] = useState({ mode: 'Pasos', amount: '10000' })
  const [busy, setBusy] = useState(false)
  const [seeForm, setSeeForm] = useState<string | null>(null)
  const nice0 = new Date(date + 'T12:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })
  const nice = nice0[0]!.toUpperCase() + nice0.slice(1)

  async function add() {
    if (!open) return
    setBusy(true)
    try {
      if (open === 'program') {
        if (!f.program) throw new Error('Elige un programa')
        const { data, error } = await supabase.rpc('assign_program', { p_program: f.program, p_athlete: athleteId, p_start: date })
        if (error) throw new Error(error.message)
        toast(`Programa asignado desde este día (${data} tareas)`)
      } else {
        const base: Record<string, unknown> = { athlete_id: athleteId, kind: open }
        if (open === 'workout') { if (!f.workout) throw new Error('Elige un entrenamiento'); base.workout_id = f.workout }
        if (open === 'video' || open === 'document') {
          if (!f.resource) throw new Error(open === 'video' ? 'Elige un vídeo' : 'Elige un documento')
          base.resource_id = f.resource
          await supabase.from('resource_assignments').upsert({ resource_id: f.resource, athlete_id: athleteId }, { onConflict: 'resource_id,athlete_id', ignoreDuplicates: true })
        }
        if (open === 'cardio') {
          const amt = cardio.amount.trim()
          if (cardio.mode === 'Libre') { if (!f.title.trim()) throw new Error('Escribe el cardio'); base.title = f.title.trim() }
          else if (cardio.mode === 'Pasos') { if (!amt) throw new Error('Indica los pasos'); base.title = `${Number(amt.replace(/\D/g, '')).toLocaleString('es-ES')} pasos` }
          else { if (!amt) throw new Error('Indica los minutos'); base.title = `${cardio.mode} ${amt} min` }
          if (f.text.trim()) base.details = f.text.trim()
        }
        if (open === 'checkin') base.title = f.title.trim() || 'Registrar peso, fotos y medidas'
        if (open === 'message') { if (!f.text.trim()) throw new Error('Escribe el mensaje'); base.details = f.text.trim(); base.title = 'Mensaje programado' }
        if (open === 'form') {
          if (!f.text.trim()) throw new Error('Escribe al menos una pregunta')
          base.title = f.title.trim() || 'Formulario'; base.details = f.text.split('\n').map((x) => x.trim()).filter(Boolean).join('\n')
        }
        const rows = Array.from({ length: repeat }, (_, w) => ({ ...base, date: iso(addDays(new Date(date + 'T12:00'), w * 7)) }))
        await must(supabase.from('calendar_items').insert(rows))
        toast(repeat > 1 ? `Añadido ${repeat} semanas seguidas` : 'Tarea añadida')
      }
      setOpen(null); setF({ workout: '', resource: '', program: '', title: '', text: '' }); setRepeat(1); onChange()
    } catch (e) {
      const m = (e as Error).message
      toast(m.includes('calendar_items_kind_check') || m.includes('column') ? 'Falta actualizar la base de datos para este tipo de tarea.' : m)
    } finally { setBusy(false) }
  }
  async function remove(id: string) { await must(supabase.from('calendar_items').delete().eq('id', id)); toast('Tarea quitada'); onChange() }

  const vids = (resources ?? []).filter((r) => r.kind === 'video'), docs = (resources ?? []).filter((r) => r.kind !== 'video')

  return createPortal(
    <div className="modal-back" onClick={onClose}>
      <div className="modal sheet stack" role="dialog" aria-label={`Tareas del ${nice}`} onClick={(e) => e.stopPropagation()} style={{ ['--gap' as string]: '14px', maxWidth: 560 }}>
        <div className="row between">
          <div className="stack" style={{ ['--gap' as string]: '2px' }}>
            <span className="tiny mute">Añadir tarea</span>
            <h2 className="display" style={{ fontSize: 21 }}>{nice}</h2>
          </div>
          <button className="avatar press" style={{ width: 36, height: 36, background: 'var(--line-2)', color: 'var(--ink)' }} onClick={onClose} aria-label="Cerrar"><Icon name="x" size={18} /></button>
        </div>

        {(items.length > 0 || acts.length > 0) && (
          <div className="stack" style={{ ['--gap' as string]: '6px' }}>
            {items.map((i) => (
              <div key={i.id} className="stack" style={{ ['--gap' as string]: '6px' }}>
                <div className="row" style={{ background: 'var(--bg)', borderRadius: 14, padding: '9px 10px', ['--gap' as string]: '10px' }}>
                  <span style={{ width: 10, height: 10, borderRadius: 3, background: TASK[i.kind]?.color, flexShrink: 0 }} />
                  <span className="stack grow" style={{ ['--gap' as string]: '1px', minWidth: 0 }}>
                    <span className="small" style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label(i)}</span>
                    <span className="tiny mute">{TASK[i.kind]?.label}{i.kind === 'message' ? (i.done_at ? ' · enviado' : ' · se enviará este día') : i.done_at ? ' · hecho' : ''}</span>
                  </span>
                  {i.kind === 'form' && i.response && <button className="tiny" style={{ color: 'var(--blue)', fontWeight: 600 }} onClick={() => setSeeForm(seeForm === i.id ? null : i.id)}>Respuestas</button>}
                  {!(i.kind === 'message' && i.done_at) && <button className="mute" aria-label="Quitar tarea" onClick={() => remove(i.id)} style={{ padding: 4 }}><Icon name="trash" size={17} /></button>}
                </div>
                {i.kind === 'message' && i.details && <span className="small mute" style={{ padding: '0 10px' }}>“{i.details}”</span>}
                {seeForm === i.id && i.response && (
                  <div className="stack pop" style={{ ['--gap' as string]: '8px', padding: '4px 10px' }}>
                    {(i.details ?? '').split('\n').map((q, n) => (
                      <div key={n} className="stack" style={{ ['--gap' as string]: '2px' }}><span className="tiny mute">{q}</span><span className="small">{i.response?.[String(n)] || '—'}</span></div>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {acts.map((a) => (
              <div key={a.id} className="row" style={{ background: 'var(--bg)', borderRadius: 14, padding: '9px 10px', ['--gap' as string]: '10px' }}>
                <span style={{ width: 10, height: 10, borderRadius: 3, background: '#22C55E', flexShrink: 0 }} />
                <span className="small grow" style={{ fontWeight: 600 }}>{a.kind} · {a.duration_min} min</span>
                <span className="tiny mute">Registrada por el cliente</span>
              </div>
            ))}
          </div>
        )}

        <div className="stack" style={{ ['--gap' as string]: '8px' }}>
          {ADD_KINDS.map((k) => {
            const on = open === k
            return (
              <div key={k} className="plan-acc" data-open={on || undefined}>
                <button className="row press" style={{ width: '100%', padding: '13px 14px', ['--gap' as string]: '10px', textAlign: 'left' }} onClick={() => setOpen(on ? null : k)} aria-expanded={on}>
                  <span style={{ width: 11, height: 11, borderRadius: '50%', background: ADD_LABEL[k].color, flexShrink: 0 }} />
                  <span className="grow" style={{ fontWeight: 600, fontSize: 15 }}>{ADD_LABEL[k].label}</span>
                  <span style={{ transform: on ? 'rotate(90deg)' : 'none', transition: 'transform .2s', color: 'var(--mute)' }}><Icon name="next" size={16} /></span>
                </button>
                {on && (
                  <div className="stack pop" style={{ padding: '0 14px 14px', ['--gap' as string]: '10px' }}>
                    {k === 'workout' && (
                      <select className="input" aria-label="Entrenamiento" value={f.workout} onChange={(e) => setF({ ...f, workout: e.target.value })}>
                        <option value="">Elige un entrenamiento…</option>{(workouts ?? []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                      </select>
                    )}
                    {(k === 'video' || k === 'document') && ((k === 'video' ? vids : docs).length === 0
                      ? <span className="small mute">No tienes {k === 'video' ? 'vídeos' : 'documentos'} todavía. Súbelos en Recursos.</span>
                      : <select className="input" aria-label={k === 'video' ? 'Vídeo' : 'Documento'} value={f.resource} onChange={(e) => setF({ ...f, resource: e.target.value })}>
                          <option value="">{k === 'video' ? 'Elige un vídeo…' : 'Elige un documento…'}</option>
                          {(k === 'video' ? vids : docs).map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
                        </select>)}
                    {k === 'cardio' && (
                      <>
                        <div className="row wrap" style={{ ['--gap' as string]: '6px' }}>
                          {['Pasos', 'Caminar', 'Correr', 'Bici', 'Elíptica', 'Nadar', 'Libre'].map((m) => (
                            <button key={m} className="chip" aria-pressed={cardio.mode === m}
                              onClick={() => setCardio({ mode: m, amount: m === 'Pasos' ? '10000' : m === 'Libre' ? '' : '30' })}>{m === 'Libre' ? 'Escribirlo yo' : m}</button>
                          ))}
                        </div>
                        {cardio.mode === 'Libre'
                          ? <input className="input" placeholder="Ej.: 4 series de 400 m a ritmo suave" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} aria-label="Cardio" />
                          : <div className="row" style={{ ['--gap' as string]: '8px' }}>
                              <input className="input" inputMode="numeric" value={cardio.amount} onChange={(e) => setCardio({ ...cardio, amount: e.target.value })} aria-label={cardio.mode === 'Pasos' ? 'Pasos' : 'Minutos'} />
                              <span className="small mute" style={{ flexShrink: 0 }}>{cardio.mode === 'Pasos' ? 'pasos' : 'minutos'}</span>
                            </div>}
                        <input className="input" placeholder="Indicaciones (opcional): ritmo, pulsaciones…" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} aria-label="Indicaciones" />
                      </>
                    )}
                    {k === 'checkin' && <input className="input" placeholder="Registrar peso, fotos y medidas" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} aria-label="Texto de la tarea" />}
                    {k === 'program' && (
                      <>
                        <select className="input" aria-label="Programa" value={f.program} onChange={(e) => setF({ ...f, program: e.target.value })}>
                          <option value="">Elige un programa…</option>{(programs ?? []).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.weeks} sem)</option>)}
                        </select>
                        <span className="tiny mute">El programa empieza este día. Lo mejor es elegir un lunes.</span>
                      </>
                    )}
                    {k === 'message' && <textarea className="input" rows={3} placeholder="Escribe el mensaje que le llegará al chat ese día" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} aria-label="Mensaje" />}
                    {k === 'form' && (
                      <>
                        <input className="input" placeholder="Nombre del formulario (p. ej. Revisión semanal)" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} aria-label="Nombre del formulario" />
                        <textarea className="input" rows={4} placeholder={'Una pregunta por línea:\n¿Cómo has dormido esta semana?\n¿Has tenido molestias?'} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} aria-label="Preguntas" />
                      </>
                    )}
                    {k !== 'program' && (
                      <div className="row between" style={{ ['--gap' as string]: '8px' }}>
                        <span className="small mute">Repetir cada semana</span>
                        <select className="input" aria-label="Repetir" style={{ width: 150, height: 40 }} value={repeat} onChange={(e) => setRepeat(Number(e.target.value))}>
                          <option value={1}>No repetir</option>
                          {[2, 3, 4, 6, 8, 12].map((n) => <option key={n} value={n}>{n} semanas</option>)}
                        </select>
                      </div>
                    )}
                    <button className="btn block" style={{ height: 48 }} onClick={add} disabled={busy}>{busy ? 'Guardando…' : k === 'program' ? 'Asignar programa' : 'Añadir tarea'}</button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>,
    document.body,
  )
}
