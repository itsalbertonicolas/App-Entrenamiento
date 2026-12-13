import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { must, supabase, type CalendarItem, type WorkoutExercise } from '../lib/supabase'
import { useSession } from '../lib/session'
import { youtubeId } from '../lib/format'
import { Timer, type TimerHandle } from './Timer'
import { Icon } from '../ui/Icon'
import { Loading } from '../ui/bits'
import { useToast } from '../ui/Toast'

type SetRow = { weight: string; reps: string; rir: string; done: boolean }

export default function WorkoutSession() {
  const { itemId } = useParams()
  const { profile } = useSession()
  const nav = useNavigate()
  const toast = useToast()
  const timer = useRef<TimerHandle>(null)
  const [item, setItem] = useState<CalendarItem | null>(null)
  const [exs, setExs] = useState<WorkoutExercise[] | null>(null)
  const [rows, setRows] = useState<Record<string, SetRow[]>>({})
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [video, setVideo] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const draftKey = 'entreno-' + itemId

  useEffect(() => {
    (async () => {
      const it = await must(supabase.from('calendar_items').select('*, workouts(id,name,notes)').eq('id', itemId!).single())
      setItem(it as CalendarItem)
      if (it.done_at) {
        const { data: log } = await supabase.from('workout_logs').select('id').eq('calendar_item_id', itemId!).order('performed_at', { ascending: false }).limit(1).maybeSingle()
        if (log) { nav('/registro/' + log.id, { replace: true }); return }
      }
      const list = await must(supabase.from('workout_exercises').select('*, exercises(*)').eq('workout_id', it.workout_id!).order('position'))
      setExs(list as WorkoutExercise[])
      const saved = localStorage.getItem(draftKey)
      if (saved) { const s = JSON.parse(saved); setRows(s.rows); setNotes(s.notes); return }
      setRows(Object.fromEntries((list as WorkoutExercise[]).map((e) => [e.id, Array.from({ length: e.sets }, () => ({ weight: '', reps: '', rir: '', done: false }))])))
    })().catch((e) => toast(e.message))
  }, [itemId, nav, toast, draftKey])

  // Guarda el progreso en el móvil por si se cierra la app a mitad.
  useEffect(() => { if (exs) localStorage.setItem(draftKey, JSON.stringify({ rows, notes })) }, [rows, notes, exs, draftKey])

  if (!item || !exs) return <div className="overlay"><Loading /></div>

  const all = Object.values(rows).flat()
  const done = all.filter((r) => r.done).length

  function upd(exId: string, i: number, patch: Partial<SetRow>) {
    setRows((r) => ({ ...r, [exId]: r[exId]!.map((s, j) => (j === i ? { ...s, ...patch } : s)) }))
  }

  async function finish() {
    if (!profile || !item) return
    setSaving(true)
    try {
      const log = await must(supabase.from('workout_logs').insert({ athlete_id: profile.id, workout_id: item.workout_id, calendar_item_id: item.id }).select('id').single())
      const sets = exs!.flatMap((e) => (rows[e.id] ?? []).map((s, i) => ({
        log_id: log.id, exercise_id: e.exercise_id, set_number: i + 1,
        weight: s.weight ? Number(s.weight.replace(',', '.')) : null, reps: s.reps ? Number(s.reps) : null, rir: s.rir ? Number(s.rir.replace(',', '.')) : null,
        notes: i === 0 ? notes[e.id] || null : null,
      })).filter((s) => s.weight != null || s.reps != null || s.notes))
      if (sets.length) await must(supabase.from('set_logs').insert(sets))
      await must(supabase.from('calendar_items').update({ done_at: new Date().toISOString() }).eq('id', item.id))
      localStorage.removeItem(draftKey)
      toast('Entreno guardado. ¡Buen trabajo! Abajo puedes añadir vídeos.')
      nav('/registro/' + log.id, { replace: true })
    } catch (e) { toast((e as Error).message) } finally { setSaving(false) }
  }

  return (
    <div className="overlay sheet">
      <div className="overlay-inner">
        <div style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--bg)', padding: '16px 20px 10px' }} className="stack">
          <div className="row between">
            <button className="mute" onClick={() => nav(-1)}>Cerrar</button>
            <span className="small mute">{done} de {all.length} series</span>
          </div>
          <h1 className="display" style={{ fontSize: 26 }}>{item.workouts?.name ?? 'Entrenamiento'}</h1>
          <div className="bar-track" style={{ flex: 'none' }}><div className="bar-fill" style={{ width: `${all.length ? (done / all.length) * 100 : 0}%`, background: 'var(--blue)' }} /></div>
        </div>
        <div className="stack" style={{ padding: '6px 20px 40px', ['--gap' as string]: '14px' }}>
          {item.workouts?.notes && <div className="card small" style={{ background: 'var(--blue-soft)', color: 'var(--blue-deep)' }}>{item.workouts.notes}</div>}
          <Timer ref={timer} />
          {exs.map((e) => {
            const yt = youtubeId(e.exercises?.video_url ?? null)
            return (
              <section key={e.id} className="card stack enter" style={{ padding: 16, borderRadius: 24 }}>
                <div className="row">
                  <button className="avatar press" style={{ width: 52, height: 52, borderRadius: 16, background: yt ? 'var(--ink)' : 'var(--line-2)', color: yt ? '#fff' : 'var(--mute-2)' }}
                    onClick={() => yt && setVideo(video === e.id ? null : e.id)} aria-label="Ver vídeo" disabled={!yt}><Icon name="play" fill size={20} /></button>
                  <div className="stack grow" style={{ ['--gap' as string]: '3px' }}>
                    <span style={{ fontWeight: 600 }}>{e.exercises?.name}</span>
                    <span className="small mute">{[`${e.sets} series`, e.reps && `${e.reps} reps`, e.rir && `RIR ${e.rir}`, e.rest_seconds && `${e.rest_seconds} s`].filter(Boolean).join(' · ')}</span>
                  </div>
                </div>
                {video === e.id && yt && (
                  <div className="pop" style={{ aspectRatio: '16/9', borderRadius: 16, overflow: 'hidden', background: '#000' }}>
                    <iframe title={e.exercises?.name} width="100%" height="100%" src={`https://www.youtube-nocookie.com/embed/${yt}?rel=0&playsinline=1`} allow="encrypted-media; picture-in-picture" allowFullScreen style={{ border: 0 }} />
                  </div>
                )}
                {(e.notes || e.exercises?.instructions) && <span className="small mute">{e.notes || e.exercises?.instructions}</span>}
                <div className="grid tiny mute" style={{ gridTemplateColumns: '34px repeat(3, minmax(0,1fr)) 40px', gap: 8 }}><span>Serie</span><span>Kg</span><span>Reps</span><span>RIR</span><span /></div>
                {(rows[e.id] ?? []).map((s, i) => (
                  <div key={i} className="grid" style={{ gridTemplateColumns: '34px repeat(3, minmax(0,1fr)) 40px', gap: 8, alignItems: 'center', borderRadius: 14, padding: 2, background: s.done ? '#EEF4FF' : 'transparent', transition: 'background .3s' }}>
                    <span style={{ fontWeight: 600, textAlign: 'center' }}>{i + 1}</span>
                    {(['weight', 'reps', 'rir'] as const).map((k) => (
                      <input key={k} className="input" aria-label={`${k === 'weight' ? 'Kilos' : k === 'reps' ? 'Repeticiones' : 'RIR'} serie ${i + 1}`} inputMode="decimal" placeholder={k === 'reps' ? e.reps ?? '—' : k === 'rir' ? e.rir ?? '—' : '—'}
                        value={s[k]} onChange={(ev) => upd(e.id, i, { [k]: ev.target.value })} style={{ height: 40, textAlign: 'center', padding: 0, borderRadius: 12 }} />
                    ))}
                    <button className="avatar press" aria-label={`Marcar serie ${i + 1}`} aria-pressed={s.done}
                      style={{ width: 40, height: 40, borderRadius: 12, background: s.done ? 'var(--blue)' : 'var(--line-2)', color: s.done ? '#fff' : 'var(--mute-2)', transition: 'background .25s' }}
                      onClick={() => { upd(e.id, i, { done: !s.done }); if (!s.done) timer.current?.startRest(e.rest_seconds ?? undefined) }}>
                      <Icon name="check" size={18} stroke={2.6} />
                    </button>
                  </div>
                ))}
                <textarea className="input" rows={2} placeholder="Notas (sensaciones, molestias…)" aria-label="Notas del ejercicio" value={notes[e.id] ?? ''}
                  onChange={(ev) => setNotes({ ...notes, [e.id]: ev.target.value })} style={{ fontSize: 13, background: '#F9FAFC' }} />
              </section>
            )
          })}
          <button className="btn block" style={{ height: 56, fontSize: 16, borderRadius: 18 }} onClick={finish} disabled={saving}>{saving ? 'Guardando…' : 'Terminar entrenamiento'}</button>
        </div>
      </div>
    </div>
  )
}
