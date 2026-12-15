import { type Env, getUser, json } from '../_lib'
import { MSG_NO_DISPONIBLE, MSG_SIN_CUPO, SISTEMA, SinCupo, cabecerasEntrenador, contextoDe, preguntarIA, textoPaginas } from '../_ia'

// POST /api/explicar  { pregunta, paginas: [n, ...] }  ->  { texto }
// "Desarrollar": desarrolla la idea de una página del libro (o varias) sobre lo que buscó el entrenador, solo con su texto.

export const onRequestPost = async ({ request, env }: { request: Request; env: Env }) => {
  const user = await getUser(request, env)
  if (!user) return json({ error: 'Inicia sesión' }, 401)
  if (!env.AI) return json({ error: 'La IA no está activada en Cloudflare' }, 500)

  const body = (await request.json().catch(() => null)) as { pregunta?: unknown; paginas?: unknown } | null
  const pregunta = typeof body?.pregunta === 'string' ? body.pregunta.trim().slice(0, 500) : ''
  const paginas = Array.isArray(body?.paginas) ? [...new Set(body.paginas.filter((n): n is number => Number.isInteger(n) && n > 0 && n < 5000))].slice(0, 6) : []
  if (!pregunta || !paginas.length) return json({ error: 'Falta la pregunta' }, 400)

  const h = await cabecerasEntrenador(env, user)
  if (!h) return json({ error: 'Solo para entrenadores' }, 403)
  const filas = await textoPaginas(env, h, paginas)
  if (!filas.length) return json({ texto: 'Esta página no tiene texto (es una imagen).' })

  try {
    const texto = await preguntarIA(env, [
      { role: 'system', content: SISTEMA },
      { role: 'user', content: `Páginas del libro:\n\n${contextoDe(filas)}\n\nBúsqueda del entrenador: ${pregunta}\n\nDesarrolla con claridad la idea que explica${paginas.length === 1 ? ' esta página' : ' estas páginas'} sobre esa búsqueda: qué dice, por qué y qué indicaciones concretas da. Solo con lo que está escrito.` },
    ])
    return json({ texto })
  } catch (e) {
    if (e instanceof SinCupo) return json({ error: MSG_SIN_CUPO }, 429)
    return json({ error: MSG_NO_DISPONIBLE, detalle: String((e as Error).message).slice(0, 300) }, 502)
  }
}
