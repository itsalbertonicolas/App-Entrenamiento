// Utilidades compartidas por las funciones de /api (Cloudflare Pages Functions).
// Fotos, audios y vídeos se guardan en Cloudflare R2. Supabase se usa solo para comprobar quién es el usuario
// y qué carpetas puede ver, con las mismas reglas que tenía el almacenamiento de Supabase.

export interface Env {
  MEDIA: any // R2 bucket
  MEDIA_SECRET: string
  SUPABASE_URL: string
  SUPABASE_ANON: string
  AI: any // Workers AI (gratis, con cupo diario)
  VAPID_PUBLIC: string // clave pública de las notificaciones push (secreto en Cloudflare)
  VAPID_PRIVATE: string // clave privada de las notificaciones push (secreto en Cloudflare)
}

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

/** Usuario de Supabase a partir del token de la petición, o null. */
export async function getUser(req: Request, env: Env): Promise<{ id: string; token: string } | null> {
  const auth = req.headers.get('authorization') ?? ''
  const token = auth.replace(/^Bearer\s+/i, '')
  if (!token) return null
  const r = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_ANON, authorization: `Bearer ${token}` } })
  if (!r.ok) return null
  const u = (await r.json()) as { id?: string }
  return u.id ? { id: u.id, token } : null
}

async function rpc(env: Env, token: string, fn: string, args: Record<string, unknown>) {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_ANON, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(args),
  })
  return r.ok ? r.json() : null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Carpetas con borrado automático (regla de caducidad en R2): tecnica/<uuid>/… y correccion/<uuid>/…
const PREFIXED = ['tecnica', 'correccion']

/** Dueño de la ruta: el primer uuid (o el segundo si empieza por una carpeta con caducidad). */
export const ownerOf = (path: string) => { const p = path.split('/'); return PREFIXED.includes(p[0]!) ? p[1]! : p[0]! }

/** Ruta válida: <uuid>/<carpeta>/<archivo> o tecnica|correccion/<uuid>/<archivo>, sin "..". */
export function cleanPath(p: string): string | null {
  const path = decodeURIComponent(p).replace(/^\/+/, '')
  const parts = path.split('/')
  if (parts.length < 2 || parts.some((x) => !x || x === '.' || x === '..')) return null
  if (PREFIXED.includes(parts[0]!)) return parts.length >= 3 && UUID.test(parts[1]!) ? path : null
  return UUID.test(parts[0]!) ? path : null
}

/** Puede escribir o borrar: su propia carpeta o la de un cliente suyo. */
export async function canWrite(env: Env, user: { id: string; token: string }, path: string) {
  const owner = ownerOf(path)
  if (owner === user.id) return true
  return (await rpc(env, user.token, 'manages', { athlete: owner })) === true
}

/** Puede ver: lo anterior, o los recursos de su entrenador. */
export async function canRead(env: Env, user: { id: string; token: string }, path: string) {
  if (await canWrite(env, user, path)) return true
  const [owner, folder] = path.split('/')
  if (folder !== 'recursos' || PREFIXED.includes(owner!)) return false
  return (await rpc(env, user.token, 'my_coach', {})) === owner
}

const enc = new TextEncoder()
const b64url = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

async function hmac(secret: string, msg: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(msg)))
}

/**
 * Enlace temporal (entre 1 y 2 horas) para ver un archivo sin cabeceras, p. ej. en <img src>.
 * La caducidad se redondea a la hora en punto: así el enlace es el mismo durante una hora y el navegador
 * puede reutilizar lo que ya tiene descargado en vez de bajarlo otra vez.
 */
export async function signPath(env: Env, path: string, seconds = 3600) {
  const exp = Math.ceil((Math.floor(Date.now() / 1000) + seconds) / 3600) * 3600
  const sig = await hmac(env.MEDIA_SECRET, `${path}\n${exp}`)
  return `/api/media/${path.split('/').map(encodeURIComponent).join('/')}?exp=${exp}&sig=${sig}`
}

export async function checkSig(env: Env, path: string, exp: string | null, sig: string | null) {
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false
  const good = await hmac(env.MEDIA_SECRET, `${path}\n${exp}`)
  if (good.length !== sig.length) return false
  let diff = 0
  for (let i = 0; i < good.length; i++) diff |= good.charCodeAt(i) ^ sig.charCodeAt(i)
  return diff === 0
}
