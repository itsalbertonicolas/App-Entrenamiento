import { useCallback, useEffect, useState } from 'react'
import { supabase, type Activity, type CalendarItem, type Metric } from '../lib/supabase'
import { addDays, iso, startOfWeek } from '../lib/format'

export function useWeek(athleteId: string | undefined, weekStart: Date) {
  const [items, setItems] = useState<CalendarItem[] | null>(null)
  const load = useCallback(async () => {
    if (!athleteId) return
    const { data } = await supabase.from('calendar_items').select('*, workouts(id,name,notes), resources(title,kind,url,path)')
      .eq('athlete_id', athleteId).gte('date', iso(weekStart)).lte('date', iso(addDays(weekStart, 6))).order('date')
    // Los mensajes programados no se enseñan: llegan al chat el día indicado
    setItems(((data as CalendarItem[]) ?? []).filter((i) => i.kind !== 'message'))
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

export const KIND_LABEL: Record<string, string> = { workout: 'Entrenamiento', checkin: 'Registrar evolución', task: 'Tarea', rest: 'Descanso', form: 'Formulario', video: 'Vídeo', document: 'Documento', cardio: 'Cardio', message: 'Mensaje' }

/** Actividades adicionales de una semana. Se recargan solas al registrar una nueva. */
export function useActivities(athleteId: string | undefined, from: Date, days = 7) {
  const [rows, setRows] = useState<Activity[] | null>(null)
  const load = useCallback(async () => {
    if (!athleteId) return
    const { data } = await supabase.from('activities').select('*').eq('athlete_id', athleteId)
      .gte('date', iso(from)).lte('date', iso(addDays(from, days - 1))).order('created_at')
    setRows((data as Activity[]) ?? [])
  }, [athleteId, from, days])
  useEffect(() => {
    load()
    const on = () => { load() }
    window.addEventListener('actividad-guardada', on)
    return () => window.removeEventListener('actividad-guardada', on)
  }, [load])
  return { activities: rows, reload: load }
}
