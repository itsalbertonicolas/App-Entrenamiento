import { useCallback, useEffect, useState } from 'react'
import { supabase, type Profile } from '../lib/supabase'
import { iso, startOfWeek } from '../lib/format'
import { useSession } from '../lib/session'

export type ClientRow = Profile & { week: number | null; month: number | null; isMe: boolean }

/** Clientes del entrenador (y él mismo) con su % de cumplimiento semanal y mensual. */
export function useClients() {
  const { profile } = useSession()
  const [clients, setClients] = useState<ClientRow[] | null>(null)
  const load = useCallback(async () => {
    if (!profile) return
    const { data: ps } = await supabase.from('profiles').select('*').or(`coach_id.eq.${profile.id},id.eq.${profile.id}`).order('full_name')
    const now = new Date()
    const monthStart = iso(new Date(now.getFullYear(), now.getMonth(), 1))
    const weekStart = iso(startOfWeek(now))
    const { data: items } = await supabase.from('calendar_items').select('athlete_id, date, kind, done_at')
      .gte('date', monthStart < weekStart ? monthStart : weekStart).lte('date', iso(now)).not('kind', 'in', '(rest,message)')
    const pct = (id: string, from: string) => {
      const l = (items ?? []).filter((i) => i.athlete_id === id && i.date >= from)
      return l.length ? Math.round((l.filter((i) => i.done_at).length / l.length) * 100) : null
    }
    setClients(((ps ?? []) as Profile[]).map((p) => ({ ...p, isMe: p.id === profile.id, week: pct(p.id, weekStart), month: pct(p.id, monthStart) })))
  }, [profile])
  useEffect(() => { load() }, [load])
  return { clients, reload: load }
}

export function useList<T>(table: string, select = '*', order = 'created_at') {
  const { profile } = useSession()
  const [rows, setRows] = useState<T[] | null>(null)
  const load = useCallback(async () => {
    if (!profile) return
    const { data } = await supabase.from(table).select(select).eq('coach_id', profile.id).order(order, { ascending: order === 'name' })
    setRows((data ?? []) as T[])
  }, [profile, table, select, order])
  useEffect(() => { load() }, [load])
  return { rows, reload: load }
}

export const STATUS_STYLE: Record<string, [string, string]> = {
  activo: ['var(--blue-soft)', 'var(--blue-deep)'], pausado: ['var(--line-2)', '#3F4555'], baja: ['#FFEDD5', '#9A3412'],
}
