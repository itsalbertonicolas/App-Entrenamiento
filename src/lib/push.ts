import { supabase } from './supabase'

/** Clave pública VAPID (la misma que VAPID_PUBLIC en wrangler.toml). */
const VAPID_PUBLIC = 'BEPR8nPsgYCG_0s766dp_DuRhol06ig51yC5Vr-oMI40p8sOIF2EKCNJXuBLe0HLIgUWTvDY-peyfHfHPS0blXI'
const FLAG = 'doryoku-push'

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
/** iPhone/iPad: los avisos con la app cerrada solo funcionan si la app está añadida a la pantalla de inicio. */
export const needsInstall = () => /iPhone|iPad|iPod/.test(navigator.userAgent) && !(navigator as { standalone?: boolean }).standalone && !matchMedia('(display-mode: standalone)').matches
/** Este móvil ya recibe avisos push (para no duplicar los avisos que muestra la app abierta). */
export const pushOn = () => localStorage.getItem(FLAG) === 'on'

const key = () => Uint8Array.from(atob(VAPID_PUBLIC.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

async function save(sub: PushSubscription, userId: string) {
  const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } }
  const { error } = await supabase.from('push_subscriptions').upsert({ endpoint: j.endpoint, user_id: userId, p256dh: j.keys.p256dh, auth: j.keys.auth, user_agent: navigator.userAgent.slice(0, 200) })
  if (error) throw new Error(error.message.includes('push_subscriptions') ? 'Falta actualizar la base de datos para las notificaciones push.' : error.message)
}

/** Pide permiso y suscribe este móvil. */
export async function enablePush(userId: string) {
  if (needsInstall()) throw new Error('En iPhone, primero añade la app a la pantalla de inicio (Compartir → Añadir a pantalla de inicio) y actívalo desde ahí.')
  if (!pushSupported()) throw new Error('Este navegador no permite avisos con la app cerrada.')
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error('Has bloqueado las notificaciones. Actívalas en los ajustes del móvil para esta app.')
  const reg = await navigator.serviceWorker.ready
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key() }))
  await save(sub, userId)
  localStorage.setItem(FLAG, 'on')
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.ready
  const sub = await reg.pushManager.getSubscription()
  if (sub) { await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint); await sub.unsubscribe() }
  localStorage.removeItem(FLAG)
}

/** Al abrir la app: si ya había permiso, renueva la suscripción en la base de datos (por si caducó o cambió de usuario). */
export async function refreshPush(userId: string) {
  if (!pushSupported() || Notification.permission !== 'granted' || !pushOn()) return
  try {
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.getSubscription()
    if (sub) await save(sub, userId)
    else localStorage.removeItem(FLAG)
  } catch { /* sin conexión o sin tabla: se reintenta la próxima vez */ }
}
