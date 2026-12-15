import Anthropic from '@anthropic-ai/sdk'
import { type Env, json } from '../_lib'
import { type Pagina, buscarPaginas, coachOnly, leerPaginas, totalPaginas } from '../_libro'

// POST /api/experto  { mensajes: [{ role: 'user' | 'assistant', text }] }
//   -> { bloques: [{ text, paginas: number[] }], paginas_consultadas: number[] }
// El "Experto" responde SOLO con el libro del curso: busca en sus páginas, cita las frases y nunca usa internet.

type Msg = { role: 'user' | 'assistant'; text: string }

const MODEL = 'claude-opus-5-5'
const MAX_VUELTAS = 8

const SISTEMA = `Eres "Experto", el asistente del entrenador Alberto. Tu ÚNICA fuente de conocimiento es el libro "Manual Experto en Culturismo Natural" (Escuela de Culturismo Natural), al que accedes con las herramientas buscar_en_libro y leer_paginas.

Reglas, sin excepciones:
1. Responde solo con lo que dicen las páginas del libro que hayas leído con las herramientas en esta conversación. No uses tu conocimiento general, ni estudios, autores, cifras o recomendaciones que no aparezcan en esas páginas, aunque los conozcas.
2. Antes de responder, busca siempre. Haz varias búsquedas con sinónimos y términos que usaría el libro, y lee las páginas vecinas cuando un tema siga en la página siguiente. Usa el índice (páginas 4 a 6) para saber en qué capítulo está cada tema.
3. Si después de buscar el libro no trata la pregunta, dilo claramente ("El libro no trata esto" o "El libro no lo concreta") y, si lo hay, indica lo más cercano que sí dice. No rellenes huecos ni supongas.
4. No interpretes ni opines. Cuando sea posible, cita literalmente las frases del libro. No des alternativas, ni consejos propios, ni contenido de internet.
5. Si el libro presenta varias posturas o matices, recógelos tal como los presenta.
6. Si la información estaba en una tabla o gráfico que no aparece en el texto, avisa de que esa parte del libro es una imagen y no puedes leerla.
7. Responde en español, claro y ordenado, sin rodeos. Indica siempre las páginas.`

const TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: 'buscar_en_libro',
    description: 'Busca en el texto completo del libro y devuelve las páginas más relevantes (texto íntegro). Usa palabras que aparecerían en el libro; prueba sinónimos si no encuentras lo que buscas.',
    input_schema: { type: 'object', properties: { consulta: { type: 'string', description: 'Palabras clave en español' } }, required: ['consulta'], additionalProperties: false },
    strict: true,
  },
  {
    name: 'leer_paginas',
    description: 'Lee el texto íntegro de un rango de páginas del libro (como máximo 6 por llamada). Útil para leer una página concreta, las páginas vecinas o un capítulo según el índice.',
    input_schema: { type: 'object', properties: { desde: { type: 'integer' }, hasta: { type: 'integer' } }, required: ['desde', 'hasta'], additionalProperties: false },
    strict: true,
  },
]

const comoResultado = (p: Pagina): Anthropic.Beta.BetaSearchResultBlockParam => ({
  type: 'search_result',
  source: `pagina-${p.n}`,
  title: `Página ${p.n}${p.titulo ? ' · ' + p.titulo : ''}`,
  content: [{ type: 'text', text: p.texto || '(Página sin texto: solo imágenes)' }],
  citations: { enabled: true },
})

export const onRequestPost = async ({ request, env }: { request: Request; env: Env & { ANTHROPIC_API_KEY?: string } }) => {
  const auth = await coachOnly(request, env)
  if ('error' in auth) return json({ error: auth.error }, auth.status)
  if (!env.ANTHROPIC_API_KEY) return json({ error: 'Falta la clave ANTHROPIC_API_KEY en Cloudflare' }, 500)
  const token = auth.user.token

  const { mensajes } = (await request.json().catch(() => ({}))) as { mensajes?: Msg[] }
  const hist = (mensajes ?? []).filter((m) => (m.role === 'user' || m.role === 'assistant') && m.text?.trim()).slice(-12)
  if (!hist.length || hist[hist.length - 1]!.role !== 'user') return json({ error: 'Falta la pregunta' }, 400)

  const total = await totalPaginas(env, token)
  if (!total) return json({ error: 'El libro aún no está cargado. Cárgalo desde Experto → Libro.' }, 409)
  const indice = (await leerPaginas(env, token, 4, 6)).map((p) => `[Página ${p.n}]\n${p.texto}`).join('\n\n')

  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })
  const messages: Anthropic.Beta.BetaMessageParam[] = hist.map((m) => ({ role: m.role, content: m.text }))
  const consultadas = new Set<number>()

  try {
    for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta++) {
      const ultima = vuelta === MAX_VUELTAS - 1
      const res = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium' },
        system: [
          { type: 'text', text: SISTEMA },
          { type: 'text', text: `El libro tiene ${total} páginas. Índice del libro:\n\n${indice}`, cache_control: { type: 'ephemeral' } },
        ],
        tools: TOOLS,
        tool_choice: ultima ? { type: 'none' } : { type: 'auto' },
        messages,
      })

      if (res.stop_reason === 'refusal') return json({ error: 'No he podido responder a esa pregunta.' }, 422)
      if (res.stop_reason !== 'tool_use') {
        const bloques = res.content.flatMap((b) => {
          if (b.type !== 'text') return []
          const paginas = [...new Set((b.citations ?? []).flatMap((c) => (c.type === 'search_result_location' ? [Number(c.source.replace('pagina-', ''))] : [])))]
          return [{ text: b.text, paginas }]
        })
        return json({ bloques, paginas_consultadas: [...consultadas].sort((a, b) => a - b) })
      }

      messages.push({ role: 'assistant', content: res.content as Anthropic.Beta.BetaContentBlockParam[] })
      const resultados: Anthropic.Beta.BetaToolResultBlockParam[] = []
      for (const b of res.content) {
        if (b.type !== 'tool_use') continue
        const input = b.input as { consulta?: string; desde?: number; hasta?: number }
        let paginas: Pagina[] = []
        if (b.name === 'buscar_en_libro' && typeof input.consulta === 'string') {
          paginas = await buscarPaginas(env, token, input.consulta, 6)
        } else if (b.name === 'leer_paginas' && Number.isInteger(input.desde) && Number.isInteger(input.hasta)) {
          const desde = Math.max(1, Math.min(input.desde!, input.hasta!))
          paginas = await leerPaginas(env, token, desde, Math.min(total, desde + 5, Math.max(input.desde!, input.hasta!)))
        } else {
          resultados.push({ type: 'tool_result', tool_use_id: b.id, content: 'Entrada no válida', is_error: true })
          continue
        }
        paginas.forEach((p) => consultadas.add(p.n))
        resultados.push({
          type: 'tool_result',
          tool_use_id: b.id,
          content: paginas.length ? paginas.map(comoResultado) : 'No hay páginas que coincidan. Prueba otras palabras o consulta el índice.',
        })
      }
      messages.push({ role: 'user', content: resultados })
    }
    return json({ error: 'La búsqueda se ha alargado demasiado. Prueba a concretar la pregunta.' }, 504)
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return json({ error: 'La clave de Anthropic no es válida' }, 500)
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'Demasiadas preguntas seguidas. Espera un momento.' }, 429)
    if (e instanceof Anthropic.APIError) return json({ error: `Error del servicio de IA (${e.status})` }, 502)
    return json({ error: (e as Error).message }, 500)
  }
}
