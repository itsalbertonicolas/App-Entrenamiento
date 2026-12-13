import { type Env, canRead, cleanPath, getUser, json, signPath } from '../_lib'

// POST /api/sign  { path }  ->  { url }
export const onRequestPost = async ({ request, env }: { request: Request; env: Env }) => {
  if (!env.MEDIA_SECRET) return json({ error: 'Falta MEDIA_SECRET' }, 500)
  const user = await getUser(request, env)
  if (!user) return json({ error: 'No has iniciado sesión' }, 401)
  const { path: raw } = (await request.json().catch(() => ({}))) as { path?: string }
  const path = raw ? cleanPath(raw) : null
  if (!path) return json({ error: 'Ruta no válida' }, 400)
  if (!(await canRead(env, user, path))) return json({ error: 'Sin permiso' }, 403)
  return json({ url: await signPath(env, path) })
}
