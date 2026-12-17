import { useEffect, useState } from 'react'
import { supabase, type CalendarItem } from './supabase'
import { addDays, iso, startOfWeek } from './format'

export type SetVal = { weight: number | null; reps: number | null; rir: number | null }
export type Session = { logId: string; date: string; sets: SetVal[] }
type Row = SetVal & { exercise_id: string; set_number: number; log_id: string; workout_logs: { performed_at: string }; exercises?: { name: string } }

/** Mejor serie: más peso; a igual peso, más repeticiones. */
export function bestSet(sets: SetVal[]): SetVal | null {
  let best: SetVal | null = null
  for (const s of sets) {
    if (s.weight == null && s.reps == null) continue
    if (!best || better(s, best)) best = s
  }
  return best
}
export function better(a: SetVal, b: SetVal) {
  const aw = a.weight ?? 0, bw = b.weight ?? 0
  return aw > bw || (aw === bw && (a.reps ?? 0) > (b.reps ?? 0))
}
export const fmtSet = (s: SetVal) =>
  [s.weight != null ? `${String(s.weight).replace('.', ',')} kg` : null, s.reps != null ? `${s.reps} reps` : null].filter(Boolean).join(' × ') + (s.rir != null ? ` · RIR ${String(s.rir).replace('.', ',')}` : '')

/** Historial de los ejercicios indicados (sesiones de más reciente a más antigua). */
export async function exerciseHistory(athleteId: string, exerciseIds: string[]) {
  const out = new Map<string, Session[]>()
  if (!exerciseIds.length) return out
  const { data } = await supabase.from('set_logs').select('exercise_id, set_number, weight, reps, rir, log_id, workout_logs!inner(performed_at, athlete_id)')
    .in('exercise_id', exerciseIds).eq('workout_logs.athlete_id', athleteId)
  const rows = ((data ?? []) as unknown as Row[]).sort((a, b) => b.workout_logs.performed_at.localeCompare(a.workout_logs.performed_at) || a.set_number - b.set_number)
  for (const r of rows) {
    const list = out.get(r.exercise_id) ?? []
    let s = list.find((x) => x.logId === r.log_id)
    if (!s) { s = { logId: r.log_id, date: r.workout_logs.performed_at, sets: [] }; list.push(s) }
    s.sets.push({ weight: r.weight, reps: r.reps, rir: r.rir })
    out.set(r.exercise_id, list)
  }
  return out
}

export function useExerciseHistory(athleteId: string | undefined, exerciseIds: string[]) {
  const [h, setH] = useState<Map<string, Session[]>>(new Map())
  const key = exerciseIds.join(',')
  useEffect(() => {
    if (!athleteId || !key) return
    exerciseHistory(athleteId, key.split(',')).then(setH)
  }, [athleteId, key])
  return h
}

/** Récords personales de todos los ejercicios. */
export type PersonalRecord = { exerciseId: string; name: string; best: SetVal; date: string; sessions: number }
export function useRecords(athleteId: string | undefined) {
  const [recs, setRecs] = useState<PersonalRecord[] | null>(null)
  useEffect(() => {
    if (!athleteId) return
    supabase.from('set_logs').select('exercise_id, set_number, weight, reps, rir, log_id, exercises!set_logs_exercise_id_fkey(name), workout_logs!inner(performed_at, athlete_id)')
      .eq('workout_logs.athlete_id', athleteId)
      .then(({ data }) => {
        const by = new Map<string, PersonalRecord & { logs: Set<string> }>()
        for (const r of (data ?? []) as unknown as Row[]) {
          if (r.weight == null && r.reps == null) continue
          const cur = by.get(r.exercise_id)
          if (!cur) { by.set(r.exercise_id, { exerciseId: r.exercise_id, name: r.exercises?.name ?? 'Ejercicio', best: r, date: r.workout_logs.performed_at, sessions: 0, logs: new Set([r.log_id]) }); continue }
          cur.logs.add(r.log_id)
          if (better(r, cur.best) || (!better(cur.best, r) && r.workout_logs.performed_at < cur.date)) { cur.best = r; cur.date = r.workout_logs.performed_at }
        }
        setRecs([...by.values()].map(({ logs, ...r }) => ({ ...r, sessions: logs.size })).sort((a, b) => b.date.localeCompare(a.date)))
      })
  }, [athleteId])
  return recs
}

/**
 * Racha: semanas seguidas con todos los entrenos planificados hechos.
 * Las semanas sin nada planificado no cuentan ni la rompen. La semana actual solo suma si ya está completa.
 */
export function computeStreak(items: Pick<CalendarItem, 'date' | 'kind' | 'done_at'>[]) {
  const thisMonday = startOfWeek(new Date())
  const weeks = new Map<string, { planned: number; done: number }>()
  for (const i of items) {
    if (i.kind !== 'workout') continue
    const k = iso(startOfWeek(new Date(i.date + 'T12:00:00')))
    const w = weeks.get(k) ?? { planned: 0, done: 0 }
    w.planned++; if (i.done_at) w.done++
    weeks.set(k, w)
  }
  let n = 0
  const cur = weeks.get(iso(thisMonday))
  if (cur && cur.done === cur.planned) n++
  const keys = [...weeks.keys()].filter((k) => k < iso(thisMonday)).sort().reverse()
  for (const k of keys) {
    const w = weeks.get(k)!
    if (w.done === w.planned) n++
    else break
  }
  return n
}

export function useStreak(athleteId: string | undefined) {
  const [n, setN] = useState<number | null>(null)
  useEffect(() => {
    if (!athleteId) return
    supabase.from('calendar_items').select('date, kind, done_at').eq('athlete_id', athleteId).eq('kind', 'workout')
      .gte('date', iso(addDays(startOfWeek(new Date()), -7 * 52))).lte('date', iso(addDays(startOfWeek(new Date()), 6)))
      .then(({ data }) => setN(computeStreak((data ?? []) as CalendarItem[])))
  }, [athleteId])
  return n
}

/** Color de la valoración: 1 fácil (verde) → 10 durísimo (rojo). */
export const hardColor = (n: number) => `hsl(${125 - ((n - 1) / 9) * 125}, 72%, 45%)`
