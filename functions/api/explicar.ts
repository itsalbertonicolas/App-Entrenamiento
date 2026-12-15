import { type Env, getUser, json } from '../_lib'

// POST /api/explicar  { pregunta, paginas: [n, ...] }  ->  { texto }
// Explica una búsqueda de Experto usando SOLO el texto de las páginas del libro encontradas.
// Usa la IA gratuita de Cloudflare (Workers AI). Solo para entrenadores; cada uno lee su propia copia del libro.

// Modelos gratuitos de Workers AI, en orden de preferencia: si uno falla se prueba el siguiente.
const MODELOS = ['@cf/moonshotai/kimi-k2.5', '@cf/meta/llama-3.3-70b-instruct-fp8-fast']
const MAX_PAGINAS = 6
const MAX_CHARS_PAGINA = 4500

const SISTEMA = `Eres "Experto", un asistente que responde ÚNICAMENTE con el contenido de unas páginas del "Manual Experto en Culturismo Natural" que te da el usuario.
Reglas:
- Usa solo la información de esas páginas. No añadas conocimientos propios, ni de internet, ni opiniones, ni recomendaciones que no estén escritas en ellas.
- Si las páginas no responden a la pregunta, dilo claramente con la frase: "Las páginas encontradas no responden a esto." y no intentes responder.
- Detrás de cada afirmación pon entre paréntesis la página de donde sale, así: (pág. 52).
- Si citas cifras (series, repeticiones, porcentajes, tiempos), cópialas exactamente como están.
- Responde en español, claro y breve, sin introducciones.`

export const onRequestPost = async ({ request, env }: { request: Request; env: Env }) => {
  const user = await getUser(request, env)
  if (!user) return json({ error: 'Inicia sesión' }, 401)
  if (!env.AI) return json({ error: 'La IA no está activada en Cloudflare' }, 500)

  const body = (await request.json().catch(() => null)) as { pregunta?: unknown; paginas?: unknown } | null
  const pregunta = typeof body?.pregunta === 'string' ? body.pregunta.trim().slice(0, 500) : ''
  const paginas = Array.isArray(body?.paginas) ? [...new Set(body.paginas.filter((n): n is number => Number.isInteger(n) && n > 0 && n < 5000))].slice(0, MAX_PAGINAS) : []
  if (!pregunta || !paginas.length) return json({ error: 'Falta la pregunta' }, 400)

  const h = { apikey: env.SUPABASE_ANON, authorization: `Bearer ${user.token}` }
  const perfil = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles?id=eq.${user.id}&select=role`, { headers: h }).then((r) => r.ok ? r.json() : []) as { role?: string }[]
  if (perfil[0]?.role !== 'coach') return json({ error: 'Solo para entrenadores' }, 403)

  // La política de la tabla solo deja leer la copia del libro del propio entrenador.
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/libro_paginas?select=n,texto&n=in.(${paginas.join(',')})&order=n`, { headers: h })
  const filas = (r.ok ? await r.json() : []) as { n: number; texto: string }[]
  const conTexto = filas.filter((f) => f.texto.trim())
  if (!conTexto.length) return json({ texto: 'Las páginas encontradas no tienen texto (son imágenes).' })

  const contexto = conTexto.map((f) => `=== Página ${f.n} ===\n${f.texto.slice(0, MAX_CHARS_PAGINA)}`).join('\n\n')
  const messages = [
    { role: 'system', content: SISTEMA },
    { role: 'user', content: `Páginas del libro:\n\n${contexto}\n\nBúsqueda del entrenador: ${pregunta}\n\nDesarrolla con claridad la idea que explica${paginas.length === 1 ? ' esta página' : ' estas páginas'} sobre esa búsqueda: qué dice, por qué y qué indicaciones concretas da. Solo con lo que está escrito.` },
  ]
  let ultimoError = ''
  for (const modelo of MODELOS) {
    try {
      const out = await env.AI.run(modelo, { messages, max_tokens: 2000 })
      const texto = String(out?.choices?.[0]?.message?.content ?? out?.response ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').trim()
      if (texto) return json({ texto })
      ultimoError = 'respuesta vacía'
    } catch (e) {
      ultimoError = String((e as Error)?.message ?? e)
      if (/limit|quota|neuron|429|capacity/i.test(ultimoError)) return json({ error: 'Se ha acabado el cupo gratis de IA de hoy. Mañana vuelve a funcionar; la búsqueda sigue disponible.' }, 429)
    }
  }
  return json({ error: 'La IA no está disponible ahora mismo. Prueba en un rato.', detalle: ultimoError.slice(0, 300) }, 502)
}
