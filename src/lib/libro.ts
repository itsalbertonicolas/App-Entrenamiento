// Carga del libro del curso en la base de datos (tabla libro_paginas, privada para cada entrenador).
// El texto se lee del visor online del libro (FlipHTML5) directamente desde el navegador.

import { must, supabase } from './supabase'

export const VISOR_POR_DEFECTO = 'https://online.fliphtml5.com/bjgav/iysf/'

/** Imagen original de una página (con sus gráficas y fotos), enlazada desde el visor online del libro. */
export const imagenPagina = (archivo: string) => `${VISOR_POR_DEFECTO}files/large/${archivo}.webp`

const CABECERA = /^(ESCUELA DE CULTURISMO NATURAL|MANUAL: EXPERTO EN CULTURISMO NATURAL|\d{1,3})$/

/** Une las líneas que el maquetado corta a mitad de frase y quita la cabecera y el número de página. Las palabras no se tocan. */
export function limpiarPagina(raw: string) {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter((l) => l && !CABECERA.test(l))
  let out = ''
  for (const l of lines) {
    if (!out) out = l
    else if (/^[a-záéíóúñü,;:.)»”]/.test(l)) out += ' ' + l
    else out += '\n' + l
  }
  return out.replace(/[ \t]{2,}/g, ' ').trim()
}

/** Primer título en mayúsculas de la página (para mostrar de qué trata). */
function tituloDe(texto: string) {
  const t = texto.split('\n').find((l) => l.length > 8 && l.length < 90 && l === l.toUpperCase() && /[A-ZÁÉÍÓÚÑ]{4}/.test(l))
  return t ? t.charAt(0) + t.slice(1).toLowerCase() : ''
}

/** Texto de cada página a partir del archivo de búsqueda del visor (var textForPages = [...]). */
export function parsearVisor(js: string): string[] {
  const start = js.indexOf('[', js.indexOf('textForPages'))
  const end = js.lastIndexOf(']')
  if (start < 0 || end <= start) throw new Error('No encuentro el texto del libro en ese enlace')
  const arr = JSON.parse(js.slice(start, end + 1)) as unknown
  if (!Array.isArray(arr) || arr.length < 10) throw new Error('El texto del libro está vacío')
  return arr.map((x) => String(x ?? ''))
}

/** Descarga el libro del visor y lo guarda página a página. Avisa del progreso con onProgress(0..1). */
export async function importarLibro(coachId: string, visor: string, onProgress: (p: number) => void) {
  const u = new URL(visor.trim() || VISOR_POR_DEFECTO)
  if (u.hostname !== 'online.fliphtml5.com') throw new Error('El enlace debe ser del visor online.fliphtml5.com')
  const raiz = u.origin + u.pathname.replace(/index\.html$/, '').replace(/\/?$/, '/')
  const r = await fetch(raiz + 'files/search/search_config.js')
  if (!r.ok) throw new Error(`No se pudo descargar el libro (${r.status})`)
  const raw = parsearVisor(await r.text())
  let ultimo = ''
  const filas = raw.map((txt, i) => {
    const texto = limpiarPagina(txt)
    const t = tituloDe(texto)
    if (t) ultimo = t
    return { coach_id: coachId, n: i + 1, titulo: t || ultimo, texto }
  })
  await must(supabase.from('libro_paginas').delete().eq('coach_id', coachId).gt('n', filas.length))
  for (let i = 0; i < filas.length; i += 40) {
    await must(supabase.from('libro_paginas').upsert(filas.slice(i, i + 40)))
    onProgress(Math.min(1, (i + 40) / filas.length))
  }
  return filas.length
}

export async function paginasCargadas() {
  const { count } = await supabase.from('libro_paginas').select('n', { count: 'exact', head: true })
  return count ?? 0
}

export async function leerPagina(n: number) {
  const { data } = await supabase.from('libro_paginas').select('n, titulo, texto, imagen').eq('n', n).maybeSingle()
  return data as { n: number; titulo: string; texto: string; imagen: string } | null
}

/** "¿Qué pone en la página 300?", "página 300", "páginas 300 a 302" -> [300, 302]. Si no pide páginas, null. */
export function pideLiteral(q: string): [number, number] | null {
  const m = q.match(/p[aá]g(?:ina)?s?\.?\s*(\d{1,3})(?:\s*(?:a|al|-|–|hasta|y)\s*(?:la\s*)?(\d{1,3}))?/i)
  if (!m) return null
  const resto = q.replace(m[0], '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  const soloPagina = /^[\s¿?¡!.,:]*(que\s+(pone|dice|hay)|dime|dicta(me)?|lee(me)?|muestra(me)?|ensena(me)?|copia|texto|literal|palabra por palabra|en|de|la|el|del|completa|entera|\s|[¿?¡!.,:])*$/.test(resto)
  if (!soloPagina) return null
  const a = Number(m[1]), b = Number(m[2] ?? m[1])
  return [Math.min(a, b), Math.min(Math.max(a, b), Math.min(a, b) + 4)]
}
