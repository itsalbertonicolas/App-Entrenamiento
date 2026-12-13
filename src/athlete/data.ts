import { useCallback, useEffect, useState } from 'react'
import { supabase, type CalendarItem, type Metric } from '../lib/supabase'
import { addDays, iso, startOfWeek } from '../lib/format'

export function useWeek(athleteId: string | undefined, weekStart: Date) {
  const [items, setItems] = useState<CalendarItem[] | null>(null)
  const load = useCallback(async () => {
    if (!athleteId) return
    const { data } = await supabase.from('calendar_items').select('*, workouts(id,name,notes)')
      .eq('athlete_id', athleteId).gte('date', iso(weekStart)).lte('date', iso(addDays(weekStart, 6))).order('date')
    setItems((data as CalendarItem[]) ?? [])
  }, [athleteId, weekStart])
  useEffect(() => { load() }, [load])
  return { items, reload: load }
}

export function useMetrics(athleteId: string | undefined) {
  const [metrics, setMetrics] = useState<Metric[] | null>(null)
  const load = useCallback(async () => {
    if (!athleteId) return
    const { data } = await supabase.from('body_metrics').select('*').eq('athlete_id', athleteId).order('date')
    setMetrics((data as Metric[]) ?? [])
  }, [athleteId])
  useEffect(() => { load() }, [load])
  return { metrics, reload: load }
}

export function weekAdherence(items: CalendarItem[]) {
  const today = iso(new Date())
  const planned = items.filter((i) => i.kind !== 'rest')
  const due = planned.filter((i) => i.date <= today)
  const done = planned.filter((i) => i.done_at)
  return { planned: planned.length, due: due.length, done: done.length, pct: planned.length ? (done.length / planned.length) * 100 : 0 }
}

export const thisWeek = () => startOfWeek(new Date())

export const KIND_LABEL: Record<string, string> = { workout: 'Entrenamiento', checkin: 'Revisión', task: 'Tarea', rest: 'Descanso' }
