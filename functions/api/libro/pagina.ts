import { type Env, json } from '../../_lib'
import { coachOnly, leerPaginas } from '../../_libro'

// GET /api/libro/pagina?n=23  -> texto de una página (para abrir las citas del Experto)
export const onRequestGet = async ({ request, env }: { request: Request; env: Env }) => {
  const auth = await coachOnly(request, env)
  if ('error' in auth) return json({ error: auth.error }, auth.status)
  const n = Number(new URL(request.url).searchParams.get('n'))
  if (!Number.isInteger(n) || n < 1) return json({ error: 'Página no válida' }, 400)
  const [p] = await leerPaginas(env, auth.user.token, n, n)
  return p ? json(p) : json({ error: 'Esa página no existe' }, 404)
}
