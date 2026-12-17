import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string

export const configured = Boolean(url && key)
export const supabase = createClient(url || 'http://localhost', key || 'missing')

export type Role = 'coach' | 'client'
export type Profile = {
  id: string
  role: Role
  coach_id: string | null
  full_name: string
  avatar_path: string | null
  status: 'activo' | 'pausado' | 'baja'
  goal: string | null
  notif_prefs: Record<string, boolean | number | string>
  created_at: string
  ended_at: string | null
}
export type Exercise = { id: string; name: string; video_url: string | null; muscle_group: string | null; equipment: string | null; instructions: string | null; pr_reps?: boolean; alternatives?: string[]; video_path?: string | null; poster_path?: string | null }
export type Workout = { id: string; name: string; notes: string | null }
export type WorkoutExercise = { id: string; workout_id: string; exercise_id: string; position: number; sets: number; reps: string | null; rir: string | null; rest_seconds: number | null; notes: string | null; block?: string | null; group_label?: string | null; exercises?: Exercise }
export type CalendarItem = { id: string; athlete_id: string; date: string; kind: 'workout' | 'checkin' | 'task' | 'rest' | 'form' | 'video' | 'document' | 'message' | 'cardio'; resource_id?: string | null; resources?: { title: string; kind: string; url: string | null; path: string | null } | null; workout_id: string | null; title: string | null; done_at: string | null; details?: string | null; response?: Record<string, string> | null; workouts?: Workout | null }
export type Activity = { id: string; athlete_id: string; date: string; kind: string; duration_min: number; intensity: 'suave' | 'moderada' | 'intensa' | null; distance_km: number | null; calories: number | null; avg_hr: number | null; feeling: number | null; notes: string | null }
export type Metric = { id: string; date: string; weight: number | null; steps: number | null; waist: number | null; hip: number | null; chest: number | null; arm: number | null; thigh: number | null }
export type Message = { id: string; athlete_id: string; sender_id: string; body: string | null; kind: 'text' | 'audio' | 'image' | 'video'; media_path: string | null; created_at: string; read_at: string | null; auto?: boolean }

/** Lanza el error de Supabase para que lo recoja quien llama. */
export async function must<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await p
  if (error) throw new Error(error.message)
  return data as NonNullable<T>
}

// ARCHIVOS (fotos, audios, vídeos): se guardan en Cloudflare R2 a través de /api (ver carpeta functions/).
export async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession()
  return data.session ? { authorization: `Bearer ${data.session.access_token}` } : {}
}
const mediaUrl = (path: string) => '/api/media/' + path.split('/').map(encodeURIComponent).join('/')
const signed = new Map<string, { url: string; until: number }>()

/**
 * Enlace temporal para ver un archivo privado. El servidor da el mismo enlace durante toda una hora, así que el
 * navegador reutiliza lo que ya descargó (imágenes y vídeos de la biblioteca no se vuelven a bajar).
 * Las peticiones que llegan a la vez (p. ej. todas las miniaturas de una lista) se firman en una sola llamada.
 */
export function signedUrl(path: string): Promise<string> {
  const hit = signed.get(path)
  if (hit && hit.until > Date.now()) return Promise.resolve(hit.url)
  const waiting = pending.get(path)
  if (waiting) return waiting.promise
  let resolve!: (u: string) => void
  const promise = new Promise<string>((r) => { resolve = r })
  pending.set(path, { promise, resolve })
  if (!flushTimer) flushTimer = setTimeout(flushSign, 15)
  return promise
}
const pending = new Map<string, { promise: Promise<string>; resolve: (u: string) => void }>()
let flushTimer: ReturnType<typeof setTimeout> | null = null
const untilOf = (url: string) => {
  const exp = Number(new URL(url, location.origin).searchParams.get('exp'))
  return exp ? exp * 1000 - 5 * 60 * 1000 : Date.now() + 50 * 60 * 1000
}
async function flushSign() {
  flushTimer = null
  const batch = [...pending.entries()].slice(0, 100)
  batch.forEach(([p]) => pending.delete(p))
  if (pending.size) flushTimer = setTimeout(flushSign, 0)
  const paths = batch.map(([p]) => p)
  let urls: Record<string, string> = {}
  try {
    const headers = { ...(await authHeaders()), 'content-type': 'application/json' }
    const r = await fetch('/api/sign', { method: 'POST', headers, body: JSON.stringify({ paths }) })
    if (r.ok) urls = ((await r.json()) as { urls?: Record<string, string> }).urls ?? {}
  } catch { /* sin conexión: se devuelve vacío */ }
  for (const [path, { resolve }] of batch) {
    const url = urls[path] ?? ''
    if (url) signed.set(path, { url, until: untilOf(url) })
    resolve(url)
  }
}

/** Borra un archivo guardado. */
export async function removeMedia(path: string) {
  signed.delete(path)
  await fetch(mediaUrl(path), { method: 'DELETE', headers: await authHeaders() })
}

/** Reduce las fotos antes de subirlas (máx. 1600 px, JPEG) para ahorrar espacio. Si algo falla, sube el original. */
export async function shrinkImage(file: Blob, max = 1600, quality = 0.82): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) || file.size < 350_000) return file
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    bmp.close()
    const out = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', quality))
    return out && out.size < file.size ? out : file
  } catch { return file }
}

export async function upload(path: string, file: Blob, onProgress?: (pct: number) => void) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('Sin conexión. Inténtalo cuando tengas cobertura.')
  const body = await shrinkImage(file)
  const type = body.type || 'application/octet-stream'
  if (body.size > CHUNK) { await uploadInParts(path, body, type, onProgress); return path }
  const r = await timedFetch(mediaUrl(path), { method: 'PUT', headers: { ...(await authHeaders()), 'content-type': type }, body })
  if (!r.ok) throw new Error(await errorOf(r))
  return path
}

// Trozos de 8 MB: con mala cobertura cada petición es corta y, si se corta, solo se repite ese trozo
const CHUNK = 8 * 1024 * 1024
const TIMEOUT = 150_000

/** fetch que se cancela si tarda demasiado (en el gimnasio la conexión puede quedarse colgada sin dar error). */
async function timedFetch(url: string, init: RequestInit) {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), TIMEOUT)
  try { return await fetch(url, { ...init, signal: ctl.signal }) }
  catch (e) { throw (e as Error).name === 'AbortError' ? new Error('La subida va muy lenta. Revisa la conexión e inténtalo de nuevo.') : new Error('No se pudo subir el archivo. Revisa la conexión.') }
  finally { clearTimeout(t) }
}
const errorOf = async (r: Response) => ((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? 'No se pudo subir el archivo'

// Archivos grandes (vídeos del iPhone): se suben en trozos
async function uploadInParts(path: string, body: Blob, type: string, onProgress?: (pct: number) => void) {
  const base = mediaUrl(path)
  const call = async (url: string, init: RequestInit) => {
    for (let i = 0; ; i++) {
      try {
        const r = await timedFetch(url, { ...init, headers: { ...(await authHeaders()), ...(init.headers ?? {}) } })
        if (r.ok) return r.json()
        if (r.status < 500 || i >= 2) throw new Error(await errorOf(r))
      } catch (e) { if (i >= 2) throw e }
      await new Promise((res) => setTimeout(res, 1000 * (i + 1)))
    }
  }
  const { uploadId } = await call(`${base}?mpu=create&size=${body.size}&type=${encodeURIComponent(type)}`, { method: 'POST' }) as { uploadId: string }
  const q = `uploadId=${encodeURIComponent(uploadId)}`
  try {
    const parts: { partNumber: number; etag: string }[] = []
    const total = Math.ceil(body.size / CHUNK)
    for (let n = 1; n <= total; n++) {
      parts.push(await call(`${base}?${q}&part=${n}`, { method: 'PUT', body: body.slice((n - 1) * CHUNK, n * CHUNK) }) as { partNumber: number; etag: string })
      onProgress?.(Math.round((n / total) * 100))
    }
    await call(`${base}?mpu=complete&${q}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ parts }) })
  } catch (e) {
    fetch(`${base}?mpu=abort&${q}`, { method: 'POST', headers: await authHeaders() }).catch(() => {})
    throw e
  }
}

// Copia un archivo de R2 dentro del mismo cliente (sin pasar por el móvil)
export async function copyMedia(from: string, to: string) {
  const r = await fetch(`${mediaUrl(to)}?mpu=copy&from=${encodeURIComponent(from)}`, { method: 'POST', headers: await authHeaders() })
  if (!r.ok) throw new Error(await errorOf(r))
  return to
}
