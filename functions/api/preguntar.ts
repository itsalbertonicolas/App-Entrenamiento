import { type Env, getUser, json } from '../_lib'
import { MSG_NO_DISPONIBLE, MSG_SIN_CUPO, SISTEMA, SinCupo, cabecerasEntrenador, contextoDe, preguntarIA, textoPaginas } from '../_ia'

// POST /api/preguntar  { pregunta }  ->  { texto, paginas: [n, ...] }
// La IA lee la pregunta entera del entrenador, decide en qué parte del libro está (con el índice y una búsqueda amplia)
// y responde solo con el texto de esas páginas, citándolas para que el entrenador pueda comprobarlas.

const PAGINAS_INDICE = [4, 5, 6]
const MAX_PAGINAS = 4

export const onRequestPost = async ({ request, env }: { request: Request; env: Env }) => {
  const user = await getUser(request, env)
  if (!user) return json({ error: 'Inicia sesión' }, 401)
  if (!env.AI) return json({ error: 'La IA no está activada en Cloudflare' }, 500)

  const body = (await request.json().catch(() => null)) as { pregunta?: unknown } | null
  const pregunta = typeof body?.pregunta === 'string' ? body.pregunta.trim().slice(0, 500) : ''
  if (!pregunta) return json({ error: 'Falta la pregunta' }, 400)

  const h = await cabecerasEntrenador(env, user)
  if (!h) return json({ error: 'Solo para entrenadores' }, 403)

  // 1. Material para elegir páginas: el índice del libro y las páginas que comparten palabras con la pregunta.
  const [indice, candidatas] = await Promise.all([
    textoPaginas(env, h, PAGINAS_INDICE),
    fetch(`${env.SUPABASE_URL}/rest/v1/rpc/buscar_libro`, { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ q: pregunta, k: 12 }) })
      .then((r) => r.ok ? r.json() : []) as Promise<{ n: number; titulo: string; fragmento: string }[]>,
  ])
  const lista = candidatas.map((c) => `- Página ${c.n}${c.titulo ? ` (${c.titulo})` : ''}: ${c.fragmento.replace(/\[\[|\]\]/g, '').slice(0, 300)}`).join('\n')

  try {
    const eleccion = await preguntarIA(env, [
      { role: 'system', content: 'Eres el bibliotecario del "Manual Experto en Culturismo Natural". Tu único trabajo es decidir en qué páginas del libro está la respuesta a la pregunta del entrenador.' },
      { role: 'user', content: `ÍNDICE DEL LIBRO (cada capítulo con su rango de páginas):\n${indice.map((p) => p.texto).join('\n')}\n\nPÁGINAS QUE CONTIENEN PALABRAS DE LA PREGUNTA:\n${lista || '(ninguna)'}\n\nPREGUNTA DEL ENTRENADOR: ${pregunta}\n\nPiensa de qué tema trata realmente la pregunta y elige como máximo ${MAX_PAGINAS} páginas donde es más probable que el libro lo explique. Prefiere páginas de la lista si tratan de ese tema; si no, usa el índice. Responde SOLO con JSON, sin texto extra: {"paginas": [números]}` },
    ], 800)
    const elegidas = [...new Set((/\[([\d\s,]*)\]/.exec(eleccion)?.[1] ?? '').split(',').map((x) => parseInt(x, 10)).filter((n) => n > 6 && n < 5000))].slice(0, MAX_PAGINAS)
    const paginas = elegidas.length ? elegidas : candidatas.slice(0, MAX_PAGINAS).map((c) => c.n)
    const filas = await textoPaginas(env, h, paginas)
    if (!filas.length) return json({ texto: 'No he encontrado en el libro páginas con texto sobre esto.', paginas })

    // 2. Respuesta solo con el texto de esas páginas.
    const texto = await preguntarIA(env, [
      { role: 'system', content: SISTEMA },
      { role: 'user', content: `Páginas del libro:\n\n${contextoDe(filas)}\n\nPregunta del entrenador: ${pregunta}` },
    ])
    return json({ texto, paginas: filas.map((f) => f.n) })
  } catch (e) {
    if (e instanceof SinCupo) return json({ error: MSG_SIN_CUPO, sinCupo: true }, 429)
    return json({ error: MSG_NO_DISPONIBLE, detalle: String((e as Error).message).slice(0, 300) }, 502)
  }
}
