import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { createPortal } from 'react-dom'
import { must, supabase, type CalendarItem, type Workout, type WorkoutExercise } from '../lib/supabase'
import { useSession } from '../lib/session'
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
const DONE = '#22C55E'
const isDone = (i: Item) => !!i.done_at && i.kind !== 'message'
const chipColor = (i: Item) => (isDone(i) ? DONE : TASK[i.kind]?.color ?? '#64748B')
const niceDate = (d: string) => { const t = new Date(d + 'T12:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }); return t[0]!.toUpperCase() + t.slice(1) }
type Act = { id: string; date: string; kind: string; duration_min: number }

export default function PlanCalendar({ athleteId }: { athleteId: string }) {
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const [dir, setDir] = useState<'l' | 'r' | ''>('')
  const [items, setItems] = useState<Item[]>([])
  const [acts, setActs] = useState<Act[]>([])
  const [day, setDay] = useState<{ date: string; task?: string } | null>(null)
  // Arrastrar tareas: mantener pulsado y soltar en otro día
  const drag = useRef<{ item: Item; timer: number; x: number; y: number; active: boolean } | null>(null)
  const [ghost, setGhost] = useState<{ item: Item; x: number; y: number; over: string | null } | null>(null)
  const [moveAsk, setMoveAsk] = useState<{ item: Item; to: string } | null>(null)
  const justDragged = useRef(false)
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

  useEffect(() => {
    const cellAt = (x: number, y: number) => (document.elementFromPoint(x, y)?.closest('[data-date]') as HTMLElement | null)?.dataset.date ?? null
    const end = () => { if (drag.current) clearTimeout(drag.current.timer); drag.current = null; setGhost(null) }
    const move = (e: PointerEvent) => {
      const d = drag.current; if (!d) return
      if (!d.active) { if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) end(); return }
      setGhost({ item: d.item, x: e.clientX, y: e.clientY, over: cellAt(e.clientX, e.clientY) })
    }
    const up = (e: PointerEvent) => {
      const d = drag.current
      if (d?.active) {
        justDragged.current = true; setTimeout(() => { justDragged.current = false }, 350)
        const to = cellAt(e.clientX, e.clientY)
        if (to && to !== d.item.date) setMoveAsk({ item: d.item, to })
      }
      end()
    }
    const block = (e: TouchEvent) => { if (drag.current?.active) e.preventDefault() }
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', up)
    document.addEventListener('pointercancel', end)
    document.addEventListener('touchmove', block, { passive: false })
    return () => {
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up)
      document.removeEventListener('pointercancel', end); document.removeEventListener('touchmove', block)
    }
  }, [])
  const startDrag = (e: React.PointerEvent, i: Item) => {
    if (i.kind === 'message' && i.done_at) return
    const x = e.clientX, y = e.clientY
    drag.current = { item: i, x, y, active: false, timer: window.setTimeout(() => {
      if (!drag.current) return
      drag.current.active = true
      navigator.vibrate?.(12)
      setGhost({ item: i, x, y, over: i.date })
    }, 380) }
  }
  async function moveTo(mode: 'move' | 'copy') {
    if (!moveAsk) return
    const { item: i, to } = moveAsk
    setMoveAsk(null)
    if (mode === 'move') await must(supabase.from('calendar_items').update({ date: to }).eq('id', i.id))
    else await must(supabase.from('calendar_items').insert({ athlete_id: i.athlete_id, date: to, kind: i.kind, workout_id: i.workout_id, title: i.title, details: i.details ?? null, resource_id: i.resource_id ?? null }))
    load()
  }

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

      <div className="card plan-card" onTouchStart={(e) => { touch.current = (e.target as HTMLElement).closest('.plan-chip') ? null : { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY } }}
        onTouchEnd={(e) => { const t = touch.current; touch.current = null; if (!t) return; const dx = e.changedTouches[0]!.clientX - t.x, dy = e.changedTouches[0]!.clientY - t.y; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1) }}>
        <div className="plan-grid plan-head">{DAYS.map((d) => <span key={d}>{d}</span>)}</div>
        <div key={iso(month)} className={'plan-grid ' + (dir === 'l' ? 'slide-l' : dir === 'r' ? 'slide-r' : '')}>
          {days.map((d) => {
            const k = iso(d), list = items.filter((i) => i.date === k), da = acts.filter((a) => a.date === k)
            const out = d.getMonth() !== month.getMonth()
            return (
              <div key={k} data-date={k} role="button" tabIndex={0} className={'plan-cell' + (k === today ? ' today' : '') + (out ? ' out' : '') + (ghost?.over === k && ghost.item.date !== k ? ' drop' : '')}
                onClick={() => { if (!justDragged.current) setDay({ date: k }) }} onKeyDown={(e) => { if (e.key === 'Enter') setDay({ date: k }) }} aria-label={`Día ${d.getDate()}, ${list.length} tareas`}>
                <span className="plan-n">{d.getDate()}</span>
                {list.map((i) => (
                  <span key={i.id} className="plan-chip" role="button" aria-label={`${label(i)}. Mantén pulsado para mover`}
                    style={{ background: chipColor(i), opacity: ghost?.item.id === i.id ? .35 : 1 }}
                    onPointerDown={(e) => startDrag(e, i)} onContextMenu={(e) => e.preventDefault()}
                    onClick={(e) => { e.stopPropagation(); if (!justDragged.current) setDay({ date: k, task: i.id }) }}>
                    {isDone(i) ? '✓ ' : ''}{label(i)}
                  </span>
                ))}
                {da.map((a) => <span key={a.id} className="plan-chip act">{a.kind}</span>)}
              </div>
            )
          })}
        </div>
      </div>

      <div className="row wrap" style={{ ['--gap' as string]: '6px 12px' }}>
        {(['workout', 'cardio', 'video', 'document', 'checkin', 'message', 'form'] as const).map((k) => (
          <span key={k} className="row tiny mute" style={{ ['--gap' as string]: '5px' }}><span style={{ width: 9, height: 9, borderRadius: 3, background: TASK[k]!.color }} />{TASK[k]!.label}</span>
        ))}
        <span className="row tiny mute" style={{ ['--gap' as string]: '5px' }}><span style={{ width: 9, height: 9, borderRadius: 3, background: DONE }} />Completada</span>
        <span className="row tiny mute" style={{ ['--gap' as string]: '5px' }}><span style={{ width: 9, height: 9, borderRadius: 3, background: '#DCFCE7', border: '1px solid #86EFAC' }} />Actividad del cliente</span>
      </div>

      {day && <DaySheet athleteId={athleteId} date={day.date} startTask={day.task} items={items.filter((i) => i.date === day.date)} acts={acts.filter((a) => a.date === day.date)} label={label}
        onClose={() => setDay(null)} onChange={load} />}

      {ghost && createPortal(
        <span className="plan-chip plan-ghost" style={{ left: ghost.x, top: ghost.y, background: chipColor(ghost.item) }}>{label(ghost.item)}</span>, document.body)}

      {moveAsk && createPortal(
        <div className="modal-back" style={{ alignItems: 'center' }} onClick={() => setMoveAsk(null)}>
          <div className="modal pop stack" role="dialog" aria-label="Mover o duplicar" onClick={(e) => e.stopPropagation()} style={{ borderRadius: 24, margin: 16, width: 'calc(100% - 32px)', maxWidth: 380, ['--gap' as string]: '14px' }}>
            <div className="stack" style={{ ['--gap' as string]: '4px' }}>
              <h2 className="display" style={{ fontSize: 20 }}>¿Mover o duplicar?</h2>
              <span className="small mute">{label(moveAsk.item)} → {niceDate(moveAsk.to)}</span>
            </div>
            <div className="grid" style={{ ['--cols' as string]: 2, gap: 8 }}>
              <button className="btn" style={{ height: 50 }} onClick={() => moveTo('move')}>Mover</button>
              <button className="btn ghost" style={{ height: 50 }} onClick={() => moveTo('copy')}>Duplicar</button>
            </div>
            <button className="small mute" onClick={() => setMoveAsk(null)}>Cancelar</button>
          </div>
        </div>, document.body)}
    </div>
  )
}

function DaySheet({ athleteId, date, startTask, items, acts, label, onClose, onChange }: {
  athleteId: string; date: string; startTask?: string; items: Item[]; acts: Act[]; label: (i: Item) => string; onClose: () => void; onChange: () => void
}) {
  const [view, setView] = useState<'list' | 'add' | string>(startTask ?? (items.length || acts.length ? 'list' : 'add'))
  const task = items.find((i) => i.id === view)
  const back = items.length || acts.length ? () => setView('list') : null

  return createPortal(
    <div className="modal-back" onClick={onClose}>
      <div className="modal sheet stack" role="dialog" aria-label={niceDate(date)} onClick={(e) => e.stopPropagation()} style={{ ['--gap' as string]: '14px', maxWidth: 620 }}>
        <div className="row between" style={{ ['--gap' as string]: '10px' }}>
          {view !== 'list' && back && <button className="avatar press" style={{ width: 36, height: 36, background: 'var(--line-2)', color: 'var(--ink)', flexShrink: 0 }} onClick={back} aria-label="Volver"><Icon name="back" size={18} /></button>}
          <div className="stack grow" style={{ ['--gap' as string]: '2px', minWidth: 0 }}>
            <span className="tiny mute">{view === 'add' ? 'Añadir tarea' : task ? TASK[task.kind]?.label : 'Tareas del día'}</span>
            <h2 className="display" style={{ fontSize: 20 }}>{niceDate(date)}</h2>
          </div>
          {view === 'list' && <button className="btn sm" onClick={() => setView('add')}><Icon name="plus" size={16} /> Añadir</button>}
          {task?.kind === 'workout' && task.workout_id && !task.done_at && <Link to={`/entrenador/entrenamientos?editar=${task.workout_id}`} className="btn sm ghost" style={{ textDecoration: 'none' }}>Editar entrenamiento</Link>}
          <button className="avatar press" style={{ width: 36, height: 36, background: 'var(--line-2)', color: 'var(--ink)', flexShrink: 0 }} onClick={onClose} aria-label="Cerrar"><Icon name="x" size={18} /></button>
        </div>

        {view === 'list' && (
          <div key="list" className="stack enter" style={{ ['--gap' as string]: '10px' }}>
            {items.map((i) => (
              <button key={i.id} className="task-card press" onClick={() => setView(i.id)}>
                <span className="avatar" style={{ width: 44, height: 44, borderRadius: 14, background: chipColor(i), color: '#fff', flexShrink: 0 }}>
                  <Icon name={isDone(i) ? 'check' : TASK[i.kind]?.icon ?? 'check'} size={20} stroke={isDone(i) ? 2.6 : 2} />
                </span>
                <span className="stack grow" style={{ ['--gap' as string]: '2px', minWidth: 0, textAlign: 'left' }}>
                  <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label(i)}</span>
                  <span className="small mute">{TASK[i.kind]?.label}{i.kind === 'message' ? (i.done_at ? ' · enviado' : ' · se enviará este día') : i.done_at ? ' · completado' : ''}</span>
                </span>
                <Icon name="next" size={18} />
              </button>
            ))}
            {acts.map((a) => (
              <div key={a.id} className="task-card">
                <span className="avatar" style={{ width: 44, height: 44, borderRadius: 14, background: '#DCFCE7', color: '#16A34A', flexShrink: 0 }}><Icon name="flame" size={20} /></span>
                <span className="stack grow" style={{ ['--gap' as string]: '2px' }}><span style={{ fontWeight: 600 }}>{a.kind} · {a.duration_min} min</span><span className="small mute">Actividad registrada por el cliente</span></span>
              </div>
            ))}
          </div>
        )}
        {view === 'add' && <div key="add" className="enter"><AddPanel athleteId={athleteId} date={date} onAdded={() => { onChange(); setView('list') }} /></div>}
        {task && <div key={task.id} className="enter"><TaskDetail item={task} label={label} onChange={onChange} onDeleted={() => { onChange(); back ? setView('list') : onClose() }} /></div>}
      </div>
    </div>,
    document.body,
  )
}

/** Detalle de una tarea: según el tipo, vista y edición. */
function TaskDetail({ item, label, onChange, onDeleted }: { item: Item; label: (i: Item) => string; onChange: () => void; onDeleted: () => void }) {
  const toast = useToast()
  const [ask, setAsk] = useState(false)
  async function remove() { await must(supabase.from('calendar_items').delete().eq('id', item.id)); toast('Tarea eliminada'); onDeleted() }
  return (
    <div className="stack" style={{ ['--gap' as string]: '14px' }}>
      {item.kind === 'workout' && (item.done_at ? <DoneWorkout item={item} /> : <WorkoutQuick item={item} />)}
      {item.kind !== 'workout' && <TaskEdit item={item} label={label} onChange={onChange} />}
      {!(item.kind === 'message' && item.done_at) && (ask
        ? <div className="stack pop" style={{ ['--gap' as string]: '8px' }}>
            {item.kind === 'workout' && item.done_at && <span className="small" style={{ color: '#B91C1C', textAlign: 'center' }}>También se borrarán los pesos, series y notas que se registraron en este entreno, y dejarán de contar para el historial y los récords.</span>}
            <div className="row" style={{ ['--gap' as string]: '8px' }}>
              <button className="btn grow" style={{ background: '#DC2626' }} onClick={remove}>Sí, eliminar</button>
              <button className="btn ghost grow" onClick={() => setAsk(false)}>Cancelar</button>
            </div>
          </div>
        : <button className="row small" style={{ color: '#DC2626', fontWeight: 600, alignSelf: 'center', ['--gap' as string]: '6px' }} onClick={() => setAsk(true)}><Icon name="trash" size={16} /> Eliminar tarea de este día</button>)}
    </div>
  )
}

type QuickLine = WorkoutExercise & { exercises?: { name: string } }

/** Entreno pendiente: vistazo y edición rápida de la plantilla. */
function WorkoutQuick({ item }: { item: Item }) {
  const toast = useToast()
  const [lines, setLines] = useState<QuickLine[] | null>(null)
  const [dirty, setDirty] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    supabase.from('workout_exercises').select('*, exercises(name)').eq('workout_id', item.workout_id!).order('position')
      .then(({ data }) => setLines((data ?? []) as QuickLine[]))
  }, [item.workout_id])
  const upd = (id: string, patch: Partial<QuickLine>) => { setLines((l) => l!.map((x) => (x.id === id ? { ...x, ...patch } : x))); setDirty((d) => new Set(d).add(id)) }
  async function save() {
    setBusy(true)
    try {
      for (const l of lines!.filter((x) => dirty.has(x.id))) {
        await must(supabase.from('workout_exercises').update({ sets: Number(l.sets) || 1, reps: l.reps || null, rir: l.rir || null, rest_seconds: l.rest_seconds ? Number(l.rest_seconds) : null, notes: l.notes || null }).eq('id', l.id))
      }
      setDirty(new Set()); toast('Entrenamiento actualizado')
    } catch (e) { toast((e as Error).message) } finally { setBusy(false) }
  }
  const [edit, setEdit] = useState(false)
  if (!lines) return <span className="small mute">Cargando…</span>
  if (!lines.length) return <span className="small mute">Este entrenamiento aún no tiene ejercicios. Pulsa "Editar entrenamiento".</span>
  const totalSets = lines.reduce((a, l) => a + (Number(l.sets) || 0), 0)
  return (
    <div className="stack" style={{ ['--gap' as string]: '12px' }}>
      <div className="wk-hero">
        <div className="stack grow" style={{ ['--gap' as string]: '4px', minWidth: 0 }}>
          <span className="tiny" style={{ opacity: .8 }}>Entrenamiento pendiente</span>
          <strong style={{ fontSize: 19, lineHeight: 1.2 }}>{item.workouts?.name}</strong>
        </div>
        <div className="wk-stats"><span><b>{lines.length}</b>ejercicios</span><span><b>{totalSets}</b>series</span></div>
      </div>
      <div className="row between">
        <span className="small mute">De un vistazo</span>
        <button className="btn sm ghost" onClick={() => setEdit(!edit)} aria-pressed={edit}><Icon name="edit" size={15} /> {edit ? 'Terminar edición' : 'Edición rápida'}</button>
      </div>
      {lines.map((l, n) => (
        <section key={l.id} className="ex-card">
          <div className="row" style={{ ['--gap' as string]: '12px', alignItems: 'flex-start' }}>
            <span className="ex-num">{n + 1}</span>
            <div className="stack grow" style={{ ['--gap' as string]: '8px', minWidth: 0 }}>
              <strong style={{ fontSize: 15 }}>{l.exercises?.name}</strong>
              {edit ? (
                <div className="grid" style={{ ['--cols' as string]: 4, gap: 6 }}>
                  {([['sets', 'Series'], ['reps', 'Reps'], ['rir', 'RIR'], ['rest_seconds', 'Desc. s']] as const).map(([k, t]) => (
                    <label key={k} className="stack" style={{ ['--gap' as string]: '3px' }}>
                      <span className="tiny mute">{t}</span>
                      <input className="input" inputMode={k === 'reps' || k === 'rir' ? 'text' : 'numeric'} value={String(l[k] ?? '')} onChange={(e) => upd(l.id, { [k]: e.target.value } as Partial<QuickLine>)} style={{ height: 38, textAlign: 'center', padding: 0 }} />
                    </label>
                  ))}
                </div>
              ) : (
                <div className="row wrap" style={{ ['--gap' as string]: '6px' }}>
                  <span className="stat-pill strong">{l.sets} × {l.reps || '—'}</span>
                  {l.rir && <span className="stat-pill">RIR {l.rir}</span>}
                  {l.rest_seconds ? <span className="stat-pill">{l.rest_seconds >= 60 && l.rest_seconds % 60 === 0 ? `${l.rest_seconds / 60} min` : `${l.rest_seconds} s`} descanso</span> : null}
                </div>
              )}
              {edit
                ? <input className="input" placeholder="Nota para el cliente (opcional)" value={l.notes ?? ''} onChange={(e) => upd(l.id, { notes: e.target.value })} aria-label="Nota del ejercicio" style={{ fontSize: 14 }} />
                : l.notes ? <details className="ex-notes"><summary>Notas</summary><p>{l.notes}</p></details> : null}
            </div>
          </div>
        </section>
      ))}
      {dirty.size > 0 && (
        <div className="stack pop" style={{ ['--gap' as string]: '6px' }}>
          <button className="btn block" style={{ height: 50 }} onClick={save} disabled={busy}>{busy ? 'Guardando…' : 'Guardar cambios'}</button>
          <span className="tiny mute" style={{ textAlign: 'center' }}>Los cambios se aplican a este entrenamiento en todos los días y clientes que lo tengan.</span>
        </div>
      )}
    </div>
  )
}

type DoneSet = { id: string; exercise_id: string; set_number: number; weight: number | null; reps: number | null; rir: number | null; notes: string | null; exercises: { name: string } }

/** Entreno completado: como lo rellenó el cliente, con opción de corregir series y dejar notas. */
function DoneWorkout({ item }: { item: Item }) {
  const toast = useToast()
  const { profile } = useSession()
  const [log, setLog] = useState<{ id: string; performed_at: string; rating: number | null } | null | 'none'>(null)
  const [sets, setSets] = useState<DoneSet[]>([])
  const [corr, setCorr] = useState<{ id: string; exercise_id: string | null; body: string }[]>([])
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [dirty, setDirty] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [edit, setEdit] = useState(false)
  const [plan, setPlan] = useState<{ exercise_id: string; sets: number; reps: string | null; exercises: { name: string } }[]>([])
  const load = useCallback(async () => {
    if (item.workout_id) supabase.from('workout_exercises').select('exercise_id, sets, reps, exercises(name)').eq('workout_id', item.workout_id).order('position').then(({ data }) => setPlan((data ?? []) as never))
    const { data: l } = await supabase.from('workout_logs').select('id, performed_at, rating').eq('calendar_item_id', item.id).order('performed_at', { ascending: false }).limit(1).maybeSingle()
    if (!l) { setLog('none'); return }
    setLog(l)
    const [{ data: s }, { data: c }] = await Promise.all([
      supabase.from('set_logs').select('*, exercises!set_logs_exercise_id_fkey(name)').eq('log_id', l.id).order('set_number'),
      supabase.from('corrections').select('id, exercise_id, body').eq('log_id', l.id).order('created_at'),
    ])
    setSets((s ?? []) as DoneSet[]); setCorr(c ?? [])
  }, [item.id])
  useEffect(() => { load() }, [load])

  if (!log) return <span className="small mute">Cargando…</span>
  if (log === 'none') return <span className="small mute">Está marcado como hecho, pero el cliente no registró series.</span>
  const byEx = new Map<string, DoneSet[]>()
  sets.forEach((x) => byEx.set(x.exercise_id, [...(byEx.get(x.exercise_id) ?? []), x]))
  const upd = (id: string, k: 'weight' | 'reps' | 'rir', v: string) => {
    setSets((l) => l.map((x) => (x.id === id ? { ...x, [k]: v === '' ? null : Number(v.replace(',', '.')) } : x))); setDirty((d) => new Set(d).add(id))
  }
  async function save() {
    setBusy(true)
    try {
      for (const x of sets.filter((y) => dirty.has(y.id))) await must(supabase.from('set_logs').update({ weight: x.weight, reps: x.reps, rir: x.rir }).eq('id', x.id))
      const rows = Object.entries(notes).filter(([, v]) => v.trim()).map(([ex, v]) => ({ log_id: (log as { id: string }).id, exercise_id: ex, coach_id: profile!.id, body: v.trim() }))
      if (rows.length) await must(supabase.from('corrections').insert(rows))
      setDirty(new Set()); setNotes({}); toast(rows.length ? 'Guardado. El cliente verá tus notas.' : 'Cambios guardados'); load()
    } catch (e) { toast((e as Error).message) } finally { setBusy(false) }
  }
  // Ejercicios en el orden del plan; los que no registró salen como "No completado"
  const order = [...plan.map((p) => p.exercise_id), ...[...byEx.keys()].filter((k) => !plan.some((p) => p.exercise_id === k))]
  const vol = sets.reduce((a, x) => a + (x.weight ?? 0) * (x.reps ?? 0), 0)
  const doneSets = sets.filter((x) => x.weight != null || x.reps != null).length
  const fmt = (v: number | null) => (v == null ? '—' : String(v).replace('.', ','))
  return (
    <div className="stack" style={{ ['--gap' as string]: '12px' }}>
      <div className="wk-hero done">
        <div className="stack grow" style={{ ['--gap' as string]: '4px', minWidth: 0 }}>
          <span className="tiny row" style={{ opacity: .9, ['--gap' as string]: '5px' }}><Icon name="check" size={13} stroke={3} /> Completado</span>
          <strong style={{ fontSize: 19, lineHeight: 1.2 }}>{item.workouts?.name}</strong>
        </div>
        <div className="wk-stats">
          <span><b>{doneSets}</b>series</span>
          <span><b>{vol >= 1000 ? `${(vol / 1000).toFixed(1).replace('.', ',')} t` : `${Math.round(vol)} kg`}</b>volumen</span>
          {log.rating != null && <span><b>{log.rating}/10</b>dureza</span>}
        </div>
      </div>
      <div className="row between">
        <span className="small mute">Lo que registró el cliente</span>
        <button className="btn sm ghost" onClick={() => setEdit(!edit)} aria-pressed={edit}><Icon name="edit" size={15} /> {edit ? 'Terminar edición' : 'Corregir datos'}</button>
      </div>
      {order.map((ex, n) => {
        const list = byEx.get(ex) ?? []
        const name = list[0]?.exercises.name ?? plan.find((p) => p.exercise_id === ex)?.exercises.name ?? 'Ejercicio'
        const planned = plan.find((p) => p.exercise_id === ex)?.sets ?? list.length
        const got = list.filter((x) => x.weight != null || x.reps != null).length
        const st = got === 0 ? ['No completado', '#FEE2E2', '#B91C1C'] : got < planned ? ['Parcial', '#FEF3C7', '#B45309'] : ['Completado', '#DCFCE7', '#15803D']
        const myNotes = corr.filter((c) => c.exercise_id === ex)
        const nNotes = (list[0]?.notes ? 1 : 0) + myNotes.length
        return (
          <section key={ex} className="ex-card">
            <div className="row" style={{ ['--gap' as string]: '12px', alignItems: 'flex-start' }}>
              <span className="ex-num" style={{ background: st[1], color: st[2] }}>{n + 1}</span>
              <div className="stack grow" style={{ ['--gap' as string]: '8px', minWidth: 0 }}>
                <div className="row between" style={{ ['--gap' as string]: '8px', alignItems: 'flex-start' }}>
                  <strong style={{ fontSize: 15 }}>{name}</strong>
                  <span className="pill" style={{ background: st[1], color: st[2], fontWeight: 700, flexShrink: 0, fontSize: 11 }}>{st[0]}</span>
                </div>
                {list.length > 0 && (edit ? (
                  <div className="stack" style={{ ['--gap' as string]: '6px' }}>
                    <div className="grid tiny mute" style={{ gridTemplateColumns: '28px repeat(3, minmax(0,1fr))', gap: 6 }}><span /><span>Kg</span><span>Reps</span><span>RIR</span></div>
                    {list.map((x) => (
                      <div key={x.id} className="grid" style={{ gridTemplateColumns: '28px repeat(3, minmax(0,1fr))', gap: 6, alignItems: 'center' }}>
                        <span className="small mute" style={{ textAlign: 'center', fontWeight: 600 }}>{x.set_number}</span>
                        {(['weight', 'reps', 'rir'] as const).map((k) => (
                          <input key={k} className="input" inputMode="decimal" aria-label={`${k === 'weight' ? 'Kilos' : k === 'reps' ? 'Repeticiones' : 'RIR'} serie ${x.set_number}`}
                            value={x[k] == null ? '' : String(x[k]).replace('.', ',')} onChange={(e) => upd(x.id, k, e.target.value)}
                            style={{ height: 36, textAlign: 'center', padding: 0, background: dirty.has(x.id) ? '#FFFBEB' : undefined }} />
                        ))}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="set-list">
                    {list.map((x) => (
                      <div key={x.id} className="set-row">
                        <span className="set-n">{x.set_number}</span>
                        <span className="set-main">{fmt(x.weight)} <small>kg</small> × {fmt(x.reps)}</span>
                        {x.rir != null && <span className="set-rir">RIR {fmt(x.rir)}</span>}
                      </div>
                    ))}
                  </div>
                ))}
                {(list.length > 0 || nNotes > 0) && <details className="ex-notes">
                  <summary>Notas{nNotes ? ` (${nNotes})` : ''}</summary>
                  {list[0]?.notes && <p><span className="mute">Cliente:</span> {list[0].notes}</p>}
                  {myNotes.map((c) => <p key={c.id} style={{ color: 'var(--blue-deep)' }}><span className="mute">Tú:</span> {c.body}</p>)}
                  {list.length > 0 && <input className="input" placeholder="Añadir nota para el cliente" value={notes[ex] ?? ''} onChange={(e) => setNotes({ ...notes, [ex]: e.target.value })} aria-label="Nota para el cliente" style={{ fontSize: 14, marginTop: 6 }} />}
                </details>}
              </div>
            </div>
          </section>
        )
      })}
      {(dirty.size > 0 || Object.values(notes).some((v) => v.trim())) && <button className="btn block pop" style={{ height: 50 }} onClick={save} disabled={busy}>{busy ? 'Guardando…' : 'Guardar cambios'}</button>}
      <Link to={`/entrenador/correcciones?log=${log.id}`} className="small" style={{ color: 'var(--blue)', fontWeight: 600, alignSelf: 'center' }}>Ver vídeos y correcciones de este entreno</Link>
    </div>
  )
}

/** Otras tareas: ver y cambiar su contenido. */
function TaskEdit({ item, label, onChange }: { item: Item; label: (i: Item) => string; onChange: () => void }) {
  const toast = useToast()
  const [title, setTitle] = useState(item.title ?? '')
  const [details, setDetails] = useState(item.details ?? '')
  const [busy, setBusy] = useState(false)
  const locked = item.kind === 'message' && !!item.done_at
  const changed = title !== (item.title ?? '') || details !== (item.details ?? '')
  async function save() {
    setBusy(true)
    try { await must(supabase.from('calendar_items').update({ title: title.trim() || null, details: details.trim() || null }).eq('id', item.id)); toast('Tarea actualizada'); onChange() }
    catch (e) { toast((e as Error).message) } finally { setBusy(false) }
  }
  const qs = (item.details ?? '').split('\n').filter(Boolean)
  return (
    <div className="stack" style={{ ['--gap' as string]: '12px' }}>
      <div className="row" style={{ ['--gap' as string]: '12px' }}>
        <span className="avatar" style={{ width: 48, height: 48, borderRadius: 15, background: chipColor(item), color: '#fff', flexShrink: 0 }}><Icon name={TASK[item.kind]?.icon ?? 'check'} size={22} /></span>
        <span className="stack" style={{ ['--gap' as string]: '2px' }}>
          <strong style={{ fontSize: 17 }}>{label(item)}</strong>
          <span className="small mute">{TASK[item.kind]?.label}{item.kind === 'message' ? (item.done_at ? ' · enviado' : ' · se enviará este día') : item.done_at ? ' · completado' : ' · pendiente'}</span>
        </span>
      </div>
      {(item.kind === 'video' || item.kind === 'document') && <span className="small mute">El cliente lo abre desde su agenda. Para cambiar el archivo, elimina esta tarea y añade otra.</span>}
      {(item.kind === 'checkin' || item.kind === 'cardio' || item.kind === 'form' || item.kind === 'task') && (
        <div className="field"><label>{item.kind === 'form' ? 'Nombre del formulario' : item.kind === 'cardio' ? 'Cardio' : 'Texto de la tarea'}</label>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
      )}
      {(item.kind === 'message' || item.kind === 'cardio' || (item.kind === 'form' && !item.done_at)) && (
        <div className="field"><label>{item.kind === 'message' ? 'Mensaje' : item.kind === 'form' ? 'Preguntas (una por línea)' : 'Indicaciones'}</label>
          <textarea className="input" rows={item.kind === 'cardio' ? 2 : 4} value={details} disabled={locked} onChange={(e) => setDetails(e.target.value)} /></div>
      )}
      {item.kind === 'form' && item.done_at && (
        <div className="stack" style={{ ['--gap' as string]: '10px' }}>
          <span className="small" style={{ fontWeight: 600 }}>Respuestas del cliente</span>
          {qs.map((q, n) => (
            <div key={n} className="stack" style={{ ['--gap' as string]: '3px', background: 'var(--bg)', borderRadius: 14, padding: '10px 12px' }}>
              <span className="tiny mute">{q}</span><span className="small">{item.response?.[String(n)] || '—'}</span>
            </div>
          ))}
        </div>
      )}
      {changed && !locked && <button className="btn block pop" style={{ height: 50 }} onClick={save} disabled={busy}>{busy ? 'Guardando…' : 'Guardar cambios'}</button>}
    </div>
  )
}

function AddPanel({ athleteId, date, onAdded }: { athleteId: string; date: string; onAdded: () => void }) {
  const toast = useToast()
  const { rows: workouts } = useList<Workout>('workouts', 'id,name', 'name')
  const { rows: programs } = useList<{ id: string; name: string; weeks: number }>('programs', 'id,name,weeks', 'name')
  const { rows: resources } = useList<{ id: string; title: string; kind: string }>('resources', 'id,title,kind', 'title')
  const [open, setOpen] = useState<AddKind | null>(null)
  const [repeat, setRepeat] = useState(1)
  const [f, setF] = useState({ workout: '', resource: '', program: '', title: '', text: '' })
  const [cardio, setCardio] = useState({ mode: 'Pasos', amount: '10000' })
  const [busy, setBusy] = useState(false)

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
      setOpen(null); setF({ workout: '', resource: '', program: '', title: '', text: '' }); setRepeat(1); onAdded()
    } catch (e) {
      const m = (e as Error).message
      toast(m.includes('calendar_items_kind_check') || m.includes('column') ? 'Falta actualizar la base de datos para este tipo de tarea.' : m)
    } finally { setBusy(false) }
  }

  const vids = (resources ?? []).filter((r) => r.kind === 'video'), docs = (resources ?? []).filter((r) => r.kind !== 'video')

  return (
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
                    <FormTemplates title={f.title} text={f.text} onPick={(t) => setF({ ...f, title: t.name, text: t.questions })} />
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
  )
}

/** Plantillas de formulario: las de serie (revisión semanal y mensual) y las que guarda Alberto. */
const BUILTIN_FORMS = [
  { id: 'semanal', name: 'Revisión semanal', questions: ['¿Cómo valoras esta semana del 1 al 10?', '¿Cuántos entrenos has hecho de los que tenías?', '¿Cómo has dormido? (horas y calidad)', '¿Qué tal la energía y el estrés?', '¿Has tenido alguna molestia o dolor?', '¿Cómo ha ido la alimentación?', '¿Algo más que quieras contarme?'].join('\n') },
  { id: 'mensual', name: 'Revisión mensual', questions: ['¿Cómo valoras este mes del 1 al 10?', '¿Qué es lo que mejor te ha ido?', '¿Qué es lo que más te ha costado?', '¿Notas cambios en tu cuerpo, tu fuerza o tu energía?', '¿Te ves más cerca de tu objetivo? ¿Quieres cambiarlo?', '¿Cambiarías algo del plan? (días, horarios, ejercicios)', '¿En qué puedo ayudarte más el mes que viene?'].join('\n') },
]

function FormTemplates({ title, text, onPick }: { title: string; text: string; onPick: (t: { name: string; questions: string }) => void }) {
  const toast = useToast()
  const { profile } = useSession()
  const { rows, reload } = useList<{ id: string; name: string; questions: string }>('form_templates', 'id,name,questions', 'name')
  const all = [...BUILTIN_FORMS, ...(rows ?? [])]
  const clean = text.split('\n').map((x) => x.trim()).filter(Boolean).join('\n')
  const known = all.some((t) => t.questions === clean)
  async function saveTpl() {
    const name = title.trim() || prompt('Nombre de la plantilla')?.trim()
    if (!name) return
    const { error } = await supabase.from('form_templates').insert({ coach_id: profile!.id, name, questions: clean })
    if (error) return toast(error.message.includes('form_templates') ? 'Falta actualizar la base de datos para guardar plantillas.' : error.message)
    toast('Plantilla guardada'); reload()
  }
  async function remove(id: string) {
    await supabase.from('form_templates').delete().eq('id', id); reload()
  }
  return (
    <div className="stack" style={{ ['--gap' as string]: '6px' }}>
      <span className="tiny mute">Plantillas</span>
      <div className="row wrap" style={{ ['--gap' as string]: '6px' }}>
        {all.map((t) => (
          <span key={t.id} className="row" style={{ ['--gap' as string]: '0px' }}>
            <button className="chip" style={{ height: 32, fontSize: 13 }} aria-pressed={clean === t.questions} onClick={() => onPick(t)}>{t.name}</button>
            {!BUILTIN_FORMS.includes(t as typeof BUILTIN_FORMS[number]) && <button className="press" aria-label={`Borrar plantilla ${t.name}`} style={{ color: 'var(--mute)', padding: '0 4px', display: 'inline-flex' }} onClick={() => remove(t.id)}><Icon name="x" size={13} /></button>}
          </span>
        ))}
      </div>
      {clean && !known && <button className="small" style={{ color: 'var(--blue)', fontWeight: 600, alignSelf: 'flex-start' }} onClick={saveTpl}>Guardar estas preguntas como plantilla</button>}
    </div>
  )
}
