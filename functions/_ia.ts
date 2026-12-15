// IA gratuita de Cloudflare (Workers AI) para Experto: solo puede usar el texto de las páginas del libro que se le pasan.
import type { Env } from './_lib'

// Modelos gratuitos, en orden de preferencia: si uno falla se prueba el siguiente.
const MODELOS = ['@cf/moonshotai/kimi-k2.5', '@cf/meta/llama-3.3-70b-instruct-fp8-fast']
export const MAX_CHARS_PAGINA = 4500

export const SISTEMA = `Eres "Experto", un asistente que responde ÚNICAMENTE con el contenido de unas páginas del "Manual Experto en Culturismo Natural" que te da el usuario.
Reglas:
- Usa solo la información de esas páginas. No añadas conocimientos propios, ni de internet, ni opiniones, ni recomendaciones que no estén escritas en ellas.
- Si las páginas no responden a la pregunta, dilo claramente con la frase: "Las páginas encontradas no responden a esto." y no intentes responder.
- Detrás de cada afirmación pon entre paréntesis la página de donde sale, así: (pág. 52).
- Si citas cifras (series, repeticiones, porcentajes, tiempos), cópialas exactamente como están.
- Responde en español, claro y breve, sin introducciones.`

export class SinCupo extends Error {}

/** Llama a la IA con los mensajes dados. Lanza SinCupo si se ha acabado el cupo gratis del día. */
export async function preguntarIA(env: Env, messages: { role: string; content: string }[], maxTokens = 2000): Promise<string> {
  let ultimo = ''
  for (const modelo of MODELOS) {
    try {
      const out = await env.AI.run(modelo, { messages, max_tokens: maxTokens })
      const texto = String(out?.choices?.[0]?.message?.content ?? out?.response ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').trim()
      if (texto) return texto
      ultimo = 'respuesta vacía'
    } catch (e) {
      ultimo = String((e as Error)?.message ?? e)
      if (/limit|quota|neuron|429|capacity/i.test(ultimo)) throw new SinCupo(ultimo)
    }
  }
  throw new Error(ultimo)
}

/** Usuario entrenador de la petición (cabeceras para leer su copia del libro), o un error para devolver. */
export async function cabecerasEntrenador(env: Env, user: { id: string; token: string }) {
  const h = { apikey: env.SUPABASE_ANON, authorization: `Bearer ${user.token}` }
  const perfil = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles?id=eq.${user.id}&select=role`, { headers: h }).then((r) => r.ok ? r.json() : []) as { role?: string }[]
  return perfil[0]?.role === 'coach' ? h : null
}

/** Texto de varias páginas del libro del entrenador (la política de la tabla solo deja leer su propia copia). */
export async function textoPaginas(env: Env, h: Record<string, string>, paginas: number[]) {
  if (!paginas.length) return []
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/libro_paginas?select=n,texto&n=in.(${paginas.join(',')})&order=n`, { headers: h })
  return ((r.ok ? await r.json() : []) as { n: number; texto: string }[]).filter((f) => f.texto.trim())
}

export const contextoDe = (filas: { n: number; texto: string }[]) =>
  filas.map((f) => `=== Página ${f.n} ===\n${f.texto.slice(0, MAX_CHARS_PAGINA)}`).join('\n\n')

export const MSG_SIN_CUPO = 'Se ha acabado el cupo gratis de IA de hoy. Mañana vuelve a funcionar.'
export const MSG_NO_DISPONIBLE = 'La IA no está disponible ahora mismo. Prueba en un rato.'
