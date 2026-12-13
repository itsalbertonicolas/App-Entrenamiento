import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { must, supabase } from '../lib/supabase'
import { useSession } from '../lib/session'
import { longDate, num, shortDate } from '../lib/format'
import { Loading } from '../ui/bits'
import { useToast } from '../ui/Toast'

type Log = { id: string; performed_at: string; athlete_id: string; profiles: { full_name: string }; workouts: { name: string } | null; corrections: { id: string }[] }
type SetLog = { id: string; exercise_id: string; set_number: number; weight: number | null; reps: number | null; rir: number | null; notes: string | null; exercises: { name: string; video_url: string | null } }
type Corr = { id: string; exercise_id: string; body: string; seen_at: string | null }

export default function Corrections() {
  const { profile } = useSession()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const [logs, setLogs] = useState<Log[] | null>(null)
  const [onlyPending, setOnlyPending] = useState(true)
  const sel = params.get('log')
  const [sets, setSets] = useState<SetLog[]>([])
  const [corr, setCorr] = useState<Corr[]>([])
  const [editing, setEditing] = useState<string | null>(null)
  const [text, setText] = useState('')

  const loadLogs = useCallback(async () => {
    const { data } = await supabase.from('workout_logs').select('id, performed_at, athlete_id, profiles(full_name), workouts(name), corrections(id)').order('performed_at', { ascending: false }).limit(60)
    setLogs((data ?? []) as never)
  }, [])
  useEffect(() => { loadLogs() }, [loadLogs])

  const loadLog = useCallback(async () => {
    if (!sel) return
    setSets(await must(supabase.from('set_logs').select('*, exercises(name, video_url)').eq('log_id', sel).order('set_number')) as SetLog[])
    setCorr(await must(supabase.from('corrections').select('*').eq('log_id', sel)) as Corr[])
  }, [sel])
  useEffect(() => { loadLog(); setEditing(null) }, [loadLog])

  async function save(exId: string) {
    if (!text.trim()) return toast('Escribe la corrección')
    await must(supabase.from('corrections').insert({ log_id: sel, exercise_id: exId, coach_id: profile!.id, body: text.trim() }))
    const who = logs?.find((l) => l.id === sel)?.profiles.full_name.split(' ')[0]
    toast(`Corrección guardada. ${who ?? 'El cliente'} recibirá una notificación.`)
    setEditing(null); setText(''); loadLog(); loadLogs()
  }

  if (!logs) return <Loading />
  const visible = logs.filter((l) => !onlyPending || !l.corrections.length || l.id === sel)
  const cur = logs.find((l) => l.id === sel)
  const byEx = new Map<string, SetLog[]>()
  sets.forEach((s) => byEx.set(s.exercise_id, [...(byEx.get(s.exercise_id) ?? []), s]))

  return (
    <div className="stack enter" style={{ ['--gap' as string]: '18px' }}>
      <div className="row between wrap">
        <h1 className="display h1">Correcciones</h1>
        <div className="seg"><button aria-pressed={onlyPending} onClick={() => setOnlyPending(true)}>Pendientes</button><button aria-pressed={!onlyPending} onClick={() => setOnlyPending(false)}>Todos</button></div>
      </div>
      <div className="row wrap" style={{ alignItems: 'flex-start', ['--gap' as string]: '18px' }}>
        <div className={`stack ${sel ? 'hide-mobile' : ''}`} style={{ flex: '1 1 260px', ['--gap' as string]: '8px' }}>
          {visible.length === 0 && <div className="card empty">Todo corregido. ¡Bien!</div>}
          {visible.map((l) => (
            <button key={l.id} className="stack press" onClick={() => setParams({ log: l.id })}
              style={{ textAlign: 'left', borderRadius: 16, padding: 14, ['--gap' as string]: '4px', background: l.id === sel ? 'var(--ink)' : '#fff', color: l.id === sel ? '#fff' : 'var(--ink)' }}>
              <span className="row between"><strong style={{ fontSize: 14 }}>{l.profiles.full_name}</strong><span className="tiny" style={{ fontWeight: 700 }}>{l.corrections.length ? 'Corregido' : 'Pendiente'}</span></span>
              <span className="small" style={{ opacity: .75 }}>{l.workouts?.name ?? 'Entrenamiento'} · {shortDate(l.performed_at)}</span>
            </button>
          ))}
        </div>
        {cur && (
          <div className="stack" style={{ flex: '3 1 420px', minWidth: 0, ['--gap' as string]: '12px' }} key={sel}>
            <button className="small mute hide-desktop" style={{ alignSelf: 'flex-start' }} onClick={() => setParams({})}>‹ Volver</button>
            <div className="stack" style={{ ['--gap' as string]: '2px' }}><strong style={{ fontSize: 18 }}>{cur.profiles.full_name} · {cur.workouts?.name ?? 'Entrenamiento'}</strong>
              <span className="small mute" style={{ textTransform: 'capitalize' }}>{longDate(cur.performed_at)}</span></div>
            {byEx.size === 0 && <div className="card empty small">Este entreno no tiene series registradas.</div>}
            {[...byEx.entries()].map(([exId, list]) => {
              const c = corr.filter((x) => x.exercise_id === exId)
              return (
                <section key={exId} className="card stack enter">
                  <div className="row between wrap">
                    <strong>{list[0]!.exercises.name}</strong>
                    {editing !== exId && <button className="btn sm dark" onClick={() => { setEditing(exId); setText('') }}>{c.length ? 'Añadir corrección' : 'Corregir'}</button>}
                  </div>
                  <div className="row wrap" style={{ ['--gap' as string]: '6px' }}>
                    {list.map((s) => <span key={s.id} className="small" style={{ background: 'var(--bg)', borderRadius: 10, padding: '8px 10px' }}>S{s.set_number}: {num(s.weight)} kg × {s.reps ?? '—'}{s.rir != null ? ` · RIR ${num(s.rir)}` : ''}</span>)}
                  </div>
                  {list[0]!.notes && <span className="small mute">Nota del cliente: “{list[0]!.notes}”</span>}
                  {c.map((x) => <span key={x.id} className="small" style={{ background: 'var(--blue-soft)', color: 'var(--blue-deep)', padding: '10px 12px', borderRadius: 12 }}>Tu corrección: {x.body} {x.seen_at && <em className="tiny">· vista</em>}</span>)}
                  {editing === exId && (
                    <div className="stack pop">
                      <label className="label" htmlFor={'c-' + exId}>Corrección para el cliente</label>
                      <textarea id={'c-' + exId} className="input" rows={3} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
                      <div className="row" style={{ justifyContent: 'flex-end' }}>
                        <button className="btn sm ghost" onClick={() => setEditing(null)}>Cancelar</button>
                        <button className="btn sm" onClick={() => save(exId)}>Guardar y notificar</button>
                      </div>
                    </div>
                  )}
                </section>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
