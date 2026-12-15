// Acceso al libro del curso (tabla libro_paginas de Supabase) desde las funciones de /api/experto.
// Se consulta con el token del propio entrenador, así que las reglas de la base de datos deciden qué puede leer.

import { type Env, getUser } from './_lib'

export type Pagina = { n: number; titulo: string; texto: string }

/** Solo el entrenador puede usar el Experto. */
export async function coachOnly(req: Request, env: Env) {
  const user = await getUser(req, env)
  if (!user) return { error: 'No has iniciado sesión', status: 401 } as const
  const rows = await rest<{ role?: string }[]>(env, user.token, `profiles?id=eq.${user.id}&select=role`)
  if (rows?.[0]?.role !== 'coach') return { error: 'Solo para el entrenador', status: 403 } as const
  return { user } as const
}

async function rest<T>(env: Env, token: string, path: string, body?: unknown): Promise<T | null> {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { apikey: env.SUPABASE_ANON, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  return r.ok ? ((await r.json()) as T) : null
}

/** Páginas más relevantes para una consulta (búsqueda de texto completo en español). */
export async function buscarPaginas(env: Env, token: string, q: string, k = 6) {
  return (await rest<Pagina[]>(env, token, 'rpc/buscar_libro', { q, k })) ?? []
}

/** Páginas desde-hasta (ambas incluidas). */
export async function leerPaginas(env: Env, token: string, desde: number, hasta: number) {
  return (await rest<Pagina[]>(env, token, `libro_paginas?select=n,titulo,texto&n=gte.${desde}&n=lte.${hasta}&order=n`)) ?? []
}

export async function totalPaginas(env: Env, token: string) {
  const r = await rest<{ n: number }[]>(env, token, 'libro_paginas?select=n&order=n.desc&limit=1')
  return r?.[0]?.n ?? 0
}
