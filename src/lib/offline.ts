import { useEffect, useState } from 'react'
import { supabase, type CalendarItem, type Exercise, type WorkoutExercise } from './supabase'
import { addDays, iso } from './format'
import { exerciseHistory, type Session } from './training'

/**
 * Modo sin conexión para entrenar en gimnasios sin cobertura:
 * - Al abrir la app con conexión se guardan en el móvil los entrenos de los próximos 7 días (con sus ejercicios,
 *   alternativas e historial), así se pueden abrir sin conexión.
 * - Si al terminar un entreno no hay conexión, se guarda en una cola y se envía solo al recuperarla.
 */

export type CachedWorkout = { item: CalendarItem; exs: WorkoutExercise[]; alts: Exercise[] }
type Outbox = { id: string; athleteId: string; itemId: string; workoutId: string | null; rating: number | null; performedAt: string; sets: Record<string, unknown>[] }

const W = 'doryoku-w-', H = 'doryoku-hist-', OUT = 'doryoku-outbox', DONE = 'doryoku-done-'
const read = <T,>(k: string): T | null => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : null } catch { return null } }
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* sin espacio */ } }

export const isNetErr = (e: unknown) => !navigator.onLine || /Failed to fetch|NetworkError|Load failed|network/i.test(String((e as Error)?.message ?? e))

export const cachedWorkout = (itemId: string) => read<CachedWorkout>(W + itemId)
export const cacheWorkout = (itemId: string, w: CachedWorkout) => write(W + itemId, w)

export function cachedHistory(athleteId: string) {
  const raw = read<[string, Session[]][]>(H + athleteId)
  return new Map(raw ?? [])
}

/** Entreno terminado sin conexión que aún no se ha enviado (para mostrarlo como hecho). */
export const doneOffline = (itemId: string) => localStorage.getItem(DONE + itemId) != null

export async function prefetchUpcoming(athleteId: string) {
  if (!navigator.onLine) return
  try {
    const today = new Date()
    const { data: items, error } = await supabase.from('calendar_items').select('*, workouts(id,name,notes)').eq('athlete_id', athleteId).eq('kind', 'workout').is('done_at', null)
      .gte('date', iso(addDays(today, -1))).lte('date', iso(addDays(today, 7)))
    if (error || !items?.length) return
    const wids = [...new Set(items.map((i) => i.workout_id).filter(Boolean))] as string[]
    const { data: exs } = await supabase.from('workout_exercises').select('*, exercises(*)').in('workout_id', wids).order('position')
    const list = (exs ?? []) as WorkoutExercise[]
    const altIds = [...new Set(list.flatMap((e) => e.exercises?.alternatives ?? []))]
    const { data: alts } = altIds.length ? await supabase.from('exercises').select('*').in('id', altIds) : { data: [] }
    for (const it of items as CalendarItem[]) {
      const mine = list.filter((e) => e.workout_id === it.workout_id)
      const altSet = new Set(mine.flatMap((e) => e.exercises?.alternatives ?? []))
      cacheWorkout(it.id, { item: it, exs: mine, alts: ((alts ?? []) as Exercise[]).filter((a) => altSet.has(a.id)) })
    }
    // Historial de esos ejercicios (para "última vez" y récords sin conexión)
    const ids = [...new Set([...list.map((e) => e.exercise_id), ...altIds])]
    const hist = await exerciseHistory(athleteId, ids)
    write(H + athleteId, [...hist.entries()].map(([k, v]) => [k, v.slice(0, 8)]))
    // Limpia entrenos guardados de hace más de 10 días
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i)
      if (k?.startsWith(W)) { const w = read<CachedWorkout>(k); if (!w || w.item.date < iso(addDays(today, -10))) localStorage.removeItem(k) }
    }
  } catch { /* sin conexión: se reintenta la próxima vez */ }
}

export function queueFinish(o: Omit<Outbox, 'id'>) {
  const list = read<Outbox[]>(OUT) ?? []
  list.push({ ...o, id: crypto.randomUUID() })
  write(OUT, list)
  localStorage.setItem(DONE + o.itemId, o.performedAt)
}

export const pendingCount = () => (read<Outbox[]>(OUT) ?? []).length

let flushing = false
/** Envía los entrenos guardados sin conexión. Devuelve cuántos se han enviado. */
export async function flushOutbox(athleteId: string): Promise<number> {
  if (flushing || !navigator.onLine) return 0
  const list = (read<Outbox[]>(OUT) ?? []).filter((o) => o.athleteId === athleteId) // solo los del usuario que ha iniciado sesión
  if (!list.length) return 0
  flushing = true
  let sent = 0
  try {
    for (const o of list) {
      const { data: log, error } = await supabase.from('workout_logs').insert({ athlete_id: o.athleteId, workout_id: o.workoutId, calendar_item_id: o.itemId, rating: o.rating, performed_at: o.performedAt }).select('id').single()
      if (error || !log) break
      if (o.sets.length) {
        let r = await supabase.from('set_logs').insert(o.sets.map((s) => ({ ...s, log_id: log.id })))
        if (r.error && /swapped_from/.test(r.error.message)) r = await supabase.from('set_logs').insert(o.sets.map(({ swapped_from: _s, ...s }) => ({ ...s, log_id: log.id })))
      }
      await supabase.from('calendar_items').update({ done_at: o.performedAt }).eq('id', o.itemId)
      write(OUT, (read<Outbox[]>(OUT) ?? []).filter((x) => x.id !== o.id))
      localStorage.removeItem(DONE + o.itemId)
      localStorage.removeItem(W + o.itemId)
      sent++
    }
  } finally { flushing = false }
  return sent
}

export function useOnline() {
  const [on, setOn] = useState(navigator.onLine)
  useEffect(() => {
    const up = () => setOn(true), down = () => setOn(false)
    window.addEventListener('online', up); window.addEventListener('offline', down)
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down) }
  }, [])
  return on
}

/** En el arranque y al recuperar conexión: envía la cola y guarda los próximos entrenos. */
export function useOfflineSync(athleteId: string | undefined, toast: (m: string) => void) {
  const online = useOnline()
  useEffect(() => {
    if (!athleteId || !online) return
    flushOutbox(athleteId).then((n) => { if (n) toast(n === 1 ? 'Entreno sin conexión enviado' : `${n} entrenos sin conexión enviados`) })
      .finally(() => { void prefetchUpcoming(athleteId) })
  }, [athleteId, online, toast])
}
