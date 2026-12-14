import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate, useParams } from 'react-router-dom'
import { must, supabase, type CalendarItem, type WorkoutExercise } from '../lib/supabase'
import { useSession } from '../lib/session'
import { youtubeId } from '../lib/format'
import { Timer, type TimerHandle } from './Timer'
import { Icon } from '../ui/Icon'
import { Loading } from '../ui/bits'
import { useToast } from '../ui/Toast'
import { bestSet, better, fmtSet, hardColor, useExerciseHistory, type Session, type SetVal } from '../lib/training'
import { shortDate } from '../lib/format'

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
  const [rateOpen, setRateOpen] = useState(false)
  const [leaveAsk, setLeaveAsk] = useState(false)
  const [rating, setRating] = useState<number | null>(null)
  const [hist, setHist] = useState<{ name: string; sessions: Session[] } | null>(null)
  const [prs, setPrs] = useState<{ logId: string; list: { name: string; now: SetVal; before: SetVal }[] } | null>(null)
  const history = useExerciseHistory(profile?.id, (exs ?? []).map((e) => e.exercise_id))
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

  const last = (exId: string) => history.get(exId)?.[0]

  function upd(exId: string, i: number, patch: Partial<SetRow>) {
    setRows((r) => ({ ...r, [exId]: r[exId]!.map((s, j) => (j === i ? { ...s, ...patch } : s)) }))
  }

  async function finish() {
    if (!profile || !item) return
    setSaving(true)
    try {
      const log = await must(supabase.from('workout_logs').insert({ athlete_id: profile.id, workout_id: item.workout_id, calendar_item_id: item.id, rating }).select('id').single())
      const sets = exs!.flatMap((e) => (rows[e.id] ?? []).map((s, i) => ({
        log_id: log.id, exercise_id: e.exercise_id, set_number: i + 1,
        ...toVal(s),
        notes: i === 0 ? notes[e.id] || null : null,
      })).filter((s) => s.weight != null || s.reps != null || s.notes))
      if (sets.length) await must(supabase.from('set_logs').insert(sets))
      await must(supabase.from('calendar_items').update({ done_at: new Date().toISOString() }).eq('id', item.id))
      localStorage.removeItem(draftKey)
      // ¿Algún récord personal?
      const list = exs!.flatMap((e) => {
        const now = bestSet((rows[e.id] ?? []).map(toVal))
        const before = bestSet((history.get(e.exercise_id) ?? []).flatMap((x) => x.sets))
        return now && before && now.weight != null && better(now, before) ? [{ name: e.exercises?.name ?? 'Ejercicio', now, before }] : []
      })
      setRateOpen(false)
      if (list.length) { setPrs({ logId: log.id, list }); return }
      toast('Entreno guardado. ¡Buen trabajo! Abajo puedes añadir vídeos.')
      nav('/registro/' + log.id, { replace: true })
    } catch (e) { toast((e as Error).message) } finally { setSaving(false) }
  }

  return (
    <div className="overlay sheet">
      <div className="overlay-inner">
        <div style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--bg)', padding: '16px 20px 10px' }} className="stack">
          <div className="row between">
            <button className="mute" onClick={() => {
              const typed = all.some((r) => r.done || r.weight || r.reps || r.rir) || Object.values(notes).some((n) => n.trim())
              if (typed) setLeaveAsk(true); else nav(-1)
            }}>Cerrar</button>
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
                  <button className="avatar press" style={{ width: yt ? 76 : 52, height: 52, flexShrink: 0, borderRadius: 14, background: yt ? `#111 url(https://i.ytimg.com/vi/${yt}/mqdefault.jpg) center/cover` : 'var(--line-2)', color: yt ? '#fff' : 'var(--mute-2)', position: 'relative', overflow: 'hidden', boxShadow: yt ? 'inset 0 0 0 100px rgba(0,0,0,.28)' : 'none' }}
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
                {(() => {
                  const ses = history.get(e.exercise_id) ?? []
                  const lb = ses[0] && bestSet(ses[0].sets)
                  const rec = bestSet(ses.flatMap((x) => x.sets))
                  if (!lb) return null
                  return (
                    <button className="row press" onClick={() => setHist({ name: e.exercises?.name ?? 'Ejercicio', sessions: ses })}
                      style={{ background: 'var(--blue-soft)', color: 'var(--blue-deep)', borderRadius: 14, padding: '9px 12px', textAlign: 'left', ['--gap' as string]: '10px' }}>
                      <Icon name="history" size={18} />
                      <span className="stack grow" style={{ ['--gap' as string]: '2px' }}>
                        <span className="small" style={{ fontWeight: 600 }}>Última vez: {fmtSet(lb)}</span>
                        {rec && <span className="tiny" style={{ opacity: .8 }}>Tu récord: {fmtSet({ ...rec, rir: null })}</span>}
                      </span>
                      <span className="tiny" style={{ fontWeight: 600 }}>Historial</span>
                    </button>
                  )
                })()}
                <div className="grid tiny mute" style={{ gridTemplateColumns: '34px repeat(3, minmax(0,1fr)) 40px', gap: 8 }}><span>Serie</span><span>Kg</span><span>Reps</span><span>RIR</span><span /></div>
                {(rows[e.id] ?? []).map((s, i) => (
                  <div key={i} className="grid" style={{ gridTemplateColumns: '34px repeat(3, minmax(0,1fr)) 40px', gap: 8, alignItems: 'center', borderRadius: 14, padding: 2, background: s.done ? '#EEF4FF' : 'transparent', transition: 'background .3s' }}>
                    <span style={{ fontWeight: 600, textAlign: 'center' }}>{i + 1}</span>
                    {(['weight', 'reps', 'rir'] as const).map((k) => (
                      <input key={k} className="input" aria-label={`${k === 'weight' ? 'Kilos' : k === 'reps' ? 'Repeticiones' : 'RIR'} serie ${i + 1}`} inputMode="decimal" placeholder={k === 'reps' ? e.reps ?? '—' : k === 'rir' ? e.rir ?? '—' : last(e.exercise_id)?.sets[i]?.weight != null ? String(last(e.exercise_id)!.sets[i]!.weight).replace('.', ',') : '—'}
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
          <button className="btn block" style={{ height: 56, fontSize: 16, borderRadius: 18 }} onClick={() => setRateOpen(true)} disabled={saving}>Terminar entrenamiento</button>
        </div>
      </div>

      {rateOpen && createPortal(
        <div className="modal-back" onClick={() => !saving && setRateOpen(false)}>
          <div className="modal sheet stack" role="dialog" aria-label="Valora el entreno" onClick={(ev) => ev.stopPropagation()} style={{ ['--gap' as string]: '18px' }}>
            <div className="stack" style={{ ['--gap' as string]: '4px' }}>
              <h2 className="display" style={{ fontSize: 22 }}>¿Cómo de duro ha sido?</h2>
              <span className="small mute">1 = muy fácil · 10 = no podía más</span>
            </div>
            <div className="grid" style={{ ['--cols' as string]: 10, gap: 4 }}>
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => {
                const on = rating === n, c = hardColor(n)
                return (
                  <button key={n} className="press" aria-pressed={on} aria-label={`${n} de 10`} onClick={() => setRating(on ? null : n)}
                    style={{ height: 44, borderRadius: 12, fontWeight: 700, fontSize: 15, color: on ? '#fff' : c, background: on ? c : `color-mix(in srgb, ${c} 14%, white)`, border: `1.5px solid ${on ? c : 'transparent'}`, transform: on ? 'scale(1.08)' : 'none', transition: 'all .2s var(--ease)' }}>{n}</button>
                )
              })}
            </div>
            <button className="btn block" style={{ height: 54, fontSize: 16 }} onClick={finish} disabled={saving}>{saving ? 'Guardando…' : rating ? 'Guardar entreno' : 'Guardar sin valorar'}</button>
          </div>
        </div>, document.body)}

      {leaveAsk && createPortal(
        <div className="modal-back" style={{ alignItems: 'center' }} onClick={() => setLeaveAsk(false)}>
          <div className="modal pop stack" role="dialog" aria-label="Salir del entreno" onClick={(ev) => ev.stopPropagation()} style={{ borderRadius: 24, margin: 16, width: 'calc(100% - 32px)', textAlign: 'center', ['--gap' as string]: '12px' }}>
            <h2 className="display" style={{ fontSize: 21 }}>¿Salir sin guardar el entrenamiento?</h2>
            <p className="small mute">Tu entrenador no lo verá hasta que pulses «Terminar entrenamiento». Lo que has apuntado se queda en este móvil para cuando vuelvas.</p>
            <button className="btn block" style={{ height: 52 }} onClick={() => setLeaveAsk(false)}>Seguir entrenando</button>
            <button className="btn ghost block" style={{ height: 48, color: '#DC2626' }} onClick={() => { setLeaveAsk(false); nav(-1) }}>Salir</button>
          </div>
        </div>, document.body)}

      {hist && createPortal(
        <div className="modal-back" onClick={() => setHist(null)}>
          <div className="modal sheet stack" role="dialog" aria-label={`Historial de ${hist.name}`} onClick={(ev) => ev.stopPropagation()} style={{ ['--gap' as string]: '14px' }}>
            <div className="row between">
              <h2 className="display" style={{ fontSize: 20 }}>{hist.name}</h2>
              <button className="avatar press" style={{ width: 36, height: 36, background: 'var(--line-2)', color: 'var(--ink)' }} onClick={() => setHist(null)} aria-label="Cerrar"><Icon name="x" size={18} /></button>
            </div>
            {hist.sessions.slice(0, 12).map((ses) => (
              <div key={ses.logId} className="stack" style={{ ['--gap' as string]: '6px', paddingBottom: 10, borderBottom: '1px solid var(--line-2)' }}>
                <span className="small" style={{ fontWeight: 600 }}>{shortDate(ses.date)}</span>
                <div className="row wrap" style={{ ['--gap' as string]: '6px' }}>
                  {ses.sets.map((x, i) => <span key={i} className="small" style={{ background: 'var(--bg)', borderRadius: 10, padding: '6px 10px' }}>{fmtSet(x)}</span>)}
                </div>
              </div>
            ))}
          </div>
        </div>, document.body)}

      {prs && createPortal(
        <div className="modal-back" style={{ alignItems: 'center' }}>
          <div className="modal pop stack" role="dialog" aria-label="Nuevo récord" style={{ borderRadius: 26, margin: 16, width: 'calc(100% - 32px)', textAlign: 'center', alignItems: 'center', ['--gap' as string]: '14px', position: 'relative', overflow: 'hidden' }}>
            <Confetti />
            <span className="avatar pr-badge" style={{ width: 72, height: 72, background: 'linear-gradient(135deg,#FACC15,#F59E0B)', color: '#fff' }}><Icon name="trophy" size={34} stroke={2.2} /></span>
            <h2 className="display" style={{ fontSize: 24 }}>{prs.list.length === 1 ? '¡Nuevo récord!' : `¡${prs.list.length} récords nuevos!`}</h2>
            <div className="stack" style={{ width: '100%', ['--gap' as string]: '8px' }}>
              {prs.list.map((r) => (
                <div key={r.name} className="stack" style={{ background: 'var(--bg)', borderRadius: 14, padding: '10px 12px', ['--gap' as string]: '2px' }}>
                  <span style={{ fontWeight: 600 }}>{r.name}</span>
                  <span className="small">{fmtSet({ ...r.now, rir: null })} <span className="mute">· antes {fmtSet({ ...r.before, rir: null })}</span></span>
                </div>
              ))}
            </div>
            <button className="btn block" style={{ height: 52 }} onClick={() => nav('/registro/' + prs.logId, { replace: true })}>Ver mi entreno</button>
          </div>
        </div>, document.body)}
    </div>
  )
}

const toVal = (s: SetRow): SetVal => ({
  weight: s.weight ? Number(s.weight.replace(',', '.')) : null, reps: s.reps ? Number(s.reps) : null, rir: s.rir ? Number(s.rir.replace(',', '.')) : null,
})

function Confetti() {
  const colors = ['#3B82F6', '#22C55E', '#FACC15', '#EF4444', '#A855F7']
  return (
    <div aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}>
      {Array.from({ length: 36 }, (_, i) => (
        <span key={i} className="confetti" style={{ left: `${(i * 37) % 100}%`, background: colors[i % colors.length], animationDelay: `${(i % 9) * 0.08}s`, animationDuration: `${1.6 + (i % 5) * 0.25}s`, transform: `rotate(${i * 23}deg)` }} />
      ))}
    </div>
  )
}
