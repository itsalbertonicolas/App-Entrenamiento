import { useEffect, useState } from 'react'
import { must, supabase, type Workout } from '../lib/supabase'
import { useSession } from '../lib/session'
import { DAYS, addDays, iso, startOfWeek } from '../lib/format'
import { useClients, useList } from './data'
import { Icon } from '../ui/Icon'
import { Loading } from '../ui/bits'
import { useToast } from '../ui/Toast'

type Item = { kind: 'workout' | 'checkin' | 'task' | 'rest'; workout_id: string | null; title: string | null }
type Program = { id: string; name: string; weeks: number }
const TOOLS = [['workout', 'Entrenamiento', 'var(--blue)', '#fff'], ['checkin', 'Revisión', 'var(--ink)', '#fff'], ['task', 'Tarea', 'var(--blue-soft)', 'var(--blue-deep)'], ['rest', 'Descanso', 'var(--line-2)', '#3F4555']] as const

export default function Programs() {
  const { rows: programs, reload } = useList<Program>('programs', 'id,name,weeks', 'name')
  const [editing, setEditing] = useState<Program | 'new' | null>(null)
  if (!programs) return <Loading />
  if (editing) return <Builder program={editing === 'new' ? null : editing} onDone={() => { setEditing(null); reload() }} />
  return (
    <div className="stack enter" style={{ ['--gap' as string]: '18px' }}>
      <div className="row between"><h1 className="display h1">Programas</h1><button className="btn" onClick={() => setEditing('new')}><Icon name="plus" size={18} /> Nuevo</button></div>
      {programs.length === 0 && <div className="card empty">Crea tu primer programa: un calendario en blanco donde colocas entrenos, revisiones y tareas.</div>}
      <div className="auto-grid">
        {programs.map((p) => (
          <button key={p.id} className="card stack press" style={{ textAlign: 'left' }} onClick={() => setEditing(p)}>
            <strong>{p.name}</strong><span className="small mute">{p.weeks} semanas</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function Builder({ program, onDone }: { program: Program | null; onDone: () => void }) {
  const { profile } = useSession()
  const toast = useToast()
  const { rows: workouts } = useList<Workout>('workouts', 'id,name', 'name')
  const { clients } = useClients()
  const [name, setName] = useState(program?.name ?? '')
  const [weeks, setWeeks] = useState(program?.weeks ?? 4)
  const [cells, setCells] = useState<Record<string, Item>>({})
  const [tool, setTool] = useState<Item['kind']>('workout')
  const [wid, setWid] = useState('')
  const [title, setTitle] = useState('')
  const [assignTo, setAssignTo] = useState<string[]>([])
  const [start, setStart] = useState(iso(addDays(startOfWeek(), 7)))
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!program) return
    supabase.from('program_items').select('*').eq('program_id', program.id).then(({ data }) =>
      setCells(Object.fromEntries((data ?? []).map((i) => [`${i.week}-${i.day}`, { kind: i.kind, workout_id: i.workout_id, title: i.title }]))))
  }, [program])
  useEffect(() => { if (!wid && workouts?.length) setWid(workouts[0]!.id) }, [workouts, wid])

  function tap(key: string) {
    const c = { ...cells }
    const next: Item = { kind: tool, workout_id: tool === 'workout' ? wid || null : null, title: tool === 'workout' ? null : title || null }
    if (tool === 'workout' && !wid) return toast('Primero crea un entrenamiento en "Entrenamientos"')
    const same = c[key] && c[key].kind === next.kind && c[key].workout_id === next.workout_id
    if (same) delete c[key]; else c[key] = next
    setCells(c)
  }

  async function save() {
    if (!name.trim()) return toast('Ponle nombre al programa')
    setBusy(true)
    try {
      let id = program?.id
      if (id) await must(supabase.from('programs').update({ name, weeks }).eq('id', id))
      else id = (await must(supabase.from('programs').insert({ coach_id: profile!.id, name, weeks }).select('id').single())).id
      await must(supabase.from('program_items').delete().eq('program_id', id!))
      const rows = Object.entries(cells).map(([k, v]) => { const [w, d] = k.split('-').map(Number); return { program_id: id, week: w, day: d, ...v } }).filter((r) => r.week! <= weeks)
      if (rows.length) await must(supabase.from('program_items').insert(rows))
      for (const a of assignTo) {
        const { error } = await supabase.rpc('assign_program', { p_program: id, p_athlete: a, p_start: start })
        if (error) throw new Error(error.message)
      }
      toast(assignTo.length ? `Programa guardado y asignado a ${assignTo.length}` : 'Programa guardado')
      onDone()
    } catch (e) { toast((e as Error).message) } finally { setBusy(false) }
  }

  async function remove() {
    if (!program || !confirm('¿Borrar este programa? Lo ya asignado en las agendas se mantiene.')) return
    await must(supabase.from('programs').delete().eq('id', program.id)); onDone()
  }

  const label = (i: Item) => i.kind === 'workout' ? workouts?.find((w) => w.id === i.workout_id)?.name ?? 'Entreno' : i.title ?? TOOLS.find((t) => t[0] === i.kind)![1]
  return (
    <div className="stack enter" style={{ ['--gap' as string]: '16px' }}>
      <button className="small mute" style={{ alignSelf: 'flex-start' }} onClick={onDone}>‹ Programas</button>
      <h1 className="display h1">{program ? 'Editar programa' : 'Nuevo programa'}</h1>
      <div className="row wrap" style={{ alignItems: 'flex-end' }}>
        <div className="field grow" style={{ minWidth: 220 }}><label htmlFor="pg-n">Nombre</label><input id="pg-n" className="input" placeholder="Ej.: Fuerza 4 semanas" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field" style={{ width: 120 }}><label htmlFor="pg-w">Semanas</label><input id="pg-w" className="input" type="number" min={1} max={52} value={weeks} onChange={(e) => setWeeks(Math.max(1, Math.min(52, Number(e.target.value) || 1)))} /></div>
      </div>
      <div className="card stack">
        <span className="label">Elige qué colocar y pulsa los días (pulsa otra vez para quitarlo)</span>
        <div className="row wrap" style={{ ['--gap' as string]: '6px' }}>
          {TOOLS.map(([k, l, bg, fg]) => <button key={k} className="chip" aria-pressed={tool === k} onClick={() => setTool(k)} style={tool === k ? { background: bg, color: fg, borderColor: bg } : {}}>{l}</button>)}
        </div>
        {tool === 'workout'
          ? <select className="input" aria-label="Entrenamiento a colocar" value={wid} onChange={(e) => setWid(e.target.value)}>
              {(workouts ?? []).length === 0 && <option value="">No hay entrenamientos todavía</option>}
              {(workouts ?? []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
          : <input className="input" aria-label="Título" placeholder="Título (opcional), p. ej. Revisión quincenal" value={title} onChange={(e) => setTitle(e.target.value)} />}
      </div>
      <div className="card scroll-x" style={{ padding: 12 }}>
        <div className="grid" style={{ gridTemplateColumns: '44px repeat(7, minmax(84px, 1fr))', gap: 6, minWidth: 680 }}>
          <span />{DAYS.map((d) => <span key={d} className="small mute" style={{ textAlign: 'center', fontWeight: 600 }}>{d}</span>)}
          {Array.from({ length: weeks }, (_, w) => [
            <span key={'w' + w} className="small mute" style={{ alignSelf: 'center', fontWeight: 600 }}>S{w + 1}</span>,
            ...Array.from({ length: 7 }, (_, d) => {
              const key = `${w + 1}-${d + 1}`, it = cells[key], t = it && TOOLS.find((x) => x[0] === it.kind)!
              return (
                <button key={key} className="press" onClick={() => tap(key)} aria-label={`Semana ${w + 1}, ${DAYS[d]}`}
                  style={{ height: 60, borderRadius: 12, fontSize: 12, fontWeight: 600, padding: 4, background: t ? t[2] : '#F9FAFC', color: t ? t[3] : '#B5BBC8', border: t ? '0' : '1.5px dashed #E1E5EE', overflow: 'hidden' }}>
                  {it ? label(it) : '+'}
                </button>
              )
            }),
          ])}
        </div>
      </div>
      <div className="card stack">
        <span className="h2" style={{ fontSize: 15 }}>Asignar al guardar (opcional)</span>
        <div className="row wrap" style={{ ['--gap' as string]: '6px' }}>
          {(clients ?? []).filter((c) => c.status !== 'baja').map((c) => (
            <button key={c.id} className="chip" aria-pressed={assignTo.includes(c.id)} onClick={() => setAssignTo(assignTo.includes(c.id) ? assignTo.filter((x) => x !== c.id) : [...assignTo, c.id])}>
              {c.isMe ? 'Yo' : c.full_name}
            </button>
          ))}
        </div>
        {assignTo.length > 0 && <div className="field pop" style={{ maxWidth: 260 }}><label htmlFor="pg-s">Empieza el</label><input id="pg-s" type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)} /></div>}
      </div>
      <div className="row">
        {program && <button className="btn ghost" onClick={remove}><Icon name="trash" size={16} /> Borrar</button>}
        <span className="grow" />
        <button className="btn" onClick={save} disabled={busy}>{busy ? 'Guardando…' : assignTo.length ? 'Guardar y asignar' : 'Guardar'}</button>
      </div>
    </div>
  )
}
