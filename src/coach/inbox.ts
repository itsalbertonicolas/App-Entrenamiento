import { useCallback, useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { addDays, iso, startOfWeek } from '../lib/format'
import { useSession } from '../lib/session'
import { feeStatus, type Fee } from './fees'

export type InboxMsg = { athlete_id: string; name: string; body: string | null; kind: string; created_at: string }
export type InboxVideo = { log_id: string; athlete_id: string; name: string; workout: string; performed_at: string }
export type InboxForm = { id: string; athlete_id: string; name: string; title: string; date: string; details: string | null; response: Record<string, string> | null }
export type InboxDrop = { athlete_id: string; name: string; before: number; weeks: number[] }
export type InboxFee = { athlete_id: string; name: string; amount: number; days: number }
export type Inbox = { msgs: InboxMsg[]; videos: InboxVideo[]; forms: InboxForm[]; drops: InboxDrop[]; fees: InboxFee[]; reviewable: boolean; total: number }

/**
 * Caída drástica: el cliente cumplía (media de las 4 semanas anteriores ≥ 70 %) y la última semana
 * terminada ha bajado 40 puntos o más, o las dos últimas han bajado 30 puntos o más cada una.
 */
export function detectDrop(weeks: (number | null)[]): { before: number; recent: number[] } | null {
  // weeks: de la más antigua a la más reciente (6 semanas terminadas)
  const base = weeks.slice(0, 4).filter((x): x is number => x != null)
  const [w5, w6] = [weeks[4], weeks[5]]
  if (base.length < 2 || w6 == null) return null
  const before = Math.round(base.reduce((a, b) => a + b, 0) / base.length)
  if (before < 70) return null
  if (before - w6 >= 40) return { before, recent: w5 != null ? [w5, w6] : [w6] }
  if (w5 != null && before - w5 >= 30 && before - w6 >= 30) return { before, recent: [w5, w6] }
  return null
}

/** Todo lo que espera respuesta del entrenador. Se recalcula al cambiar de pantalla y al volver a la app. */
export function useInbox() {
  const { profile } = useSession()
  const { pathname } = useLocation()
  const [inbox, setInbox] = useState<Inbox | null>(null)
  const load = useCallback(async () => {
    if (!profile) return
    const { data: ps } = await supabase.from('profiles').select('id, full_name, status').eq('coach_id', profile.id).neq('id', profile.id)
    const people = (ps ?? []) as { id: string; full_name: string; status: string }[]
    const name = (id: string) => people.find((p) => p.id === id)?.full_name ?? 'Cliente'
    const ids = new Set(people.map((p) => p.id))

    // 1. Mensajes cuyo último mensaje es del cliente
    const { data: ms } = await supabase.from('messages').select('athlete_id, sender_id, body, kind, created_at').order('created_at', { ascending: false }).limit(600)
    const seen = new Set<string>(), msgs: InboxMsg[] = []
    for (const m of ms ?? []) {
      if (seen.has(m.athlete_id)) continue
      seen.add(m.athlete_id)
      if (ids.has(m.athlete_id) && m.sender_id === m.athlete_id) msgs.push({ athlete_id: m.athlete_id, name: name(m.athlete_id), body: m.body, kind: m.kind, created_at: m.created_at })
    }

    // 2. Entrenos con vídeo de técnica sin corregir (últimos 14 días)
    const { data: logs } = await supabase.from('workout_logs').select('id, athlete_id, performed_at, workouts(name), corrections(id), technique_videos(exercise_id)')
      .gte('performed_at', new Date(Date.now() - 14 * 864e5).toISOString()).order('performed_at', { ascending: false })
    const videos: InboxVideo[] = ((logs ?? []) as unknown as { id: string; athlete_id: string; performed_at: string; workouts: { name: string } | null; corrections: unknown[]; technique_videos: { exercise_id: string | null }[] }[])
      .filter((l) => ids.has(l.athlete_id) && l.technique_videos?.some((v) => v.exercise_id) && !l.corrections.length)
      .map((l) => ({ log_id: l.id, athlete_id: l.athlete_id, name: name(l.athlete_id), workout: l.workouts?.name ?? 'Entrenamiento', performed_at: l.performed_at }))

    // 3. Formularios respondidos sin revisar (si falta la columna reviewed_at, los de los últimos 7 días)
    let reviewable = true
    let fr = await supabase.from('calendar_items').select('id, athlete_id, title, date, details, response, reviewed_at').eq('kind', 'form').not('done_at', 'is', null).is('reviewed_at', null).order('date', { ascending: false }).limit(50)
    if (fr.error) {
      reviewable = false
      fr = await supabase.from('calendar_items').select('id, athlete_id, title, date, details, response').eq('kind', 'form').not('done_at', 'is', null).gte('done_at', new Date(Date.now() - 7 * 864e5).toISOString()).order('date', { ascending: false }) as typeof fr
    }
    const forms: InboxForm[] = ((fr.data ?? []) as { id: string; athlete_id: string; title: string | null; date: string; details: string | null; response: Record<string, string> | null }[])
      .filter((f) => ids.has(f.athlete_id)).map((f) => ({ ...f, title: f.title || 'Formulario', name: name(f.athlete_id) }))

    // 4. Caídas drásticas de cumplimiento (6 semanas terminadas)
    const thisWeek = startOfWeek(new Date())
    const from = addDays(thisWeek, -42)
    const { data: items } = await supabase.from('calendar_items').select('athlete_id, date, done_at').gte('date', iso(from)).lt('date', iso(thisWeek)).not('kind', 'in', '(rest,message)')
    const drops: InboxDrop[] = []
    for (const p of people.filter((x) => x.status === 'activo')) {
      const weeks = Array.from({ length: 6 }, (_, w) => {
        const a = iso(addDays(from, w * 7)), b = iso(addDays(from, w * 7 + 7))
        const l = (items ?? []).filter((i) => i.athlete_id === p.id && i.date >= a && i.date < b)
        return l.length ? Math.round((l.filter((i) => i.done_at).length / l.length) * 100) : null
      })
      const d = detectDrop(weeks)
      if (d) drops.push({ athlete_id: p.id, name: p.full_name, before: d.before, weeks: d.recent })
    }
    // 5. Cuotas vencidas (si falta la tabla client_fees, no sale nada)
    const fees: InboxFee[] = []
    const { data: fs } = await supabase.from('client_fees').select('athlete_id, amount, due_day, active').eq('coach_id', profile.id).eq('active', true)
    if (fs?.length) {
      const { data: pays } = await supabase.from('payments').select('athlete_id, paid_on').eq('coach_id', profile.id).gte('paid_on', iso(addDays(new Date(), -45)))
      for (const f of fs as Fee[]) {
        const p = people.find((x) => x.id === f.athlete_id)
        if (!p || p.status !== 'activo') continue
        const st = feeStatus(f, pays ?? [])
        if (st.overdue) fees.push({ athlete_id: f.athlete_id, name: p.full_name, amount: Number(f.amount), days: st.days })
      }
    }
    setInbox({ msgs, videos, forms, drops, fees, reviewable, total: msgs.length + videos.length + forms.length + drops.length + fees.length })
  }, [profile])
  useEffect(() => {
    void load()
    const onVis = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', onVis)
    const t = setInterval(load, 90_000)
    return () => { document.removeEventListener('visibilitychange', onVis); clearInterval(t) }
  }, [load, pathname])
  return { inbox, reload: load }
}
