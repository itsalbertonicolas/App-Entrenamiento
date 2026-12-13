import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { must, supabase } from '../lib/supabase'
import { longDate, num } from '../lib/format'
import { Loading } from '../ui/bits'

type SetLog = { id: string; exercise_id: string; set_number: number; weight: number | null; reps: number | null; rir: number | null; notes: string | null; exercises: { name: string } }
type Corr = { id: string; exercise_id: string; body: string; created_at: string; seen_at: string | null }

/** Entreno ya registrado, con las correcciones del entrenador. */
export default function LogView() {
  const { logId } = useParams()
  const nav = useNavigate()
  const [log, setLog] = useState<{ performed_at: string; workouts: { name: string } | null } | null>(null)
  const [sets, setSets] = useState<SetLog[]>([])
  const [corr, setCorr] = useState<Corr[]>([])

  useEffect(() => {
    (async () => {
      setLog(await must(supabase.from('workout_logs').select('performed_at, workouts(name)').eq('id', logId!).single()) as never)
      setSets(await must(supabase.from('set_logs').select('*, exercises(name)').eq('log_id', logId!).order('set_number')) as SetLog[])
      const c = await must(supabase.from('corrections').select('*').eq('log_id', logId!)) as Corr[]
      setCorr(c)
      const unseen = c.filter((x) => !x.seen_at).map((x) => x.id)
      if (unseen.length) await supabase.from('corrections').update({ seen_at: new Date().toISOString() }).in('id', unseen)
    })()
  }, [logId])

  if (!log) return <div className="overlay"><Loading /></div>
  const byEx = new Map<string, SetLog[]>()
  sets.forEach((s) => byEx.set(s.exercise_id, [...(byEx.get(s.exercise_id) ?? []), s]))

  return (
    <div className="overlay sheet">
      <div className="overlay-inner page stack" style={{ ['--gap' as string]: '14px' }}>
        <button className="mute" style={{ alignSelf: 'flex-start' }} onClick={() => nav(-1)}>Cerrar</button>
        <h1 className="display h1">{log.workouts?.name ?? 'Entrenamiento'}</h1>
        <span className="small mute" style={{ textTransform: 'capitalize' }}>{longDate(log.performed_at)}</span>
        {[...byEx.entries()].map(([exId, list]) => {
          const c = corr.filter((x) => x.exercise_id === exId)
          return (
            <section key={exId} className="card stack enter">
              <span style={{ fontWeight: 600 }}>{list[0]!.exercises.name}</span>
              {c.map((x) => <div key={x.id} className="small pop" style={{ background: 'var(--blue-soft)', color: 'var(--blue-deep)', borderRadius: 14, padding: '10px 12px', lineHeight: 1.4 }}><strong>Corrección:</strong> {x.body}</div>)}
              <div className="row wrap" style={{ ['--gap' as string]: '6px' }}>
                {list.map((s) => <span key={s.id} className="small" style={{ background: 'var(--bg)', borderRadius: 10, padding: '7px 10px' }}>{num(s.weight)} kg × {s.reps ?? '—'}{s.rir != null ? ` · RIR ${num(s.rir)}` : ''}</span>)}
              </div>
              {list[0]!.notes && <span className="small mute">Tu nota: “{list[0]!.notes}”</span>}
            </section>
          )
        })}
      </div>
    </div>
  )
}
