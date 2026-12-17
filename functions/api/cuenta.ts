import { type Env, getUser, json } from '../_lib'

// DELETE /api/cuenta  — el cliente borra su cuenta: primero sus archivos en R2 y después sus datos en Supabase.
export const onRequestDelete = async ({ request, env }: { request: Request; env: Env }) => {
  const user = await getUser(request, env)
  if (!user) return json({ error: 'No has iniciado sesión' }, 401)
  const rpc = (fn: string) => fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST', headers: { apikey: env.SUPABASE_ANON, authorization: `Bearer ${user.token}`, 'content-type': 'application/json' }, body: '{}',
  })
  // Solo clientes (lo vuelve a comprobar la base de datos)
  const pr = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles?id=eq.${user.id}&select=role`, { headers: { apikey: env.SUPABASE_ANON, authorization: `Bearer ${user.token}` } })
  const role = pr.ok ? ((await pr.json()) as { role: string }[])[0]?.role : null
  if (role !== 'client') return json({ error: 'Solo los clientes pueden borrar su cuenta desde la app' }, 403)
  // Archivos: <id>/…, tecnica/<id>/… y correccion/<id>/…
  for (const prefix of [`${user.id}/`, `tecnica/${user.id}/`, `correccion/${user.id}/`]) {
    let cursor: string | undefined
    do {
      const list = await env.MEDIA.list({ prefix, cursor, limit: 1000 })
      const keys = (list.objects as { key: string }[]).map((o) => o.key)
      if (keys.length) await env.MEDIA.delete(keys)
      cursor = list.truncated ? list.cursor : undefined
    } while (cursor)
  }
  const r = await rpc('delete_my_account')
  if (!r.ok) return json({ error: 'No se ha podido borrar la cuenta. Falta actualizar la base de datos o inténtalo más tarde.' }, 500)
  return json({ ok: true })
}
