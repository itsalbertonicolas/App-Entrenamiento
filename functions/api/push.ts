import { type Env, json } from '../_lib'
import { type PushSub, sendPush } from '../_push'

// GET /api/push  ->  { publicKey }  (la app la necesita para suscribir el móvil)
export const onRequestGet = async ({ env }: { env: Env }) =>
  env.VAPID_PUBLIC && env.VAPID_PRIVATE ? json({ publicKey: env.VAPID_PUBLIC }) : json({ error: 'Faltan VAPID_PUBLIC y VAPID_PRIVATE en Cloudflare' }, 503)

// POST /api/push  { id }  — lo llama Supabase al guardar un aviso (ver supabase/migrations/0014_notificaciones_push.sql).
// No necesita clave: push_take solo entrega los datos de un aviso recién creado y una sola vez.
export const onRequestPost = async ({ request, env }: { request: Request; env: Env }) => {
  if (!env.VAPID_PUBLIC || !env.VAPID_PRIVATE) return json({ error: 'Faltan VAPID_PUBLIC y VAPID_PRIVATE en Cloudflare' }, 500)
  const { id } = (await request.json().catch(() => ({}))) as { id?: string }
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Falta el id' }, 400)
  const rpc = (fn: string, args: unknown) => fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST', headers: { apikey: env.SUPABASE_ANON, authorization: `Bearer ${env.SUPABASE_ANON}`, 'content-type': 'application/json' }, body: JSON.stringify(args),
  })
  const r = await rpc('push_take', { p_id: id })
  const n = r.ok ? ((await r.json()) as { title: string; body: string | null; link: string | null; subs: PushSub[] } | null) : null
  if (!n) return json({ sent: 0 })
  const vapid = { publicKey: env.VAPID_PUBLIC, privateD: env.VAPID_PRIVATE, subject: new URL(request.url).origin }
  const gone: string[] = []
  let sent = 0
  await Promise.all(n.subs.map(async (s) => {
    try {
      const status = await sendPush(s, { title: n.title, body: n.body ?? '', link: n.link ?? '/' }, vapid)
      if (status === 404 || status === 410) gone.push(s.endpoint)
      else if (status < 300) sent++
    } catch { /* un móvil que falla no frena a los demás */ }
  }))
  if (gone.length) await rpc('push_gone', { p_id: id, p_endpoints: gone })
  return json({ sent, gone: gone.length })
}
