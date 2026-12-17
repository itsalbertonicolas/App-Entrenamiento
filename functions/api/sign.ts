import { type Env, canRead, cleanPath, getUser, json, signPath } from '../_lib'

// POST /api/sign  { path }  ->  { url }
// POST /api/sign  { paths: [...] }  ->  { urls: { ruta: url } }   (hasta 100 de una vez; las que no se pueden ver no salen)
export const onRequestPost = async ({ request, env }: { request: Request; env: Env }) => {
  if (!env.MEDIA_SECRET) return json({ error: 'Falta MEDIA_SECRET' }, 500)
  const user = await getUser(request, env)
  if (!user) return json({ error: 'No has iniciado sesión' }, 401)
  const body = (await request.json().catch(() => ({}))) as { path?: string; paths?: string[] }
  if (Array.isArray(body.paths)) {
    // El permiso depende solo de las dos primeras carpetas: se comprueba una vez por carpeta
    const allowed = new Map<string, Promise<boolean>>()
    const urls: Record<string, string> = {}
    await Promise.all(body.paths.slice(0, 100).map(async (raw) => {
      const path = typeof raw === 'string' ? cleanPath(raw) : null
      if (!path) return
      const folder = path.split('/').slice(0, 2).join('/')
      if (!allowed.has(folder)) allowed.set(folder, canRead(env, user, path))
      if (await allowed.get(folder)) urls[raw] = await signPath(env, path)
    }))
    return json({ urls })
  }
  const path = body.path ? cleanPath(body.path) : null
  if (!path) return json({ error: 'Ruta no válida' }, 400)
  if (!(await canRead(env, user, path))) return json({ error: 'Sin permiso' }, 403)
  return json({ url: await signPath(env, path) })
}
