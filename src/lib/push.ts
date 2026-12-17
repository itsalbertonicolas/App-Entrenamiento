import { supabase } from './supabase'

const FLAG = 'doryoku-push'

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
/** iPhone/iPad: los avisos con la app cerrada solo funcionan si la app está añadida a la pantalla de inicio. */
export const needsInstall = () => /iPhone|iPad|iPod/.test(navigator.userAgent) && !(navigator as { standalone?: boolean }).standalone && !matchMedia('(display-mode: standalone)').matches
/** Este móvil ya recibe avisos push (para no duplicar los avisos que muestra la app abierta). */
export const pushOn = () => localStorage.getItem(FLAG) === 'on'

const b64uDec = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0))
const b64uEnc = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** Clave pública VAPID que guarda Cloudflare, o null si aún no está configurada. */
export async function serverKey(): Promise<string | null> {
  try { const r = await fetch('/api/push'); return r.ok ? ((await r.json()) as { publicKey: string }).publicKey : null } catch { return null }
}

/** Genera en este navegador un par de claves VAPID nuevo para pegarlas en Cloudflare (nunca salen del móvil). */
export async function generateVapid() {
  const k = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
  const publicKey = b64uEnc((await crypto.subtle.exportKey('raw', k.publicKey)) as ArrayBuffer)
  const privateKey = (await crypto.subtle.exportKey('jwk', k.privateKey)).d!
  return { publicKey, privateKey }
}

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
  const pk = await serverKey()
  if (!pk) throw new Error('Las notificaciones push aún no están configuradas en el servidor. Avisa a Alberto.')
  const reg = await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  if (sub && b64uEnc(sub.options.applicationServerKey!) !== pk) { await sub.unsubscribe(); sub = null } // las claves han cambiado
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uDec(pk) })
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
