import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate, useParams } from 'react-router-dom'
import { must, supabase, type CalendarItem, type Exercise, type WorkoutExercise } from '../lib/supabase'
import { useSession } from '../lib/session'
import { PrBurst } from '../shared/PrBurst'
import { unlockAudio, loadCustomSound } from '../lib/sfx'
import { signedUrl } from '../lib/supabase'
import { Timer, type TimerHandle } from './Timer'
import { Icon } from '../ui/Icon'
import { Loading } from '../ui/bits'
import { useToast } from '../ui/Toast'
import { bestSet, better, fmtSet, hardColor, useExerciseHistory, type Session, type SetVal } from '../lib/training'
import { shortDate } from '../lib/format'
import { ExerciseThumb, ExerciseVideo } from '../shared/ExerciseVideo'
import { GROUP_COLORS, groupInfo, groupName } from '../lib/blocks'
import { cacheWorkout, cachedHistory, cachedWorkout, isNetErr, queueFinish } from '../lib/offline'
import { TrendChart } from '../ui/TrendChart'

type SetRow = { weight: string; reps: string; rir: string; done: boolean }

export default function WorkoutSession() {
  const { itemId } = useParams()
  const { profile } = useSession()
  const nav = useNavigate()
  const toast = useToast()
  const timer = useRef<TimerHandle>(null)
  const [item, setItem] = useState<CalendarItem | null>(null)
  const [exs, setExs] = useState<WorkoutExercise[] | null>(null)
  const [alts, setAlts] = useState<Exercise[]>([])
  const [swaps, setSwaps] = useState<Record<string, string>>({})
  const [altFor, setAltFor] = useState<WorkoutExercise | null>(null)
  const [offline, setOffline] = useState(false)
  const [rows, setRows] = useState<Record<string, SetRow[]>>({})
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [video, setVideo] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [rateOpen, setRateOpen] = useState(false)
  const [leaveAsk, setLeaveAsk] = useState(false)
  const [rating, setRating] = useState<number | null>(null)
  const [hist, setHist] = useState<{ name: string; sessions: Session[] } | null>(null)
  const [prs, setPrs] = useState<{ logId: string; list: { name: string; now: SetVal; before: SetVal }[] } | null>(null)
  const liveHistory = useExerciseHistory(profile?.id, [...new Set([...(exs ?? []).map((e) => e.exercise_id), ...alts.map((a) => a.id)])])
  const history = liveHistory.size || !profile ? liveHistory : cachedHistory(profile.id)
  const draftKey = 'entreno-' + itemId
  const mySound = profile?.notif_prefs?.sonido_record
  useEffect(() => { void loadCustomSound(typeof mySound === 'string' ? mySound : null, signedUrl) }, [mySound])

  useEffect(() => {
    const start = (list: WorkoutExercise[]) => {
      const saved = localStorage.getItem(draftKey)
      if (saved) { const s = JSON.parse(saved); setRows(s.rows); setNotes(s.notes); setSwaps(s.swaps ?? {}); return }
      setRows(Object.fromEntries(list.map((e) => [e.id, Array.from({ length: e.sets }, () => ({ weight: '', reps: '', rir: '', done: false }))])))
    }
    let usedCache = false
    const loadCache = () => {
      const c = cachedWorkout(itemId!)
      if (!c || usedCache) return !!c && usedCache
      usedCache = true
      setOffline(true); setItem(c.item); setExs(c.exs); setAlts(c.alts); start(c.exs)
      return true
    }
    // Sin cobertura (o muy poca): se abre al momento el entreno guardado en el móvil
    if (!navigator.onLine && loadCache()) return
    const slow = setTimeout(loadCache, 4000)
    ;(async () => {
      const it = await must(supabase.from('calendar_items').select('*, workouts(id,name,notes)').eq('id', itemId!).single())
      if (usedCache) return
      setItem(it as CalendarItem)
      if (it.done_at) {
        const { data: log } = await supabase.from('workout_logs').select('id').eq('calendar_item_id', itemId!).order('performed_at', { ascending: false }).limit(1).maybeSingle()
        if (log) { nav('/registro/' + log.id, { replace: true }); return }
      }
      const list = await must(supabase.from('workout_exercises').select('*, exercises(*)').eq('workout_id', it.workout_id!).order('position')) as WorkoutExercise[]
      const altIds = [...new Set(list.flatMap((e) => e.exercises?.alternatives ?? []))]
      const altList = altIds.length ? ((await supabase.from('exercises').select('*').in('id', altIds)).data ?? []) as Exercise[] : []
      clearTimeout(slow)
      cacheWorkout(itemId!, { item: it as CalendarItem, exs: list, alts: altList })
      if (usedCache) return
      setExs(list); setAlts(altList)
      start(list)
    })().catch((e) => {
      clearTimeout(slow)
      // Sin conexión: se usa el entreno guardado en el móvil
      if (isNetErr(e) && loadCache()) return
      if (!usedCache) toast(isNetErr(e) ? 'Sin conexión y este entreno no estaba guardado en el móvil. Ábrelo una vez con cobertura.' : e.message)
    })
    return () => clearTimeout(slow)
  }, [itemId, nav, toast, draftKey])

  // Guarda el progreso en el móvil por si se cierra la app a mitad.
  useEffect(() => { if (exs) localStorage.setItem(draftKey, JSON.stringify({ rows, notes, swaps })) }, [rows, notes, swaps, exs, draftKey])

  if (!item || !exs) return <div className="overlay"><Loading /></div>

  const all = Object.values(rows).flat()
  const done = all.filter((r) => r.done).length

  const last = (exId: string) => history.get(exId)?.[0]

  function upd(exId: string, i: number, patch: Partial<SetRow>) {
    setRows((r) => ({ ...r, [exId]: r[exId]!.map((s, j) => (j === i ? { ...s, ...patch } : s)) }))
  }

  /** Ejercicio que se hace de verdad: el planificado o la alternativa elegida. */
  const exOf = (e: WorkoutExercise): Exercise | undefined => (swaps[e.id] ? alts.find((a) => a.id === swaps[e.id]) : e.exercises)
  const exIdOf = (e: WorkoutExercise) => swaps[e.id] ?? e.exercise_id

  async function finish() {
    if (!profile || !item) return
    unlockAudio() // el sonido del récord necesita este toque en iPhone
    setSaving(true)
    const performedAt = new Date().toISOString()
    const sets = exs!.flatMap((e) => (rows[e.id] ?? []).map((s, i) => ({
      exercise_id: exIdOf(e), set_number: i + 1,
      ...toVal(s),
      notes: i === 0 ? notes[e.id] || null : null,
      ...(swaps[e.id] ? { swapped_from: e.exercise_id } : {}),
    })).filter((s) => s.weight != null || s.reps != null || s.notes))
    // ¿Algún récord personal?
    const list = exs!.flatMap((e) => {
      const now = bestSet((rows[e.id] ?? []).map(toVal))
      const before = bestSet((history.get(exIdOf(e)) ?? []).flatMap((x) => x.sets))
      if (!now || !before) return []
      // Récord: siempre si sube el peso; si el entrenador lo marca, también al subir repeticiones
      const morePeso = now.weight != null && now.weight > (before.weight ?? 0)
      const isPr = morePeso || (!!exOf(e)?.pr_reps && better(now, before))
      return isPr ? [{ name: exOf(e)?.name ?? 'Ejercicio', now, before }] : []
    })
    const saveOffline = () => {
      queueFinish({ athleteId: profile.id, itemId: item.id, workoutId: item.workout_id, rating, performedAt, sets })
      localStorage.removeItem(draftKey)
      setRateOpen(false)
      toast('Sin conexión: el entreno se ha guardado en el móvil y se enviará solo cuando vuelvas a tener cobertura.')
      nav('/', { replace: true })
    }
    if (!navigator.onLine) { setSaving(false); saveOffline(); return }
    try {
      const log = await must(supabase.from('workout_logs').insert({ athlete_id: profile.id, workout_id: item.workout_id, calendar_item_id: item.id, rating, performed_at: performedAt }).select('id').single())
      if (sets.length) {
        const r = await supabase.from('set_logs').insert(sets.map((x) => ({ ...x, log_id: log.id })))
        if (r.error && /swapped_from/.test(r.error.message)) await must(supabase.from('set_logs').insert(sets.map(({ swapped_from: _s, ...x }) => ({ ...x, log_id: log.id }))))
        else if (r.error) throw new Error(r.error.message)
      }
      await must(supabase.from('calendar_items').update({ done_at: performedAt }).eq('id', item.id))
      localStorage.removeItem(draftKey)
      setRateOpen(false)
      if (list.length) { setPrs({ logId: log.id, list }); return }
      toast('Entreno guardado. ¡Buen trabajo! Abajo puedes añadir vídeos.')
      nav('/registro/' + log.id, { replace: true })
    } catch (e) {
      if (isNetErr(e)) saveOffline()
      else toast((e as Error).message)
    } finally { setSaving(false) }
  }

  return (
    <div className="overlay sheet">
      <div className="overlay-inner">
        <div style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--bg)', padding: '16px 20px 10px' }} className="stack">
          <div className="row between">
            <button className="back-link press" onClick={() => {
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
          {offline && <div className="card small" style={{ background: 'var(--warn-soft)', color: 'var(--warn-deep)' }}>Sin conexión. Puedes entrenar igual: al terminar se guarda en el móvil y se envía solo cuando vuelvas a tener cobertura.</div>}
          {exs.map((e, idx) => {
            const ex = exOf(e)
            const g = groupInfo(exs, idx)
            const altList = (e.exercises?.alternatives ?? []).map((id) => alts.find((a) => a.id === id)).filter(Boolean) as Exercise[]
            return (
              <div key={e.id} className="stack" style={{ ['--gap' as string]: '8px' }}>
              {e.block && e.block !== exs[idx - 1]?.block && <h2 className="h2" style={{ paddingTop: idx ? 10 : 0 }}>{e.block}</h2>}
              {g.label && g.first && <span className="small" style={{ color: GROUP_COLORS[g.label], fontWeight: 700 }}>{groupName(g.label, g.size)} · {g.size >= 3 ? 'haz una vuelta completa y descansa' : 'haz los dos seguidos y descansa'}</span>}
              <section className="card stack enter" style={{ padding: 16, borderRadius: 24, ...(g.label ? { borderLeft: `4px solid ${GROUP_COLORS[g.label]}` } : {}) }}>
                <div className="row">
                  <ExerciseThumb ex={ex} open={video === e.id} onClick={() => setVideo(video === e.id ? null : e.id)} />
                  <div className="stack grow" style={{ ['--gap' as string]: '3px', minWidth: 0 }}>
                    <span style={{ fontWeight: 600 }}>{g.label && <span style={{ color: GROUP_COLORS[g.label] }}>{g.label}{exs.slice(0, idx + 1).filter((x, j) => x.group_label === g.label && groupInfo(exs, j).label).length} · </span>}{ex?.name}</span>
                    {swaps[e.id] && <span className="tiny" style={{ color: 'var(--blue)', fontWeight: 600 }}>En lugar de {e.exercises?.name}</span>}
                    <span className="small mute">{[`${e.sets} series`, e.reps && `${e.reps} reps`, e.rir && `RIR ${e.rir}`, e.rest_seconds && (!g.label || g.last) && `${e.rest_seconds} s`].filter(Boolean).join(' · ')}</span>
                  </div>
                  {altList.length > 0 && <button className="btn sm ghost" style={{ flexShrink: 0 }} onClick={() => setAltFor(e)} aria-label="Máquina ocupada: ver alternativas">Ocupada?</button>}
                </div>
                {video === e.id && ex && <ExerciseVideo ex={ex} />}
                {(e.notes || ex?.instructions) && <span className="small mute">{e.notes || ex?.instructions}</span>}
                {(() => {
                  const ses = history.get(exIdOf(e)) ?? []
                  const lb = ses[0] && bestSet(ses[0].sets)
                  const rec = bestSet(ses.flatMap((x) => x.sets))
                  if (!lb) return null
                  return (
                    <button className="row press" onClick={() => setHist({ name: ex?.name ?? 'Ejercicio', sessions: ses })}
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
                      <input key={k} className="input" aria-label={`${k === 'weight' ? 'Kilos' : k === 'reps' ? 'Repeticiones' : 'RIR'} serie ${i + 1}`} inputMode="decimal" placeholder={k === 'reps' ? e.reps ?? '—' : k === 'rir' ? e.rir ?? '—' : last(exIdOf(e))?.sets[i]?.weight != null ? String(last(exIdOf(e))!.sets[i]!.weight).replace('.', ',') : '—'}
                        value={s[k]} onChange={(ev) => upd(e.id, i, { [k]: ev.target.value })} style={{ height: 40, textAlign: 'center', padding: 0, borderRadius: 12 }} />
                    ))}
                    <button className="avatar press" aria-label={`Marcar serie ${i + 1}`} aria-pressed={s.done}
                      style={{ width: 40, height: 40, borderRadius: 12, background: s.done ? 'var(--blue)' : 'var(--line-2)', color: s.done ? '#fff' : 'var(--mute-2)', transition: 'background .25s' }}
                      onClick={() => {
                        upd(e.id, i, { done: !s.done })
                        // En superseries y circuitos se descansa al acabar la vuelta (el último ejercicio del grupo)
                        if (!s.done && g.last) timer.current?.startRest((g.label ? exs.slice(0, idx + 1).reverse().find((x) => x.group_label === g.label)?.rest_seconds : e.rest_seconds) ?? undefined)
                      }}>
                      <Icon name="check" size={18} stroke={2.6} />
                    </button>
                  </div>
                ))}
                <textarea className="input" rows={2} placeholder="Notas (sensaciones, molestias…)" aria-label="Notas del ejercicio" value={notes[e.id] ?? ''}
                  onChange={(ev) => setNotes({ ...notes, [e.id]: ev.target.value })} style={{ fontSize: 13, background: '#F9FAFC' }} />
              </section>
              </div>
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

      {altFor && createPortal(
        <div className="modal-back" onClick={() => setAltFor(null)}>
          <div className="modal sheet stack" role="dialog" aria-label="Alternativas" onClick={(ev) => ev.stopPropagation()} style={{ ['--gap' as string]: '12px' }}>
            <div className="stack" style={{ ['--gap' as string]: '2px' }}>
              <h2 className="display" style={{ fontSize: 20 }}>¿Máquina ocupada?</h2>
              <span className="small mute">Alternativas que ha elegido Alberto para {altFor.exercises?.name}. Las series y repeticiones son las mismas.</span>
            </div>
            {swaps[altFor.id] && <button className="list-row press" style={{ width: '100%', textAlign: 'left' }} onClick={() => { const n = { ...swaps }; delete n[altFor.id]; setSwaps(n); setAltFor(null) }}>
              <span className="grow"><strong style={{ fontSize: 14 }}>{altFor.exercises?.name}</strong><br /><span className="small mute">Volver al ejercicio original</span></span><Icon name="reset" size={18} /></button>}
            {(altFor.exercises?.alternatives ?? []).map((id) => alts.find((a) => a.id === id)).filter(Boolean).map((a) => (
              <button key={a!.id} className="list-row press" style={{ width: '100%', textAlign: 'left' }} aria-pressed={swaps[altFor.id] === a!.id} onClick={() => { setSwaps({ ...swaps, [altFor.id]: a!.id }); setAltFor(null); toast(`Cambiado a ${a!.name}`) }}>
                <span className="grow"><strong style={{ fontSize: 14 }}>{a!.name}</strong>{a!.equipment && <><br /><span className="small mute">{a!.equipment}</span></>}</span>
                {swaps[altFor.id] === a!.id ? <Icon name="check" size={18} /> : <Icon name="next" size={18} />}
              </button>
            ))}
          </div>
        </div>, document.body)}

      {hist && createPortal(
        <div className="modal-back" onClick={() => setHist(null)}>
          <div className="modal sheet stack" role="dialog" aria-label={`Historial de ${hist.name}`} onClick={(ev) => ev.stopPropagation()} style={{ ['--gap' as string]: '14px' }}>
            <div className="row between">
              <h2 className="display" style={{ fontSize: 20 }}>{hist.name}</h2>
              <button className="avatar press" style={{ width: 36, height: 36, background: 'var(--line-2)', color: 'var(--ink)' }} onClick={() => setHist(null)} aria-label="Cerrar"><Icon name="x" size={18} /></button>
            </div>
            {hist.sessions.filter((x) => bestSet(x.sets)?.weight != null).length >= 2 && (
              <div className="stack" style={{ ['--gap' as string]: '2px' }}>
                <span className="tiny mute">Peso máximo por sesión</span>
                <TrendChart points={hist.sessions.map((x) => ({ date: x.date, v: bestSet(x.sets)?.weight ?? NaN })).filter((x) => !isNaN(x.v)).reverse()} unit="kg" fmt={(v) => `${String(v).replace('.', ',')} kg`} />
              </div>
            )}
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

      {prs && <PrBurst list={prs.list} athlete={profile?.full_name} onDone={() => nav('/registro/' + prs.logId, { replace: true })} />}
    </div>
  )
}

const toVal = (s: SetRow): SetVal => ({
  weight: s.weight ? Number(s.weight.replace(',', '.')) : null, reps: s.reps ? Number(s.reps) : null, rir: s.rir ? Number(s.rir.replace(',', '.')) : null,
})

