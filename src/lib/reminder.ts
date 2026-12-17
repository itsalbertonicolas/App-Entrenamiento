import { useEffect } from 'react'
import { supabase, type Profile } from './supabase'
import { iso } from './format'
import { pushOn } from './push'

/**
 * Recordatorio de entreno: si hoy toca entrenar y aún no está hecho, a partir de la hora elegida
 * avisa una vez al día (dentro de la app y, si hay permiso, con notificación del sistema).
 * Solo funciona con la app abierta o al abrirla.
 */
export function useTrainingReminder(profile: Profile | null, toast: (m: string) => void) {
  useEffect(() => {
    if (!profile || profile.notif_prefs?.entreno === false) return
    const hour = Number(profile.notif_prefs?.hora_entreno ?? 9)
    let timer = 0
    const check = async () => {
      const now = new Date(), today = iso(now), key = 'recordatorio-' + profile.id
      if (localStorage.getItem(key) === today) return
      if (now.getHours() < hour) {
        const at = new Date(now); at.setHours(hour, 0, 5, 0)
        clearTimeout(timer); timer = window.setTimeout(check, at.getTime() - now.getTime())
        return
      }
      const { data } = await supabase.from('calendar_items').select('id, title, workouts(name)').eq('athlete_id', profile.id).eq('date', today).eq('kind', 'workout').is('done_at', null).limit(1)
      const it = (data ?? [])[0] as unknown as { id: string; title: string | null; workouts: { name: string } | null } | undefined
      if (!it) return
      localStorage.setItem(key, today)
      const name = it.workouts?.name ?? it.title ?? 'tu entrenamiento'
      toast(`Hoy te toca: ${name}`)
      if ('Notification' in window && Notification.permission === 'granted' && !pushOn()) {
        navigator.serviceWorker?.ready.then((r) => r.showNotification('Hoy te toca entrenar', { body: name, data: '/entreno/' + it.id, icon: '/icon-192.png' }))
          .catch(() => {})
      }
    }
    check()
    const onVis = () => { if (!document.hidden) check() }
    document.addEventListener('visibilitychange', onVis)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onVis) }
  }, [profile, toast])
}

/** Envía al chat los mensajes programados cuyo día ya ha llegado (lo hace quien abra la app primero). */
export function useScheduledMessages(userId: string | undefined) {
  useEffect(() => {
    if (!userId) return
    const run = () => { supabase.rpc('deliver_due_messages').then(() => {}, () => {}) }
    run()
    const onVis = () => { if (!document.hidden) run() }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [userId])
}
