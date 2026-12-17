import { type Env, canRead, canWrite, checkSig, cleanPath, getUser, json, ownerOf } from '../../_lib'

type Ctx = { request: Request; env: Env; params: { path?: string[] } }
const keyOf = (params: Ctx['params']) => cleanPath((params.path ?? []).join('/'))
const MAX = 95 * 1024 * 1024 // límite de una petición en Cloudflare gratis: 100 MB
const MAX_TOTAL = 1024 * 1024 * 1024 // los archivos grandes se suben por trozos (hasta 1 GB)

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
  // Un archivo nunca se sobrescribe (cada subida tiene un nombre nuevo): se puede guardar hasta que caduque el enlace
  const left = Math.max(60, Number(u.searchParams.get('exp')) - Math.floor(Date.now() / 1000))
  headers.set('cache-control', `private, max-age=${left}, immutable`)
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
  if (size > MAX) return json({ error: 'El archivo es demasiado grande' }, 413)
  const u = new URL(request.url)
  const uploadId = u.searchParams.get('uploadId')
  if (uploadId) {
    // un trozo de una subida por partes
    const n = Number(u.searchParams.get('part'))
    if (!Number.isInteger(n) || n < 1 || n > 10000 || !request.body) return json({ error: 'Trozo no válido' }, 400)
    const part = await env.MEDIA.resumeMultipartUpload(key, uploadId).uploadPart(n, request.body)
    return json({ partNumber: part.partNumber, etag: part.etag })
  }
  if (await env.MEDIA.head(key)) return json({ error: 'Ya existe' }, 409)
  await env.MEDIA.put(key, request.body, { httpMetadata: { contentType: request.headers.get('content-type') ?? 'application/octet-stream' } })
  return json({ path: key })
}

// POST /api/media/<ruta>?mpu=create&size=N  -> { uploadId }
// POST /api/media/<ruta>?mpu=complete&uploadId=…  (cuerpo = { parts }) -> { path }
// POST /api/media/<ruta>?mpu=abort&uploadId=…
export const onRequestPost = async ({ request, env, params }: Ctx) => {
  const key = keyOf(params)
  if (!key) return json({ error: 'Ruta no válida' }, 400)
  const user = await getUser(request, env)
  if (!user) return json({ error: 'No has iniciado sesión' }, 401)
  if (!(await canWrite(env, user, key))) return json({ error: 'Sin permiso' }, 403)
  const u = new URL(request.url)
  const op = u.searchParams.get('mpu')
  if (op === 'copy') {
    // copia un archivo del mismo cliente (p. ej. el vídeo de técnica dentro de su corrección)
    const from = cleanPath(u.searchParams.get('from') ?? '')
    if (!from || ownerOf(from) !== ownerOf(key) || !(await canRead(env, user, from))) return json({ error: 'Sin permiso' }, 403)
    if (await env.MEDIA.head(key)) return json({ error: 'Ya existe' }, 409)
    const obj = await env.MEDIA.get(from)
    if (!obj) return json({ error: 'El vídeo original ya no existe' }, 404)
    await env.MEDIA.put(key, obj.body, { httpMetadata: obj.httpMetadata })
    return json({ path: key })
  }
  if (op === 'create') {
    if (Number(u.searchParams.get('size') ?? 0) > MAX_TOTAL) return json({ error: 'El archivo es demasiado grande (máx. 1 GB)' }, 413)
    if (await env.MEDIA.head(key)) return json({ error: 'Ya existe' }, 409)
    const mpu = await env.MEDIA.createMultipartUpload(key, { httpMetadata: { contentType: u.searchParams.get('type') || 'application/octet-stream' } })
    return json({ uploadId: mpu.uploadId })
  }
  const uploadId = u.searchParams.get('uploadId')
  if (!uploadId) return json({ error: 'Falta uploadId' }, 400)
  const mpu = env.MEDIA.resumeMultipartUpload(key, uploadId)
  if (op === 'abort') { await mpu.abort().catch(() => {}); return json({ ok: true }) }
  if (op === 'complete') {
    const { parts } = (await request.json()) as { parts: { partNumber: number; etag: string }[] }
    const obj = await mpu.complete(parts)
    if (obj.size > MAX_TOTAL) { await env.MEDIA.delete(key); return json({ error: 'El archivo es demasiado grande (máx. 1 GB)' }, 413) }
    return json({ path: key })
  }
  return json({ error: 'Operación no válida' }, 400)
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
