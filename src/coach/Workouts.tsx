import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { must, supabase, type Exercise, type Workout } from '../lib/supabase'
import { useSession } from '../lib/session'
import { useList } from './data'
import { Icon } from '../ui/Icon'
import { Loading } from '../ui/bits'
import { useToast } from '../ui/Toast'
import { BLOCKS, GROUPS, GROUP_COLORS, groupName } from '../lib/blocks'

type Line = { exercise_id: string; sets: number; reps: string; rir: string; rest_seconds: number; notes: string; block: string; group_label: string }


/** Plantillas de entrenamiento (Día A, Día B…) hechas con ejercicios de la biblioteca. */
export default function Workouts() {
  const { rows, reload } = useList<Workout>('workouts', '*', 'name')
  const [editing, setEditing] = useState<Workout | 'new' | null>(null)
  // Abierto desde la planificación de un cliente (?editar=<id>): al terminar, vuelve allí
  const [params] = useSearchParams()
  const nav = useNavigate()
  const fromLink = params.get('editar')
  useEffect(() => { if (fromLink && rows) { const w = rows.find((x) => x.id === fromLink); if (w) setEditing(w) } }, [fromLink, rows])
  if (!rows) return <Loading />
  if (editing) return <Editor w={editing === 'new' ? null : editing} onDone={() => { setEditing(null); reload(); if (fromLink) nav(-1) }} />
  return (
    <div className="stack enter" style={{ ['--gap' as string]: '18px' }}>
      <div className="row between"><h1 className="display h1">Entrenamientos</h1><button className="btn" onClick={() => setEditing('new')}><Icon name="plus" size={18} /> Nuevo</button></div>
      {rows.length === 0 && <div className="card empty">Crea un entrenamiento (por ejemplo "Día A") con ejercicios de tu biblioteca. Luego lo colocas en un programa.</div>}
      <div className="auto-grid">
        {rows.map((w) => <button key={w.id} className="card stack press" style={{ textAlign: 'left' }} onClick={() => setEditing(w)}><strong>{w.name}</strong>{w.notes && <span className="small mute">{w.notes}</span>}</button>)}
      </div>
    </div>
  )
}

function Editor({ w, onDone }: { w: Workout | null; onDone: () => void }) {
  const { profile } = useSession()
  const toast = useToast()
  const { rows: exercises } = useList<Exercise>('exercises', 'id,name,muscle_group', 'name')
  const [name, setName] = useState(w?.name ?? '')
  const [notes, setNotes] = useState(w?.notes ?? '')
  const [lines, setLines] = useState<Line[]>([])
  const [pick, setPick] = useState('')

  useEffect(() => {
    if (w) supabase.from('workout_exercises').select('*').eq('workout_id', w.id).order('position').then(({ data }) =>
      setLines((data ?? []).map((d) => ({ exercise_id: d.exercise_id, sets: d.sets, reps: d.reps ?? '', rir: d.rir ?? '', rest_seconds: d.rest_seconds ?? 90, notes: d.notes ?? '', block: d.block ?? '', group_label: d.group_label ?? '' }))))
  }, [w])

  const upd = (i: number, p: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)))
  const move = (i: number, d: number) => { const c = [...lines]; const [x] = c.splice(i, 1); c.splice(i + d, 0, x!); setLines(c) }

  async function save() {
    if (!name.trim()) return toast('Ponle nombre')
    let id = w?.id
    if (id) await must(supabase.from('workouts').update({ name, notes: notes || null }).eq('id', id))
    else id = (await must(supabase.from('workouts').insert({ coach_id: profile!.id, name, notes: notes || null }).select('id').single())).id
    await must(supabase.from('workout_exercises').delete().eq('workout_id', id!))
    if (lines.length) {
      const rows = lines.map((l, i) => ({ ...l, workout_id: id, position: i, reps: l.reps || null, rir: l.rir || null, notes: l.notes || null, block: l.block || null, group_label: l.group_label || null }))
      const { error } = await supabase.from('workout_exercises').insert(rows)
      if (error && /block|group_label/.test(error.message)) {
        await must(supabase.from('workout_exercises').insert(rows.map(({ block: _b, group_label: _g, ...r }) => r)))
        toast('Guardado sin bloques ni superseries: falta actualizar la base de datos.'); onDone(); return
      }
      if (error) return toast(error.message)
    }
    toast('Entrenamiento guardado'); onDone()
  }
  async function remove() {
    if (!w) return
    const { error } = await supabase.from('workouts').delete().eq('id', w.id)
    if (error) return toast(error.message)
    onDone()
  }

  if (!exercises) return <Loading />
  const exName = (id: string) => exercises.find((e) => e.id === id)?.name ?? '—'
  return (
    <div className="stack enter" style={{ ['--gap' as string]: '16px', maxWidth: 820 }}>
      <button className="small mute" style={{ alignSelf: 'flex-start' }} onClick={onDone}>‹ Entrenamientos</button>
      <div className="field"><label htmlFor="w-n">Nombre</label><input id="w-n" className="input" placeholder="Ej.: Día A · Pierna" value={name} onChange={(e) => setName(e.target.value)} /></div>
      <div className="field"><label htmlFor="w-no">Indicaciones generales (opcional)</label><textarea id="w-no" className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
      {exercises.length === 0 ? <div className="card empty">Primero añade ejercicios en tu <Link to="/entrenador/ejercicios">biblioteca</Link>.</div> : (
        <div className="row">
          <select className="input grow" aria-label="Ejercicio" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Añadir ejercicio…</option>{exercises.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
          <button className="btn" disabled={!pick} onClick={() => { setLines([...lines, { exercise_id: pick, sets: 3, reps: '8-10', rir: '2', rest_seconds: 90, notes: '', block: lines.at(-1)?.block ?? '', group_label: '' }]); setPick('') }}>Añadir</button>
        </div>
      )}
      {lines.map((l, i) => {
        const g = l.group_label
        let a = i, b = i
        if (g) { while (a > 0 && lines[a - 1]!.group_label === g) a--; while (b < lines.length - 1 && lines[b + 1]!.group_label === g) b++ }
        const size = b - a + 1
        return (
        <div key={i} className="stack" style={{ ['--gap' as string]: '8px' }}>
        {l.block && l.block !== lines[i - 1]?.block && <span className="h2" style={{ fontSize: 15, paddingTop: 6 }}>{l.block}</span>}
        <section className="card stack pop" style={g ? { borderLeft: `4px solid ${GROUP_COLORS[g]}` } : undefined}>
          {g && i === a && <span className="tiny" style={{ color: GROUP_COLORS[g], fontWeight: 700 }}>{size >= 2 ? `${groupName(g, size)} · se hacen seguidos, descanso al final de la vuelta` : `Grupo ${g}: pon la misma letra al ejercicio siguiente para hacer una superserie`}</span>}
          <div className="row between"><strong>{i + 1}. {exName(l.exercise_id)}</strong>
            <span className="row" style={{ ['--gap' as string]: '4px' }}>
              <button className="btn sm ghost" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Subir">↑</button>
              <button className="btn sm ghost" disabled={i === lines.length - 1} onClick={() => move(i, 1)} aria-label="Bajar">↓</button>
              <button className="btn sm ghost" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label="Quitar"><Icon name="trash" size={14} /></button>
            </span></div>
          <div className="grid" style={{ ['--cols' as string]: 4 }}>
            <div className="field"><label>Series</label><input className="input" type="number" min={1} value={l.sets} onChange={(e) => upd(i, { sets: Math.max(1, Number(e.target.value) || 1) })} /></div>
            <div className="field"><label>Reps</label><input className="input" value={l.reps} onChange={(e) => upd(i, { reps: e.target.value })} /></div>
            <div className="field"><label>RIR</label><input className="input" value={l.rir} onChange={(e) => upd(i, { rir: e.target.value })} /></div>
            <div className="field"><label>Descanso (s)</label><input className="input" type="number" value={l.rest_seconds} onChange={(e) => upd(i, { rest_seconds: Number(e.target.value) || 0 })} /></div>
          </div>
          <input className="input" aria-label="Notas" placeholder="Notas para este ejercicio (tempo, técnica…)" value={l.notes} onChange={(e) => upd(i, { notes: e.target.value })} />
          <div className="grid">
            <div className="field"><label>Bloque</label>
              <select className="input" value={l.block} onChange={(e) => upd(i, { block: e.target.value })}>
                <option value="">Sin bloque</option>{[...new Set([...BLOCKS, ...lines.map((x) => x.block).filter(Boolean)])].map((b) => <option key={b} value={b}>{b}</option>)}
              </select></div>
            <div className="field"><label>Superserie / circuito</label>
              <select className="input" value={l.group_label} onChange={(e) => upd(i, { group_label: e.target.value })}>
                <option value="">No</option>{GROUPS.map((x) => <option key={x} value={x}>Grupo {x}</option>)}
              </select></div>
          </div>
        </section>
        </div>
      )})}
      <div className="row">{w && <button className="btn ghost" onClick={remove}><Icon name="trash" size={16} /> Borrar</button>}<span className="grow" /><button className="btn" onClick={save}>Guardar</button></div>
    </div>
  )
}
