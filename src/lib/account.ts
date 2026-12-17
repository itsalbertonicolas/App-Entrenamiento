import { supabase } from './supabase'

async function authHeaders() {
  const { data } = await supabase.auth.getSession()
  return { authorization: `Bearer ${data.session?.access_token ?? ''}` }
}

/** Descarga en un archivo JSON todos los datos del usuario (derecho de acceso y portabilidad del RGPD). */
export async function downloadMyData(userId: string) {
  const q = async (table: string, col = 'athlete_id', select = '*') => (await supabase.from(table).select(select).eq(col, userId)).data ?? []
  const [profile, intake, calendar, logs, metrics, photos, messages, activities, payments, videos] = await Promise.all([
    q('profiles', 'id'), q('intake_forms'), q('calendar_items'), q('workout_logs', 'athlete_id', '*, workouts(name), set_logs(*, exercises!set_logs_exercise_id_fkey(name))'),
    q('body_metrics'), q('progress_photos'), q('messages'), q('activities'), q('payments'), q('technique_videos'),
  ])
  const data = {
    exportado: new Date().toISOString(),
    nota: 'Copia de tus datos en Doryoku. Las fotos y vídeos aparecen por su ruta; puedes descargarlos desde la app mientras tengas cuenta.',
    perfil: profile[0] ?? null, formulario_inicial: intake[0] ?? null, agenda: calendar, entrenos: logs, medidas: metrics,
    fotos: photos, mensajes: messages, actividades: activities, pagos: payments, videos_tecnica: videos,
  }
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `doryoku-mis-datos-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

/** Borra la cuenta del cliente con todos sus datos y archivos. No se puede deshacer. */
export async function deleteMyAccount() {
  const r = await fetch('/api/cuenta', { method: 'DELETE', headers: await authHeaders() })
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'No se ha podido borrar la cuenta')
  localStorage.clear()
  await supabase.auth.signOut().catch(() => {})
}
