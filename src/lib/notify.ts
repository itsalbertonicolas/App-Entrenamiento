import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { pushOn } from './push'

/** Escucha notificaciones nuevas en tiempo real y las muestra (dentro de la app y, si hay permiso, del sistema). */
export function useLiveNotifications(userId: string | undefined, toast: (m: string) => void) {
  useEffect(() => {
    if (!userId) return
    const ch = supabase.channel('notif-' + userId)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, (p) => {
        const n = p.new as { title: string; body: string | null; link: string | null }
        toast(n.title + (n.body ? ' · ' + n.body : ''))
        if ('Notification' in window && Notification.permission === 'granted' && document.hidden && !pushOn()) {
          navigator.serviceWorker?.ready.then((r) => r.showNotification(n.title, { body: n.body ?? '', data: n.link, icon: '/icon-192.png' }))
            .catch(() => new Notification(n.title, { body: n.body ?? '' }))
        }
      })
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [userId, toast])
}

/** Mensajes sin leer dirigidos a mí. */
export function useUnread(userId: string | undefined) {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!userId) return
    const load = async () => {
      const { count } = await supabase.from('messages').select('id', { count: 'exact', head: true }).is('read_at', null).neq('sender_id', userId)
      setN(count ?? 0)
    }
    load()
    const ch = supabase.channel('unread-' + userId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, load).subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [userId])
  return n
}
