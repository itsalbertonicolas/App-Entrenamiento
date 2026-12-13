import { type Env, canWrite, checkSig, cleanPath, getUser, json } from '../../_lib'

type Ctx = { request: Request; env: Env; params: { path?: string[] } }
const keyOf = (params: Ctx['params']) => cleanPath((params.path ?? []).join('/'))
const MAX = 100 * 1024 * 1024

// GET /api/media/<ruta>?exp=…&sig=…  -> el archivo (admite Range para vídeos y audios)
export const onRequestGet = async ({ request, env, params }: Ctx) => {
  const key = keyOf(params)
  const u = new URL(request.url)
  if (!key || !env.MEDIA_SECRET || !(await checkSig(env, key, u.searchParams.get('exp'), u.searchParams.get('sig')))) return new Response('No autorizado', { status: 403 })
  const obj = await env.MEDIA.get(key, { range: request.headers, onlyIf: request.headers })
  if (!obj) return new Response('No encontrado', { status: 404 })
  const headers = new Headers()
  obj.writeHttpMetadata(headers)
  headers.set('etag', obj.httpEtag)
  headers.set('accept-ranges', 'bytes')
  headers.set('cache-control', 'private, max-age=3600')
  if (!('body' in obj) || !obj.body) return new Response(null, { status: 304, headers })
  if (obj.range && request.headers.has('range')) {
    const r = obj.range as { offset?: number; length?: number; suffix?: number }
    const start = r.suffix != null ? obj.size - r.suffix : r.offset ?? 0
    const len = r.suffix != null ? r.suffix : r.length ?? obj.size - start
    headers.set('content-range', `bytes ${start}-${start + len - 1}/${obj.size}`)
    headers.set('content-length', String(len))
    return new Response(obj.body, { status: 206, headers })
  }
  headers.set('content-length', String(obj.size))
  return new Response(obj.body, { headers })
}

// PUT /api/media/<ruta>  (cuerpo = archivo)
export const onRequestPut = async ({ request, env, params }: Ctx) => {
  const key = keyOf(params)
  if (!key) return json({ error: 'Ruta no válida' }, 400)
  const user = await getUser(request, env)
  if (!user) return json({ error: 'No has iniciado sesión' }, 401)
  if (!(await canWrite(env, user, key))) return json({ error: 'Sin permiso' }, 403)
  const size = Number(request.headers.get('content-length') ?? 0)
  if (size > MAX) return json({ error: 'El archivo es demasiado grande (máx. 100 MB)' }, 413)
  if (await env.MEDIA.head(key)) return json({ error: 'Ya existe' }, 409)
  await env.MEDIA.put(key, request.body, { httpMetadata: { contentType: request.headers.get('content-type') ?? 'application/octet-stream' } })
  return json({ path: key })
}

// DELETE /api/media/<ruta>
export const onRequestDelete = async ({ request, env, params }: Ctx) => {
  const key = keyOf(params)
  if (!key) return json({ error: 'Ruta no válida' }, 400)
  const user = await getUser(request, env)
  if (!user) return json({ error: 'No has iniciado sesión' }, 401)
  if (!(await canWrite(env, user, key))) return json({ error: 'Sin permiso' }, 403)
  await env.MEDIA.delete(key)
  return json({ ok: true })
}
