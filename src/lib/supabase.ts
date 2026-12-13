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
  notif_prefs: Record<string, boolean>
  created_at: string
  ended_at: string | null
}
export type Exercise = { id: string; name: string; video_url: string | null; muscle_group: string | null; equipment: string | null; instructions: string | null }
export type Workout = { id: string; name: string; notes: string | null }
export type WorkoutExercise = { id: string; workout_id: string; exercise_id: string; position: number; sets: number; reps: string | null; rir: string | null; rest_seconds: number | null; notes: string | null; exercises?: Exercise }
export type CalendarItem = { id: string; athlete_id: string; date: string; kind: 'workout' | 'checkin' | 'task' | 'rest'; workout_id: string | null; title: string | null; done_at: string | null; workouts?: Workout | null }
export type Activity = { id: string; athlete_id: string; date: string; kind: string; duration_min: number; intensity: 'suave' | 'moderada' | 'intensa' | null; distance_km: number | null; calories: number | null; avg_hr: number | null; feeling: number | null; notes: string | null }
export type Metric = { id: string; date: string; weight: number | null; steps: number | null; waist: number | null; hip: number | null; chest: number | null; arm: number | null; thigh: number | null }
export type Message = { id: string; athlete_id: string; sender_id: string; body: string | null; kind: 'text' | 'audio' | 'image' | 'video'; media_path: string | null; created_at: string; read_at: string | null }

/** Lanza el error de Supabase para que lo recoja quien llama. */
export async function must<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await p
  if (error) throw new Error(error.message)
  return data as NonNullable<T>
}

export async function signedUrl(path: string) {
  const { data } = await supabase.storage.from('media').createSignedUrl(path, 60 * 60)
  return data?.signedUrl ?? ''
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

export async function upload(path: string, file: Blob) {
  const body = await shrinkImage(file)
  await must(supabase.storage.from('media').upload(path, body, { upsert: false, contentType: body.type || undefined }))
  return path
}
