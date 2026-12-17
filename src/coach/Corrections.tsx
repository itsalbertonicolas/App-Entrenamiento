import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { must, supabase, signedUrl, removeMedia, copyMedia } from '../lib/supabase'
import { useSession } from '../lib/session'
import { longDate, num, shortDate, cap } from '../lib/format'
import { Loading } from '../ui/bits'
import { useToast } from '../ui/Toast'
import { Icon } from '../ui/Icon'
import CorrectionStudio from './CorrectionStudio'
import { VideoBox, type TechVideo } from '../athlete/LogView'

type Log = { id: string; performed_at: string; athlete_id: string; profiles: { full_name: string }; workouts: { name: string } | null; corrections: { id: string }[]; technique_videos?: { exercise_id: string | null }[] }
type SetLog = { id: string; exercise_id: string; set_number: number; weight: number | null; reps: number | null; rir: number | null; notes: string | null; exercises: { name: string; video_url: string | null } }
type Corr = { id: string; exercise_id: string; body: string; seen_at: string | null; video_path: string | null }

/** Texto de la corrección rápida (botón «👌 Correcta»). */
const QUICK_OK = '👌 ¡Técnica correcta! Sigue así.'

export default function Corrections() {
  const { profile } = useSession()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const [logs, setLogs] = useState<Log[] | null>(null)
  const [onlyPending, setOnlyPending] = useState(() => !params.get('cliente'))
  const sel = params.get('log')
  const client = params.get('cliente') // en «Todos»: cliente elegido
  const [clients, setClients] = useState<{ id: string; name: string; corrections: number; videos: number }[] | null>(null)
  const [sets, setSets] = useState<SetLog[]>([])
  const [corr, setCorr] = useState<Corr[]>([])
  const [editing, setEditing] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [videos, setVideos] = useState<TechVideo[]>([])
  const [studio, setStudio] = useState<{ v: TechVideo; src: string } | null>(null)

  const loadLogs = useCallback(async () => {
    let q = supabase.from('workout_logs').select('id, performed_at, athlete_id, profiles(full_name), workouts(name), corrections(id), technique_videos(exercise_id)').order('performed_at', { ascending: false })
    if (client) q = q.eq('athlete_id', client)
    const { data } = await q.limit(client ? 300 : 60)
    setLogs((data ?? []) as never)
  }, [client])
  useEffect(() => { loadLogs() }, [loadLogs])

  // «Todos»: primero la lista de clientes, con cuántas correcciones lleva cada uno
  const loadClients = useCallback(async () => {
    if (!profile) return
    const [{ data: ps }, { data: ls }] = await Promise.all([
      supabase.from('profiles').select('id, full_name').eq('coach_id', profile.id).neq('id', profile.id).order('full_name'),
      supabase.from('workout_logs').select('athlete_id, corrections(id), technique_videos(id)').limit(5000),
    ])
    const count = new Map<string, { c: number; v: number }>()
    for (const l of (ls ?? []) as { athlete_id: string; corrections: unknown[]; technique_videos: unknown[] }[]) {
      const x = count.get(l.athlete_id) ?? { c: 0, v: 0 }
      x.c += l.corrections.length; x.v += l.technique_videos.length
      count.set(l.athlete_id, x)
    }
    setClients(((ps ?? []) as { id: string; full_name: string }[]).map((p) => ({ id: p.id, name: p.full_name, corrections: count.get(p.id)?.c ?? 0, videos: count.get(p.id)?.v ?? 0 })))
  }, [profile])
  useEffect(() => { if (!onlyPending) loadClients() }, [onlyPending, loadClients])

  const loadLog = useCallback(async () => {
    if (!sel) return
    setSets(await must(supabase.from('set_logs').select('*, exercises!set_logs_exercise_id_fkey(name, video_url)').eq('log_id', sel).order('set_number')) as SetLog[])
    setCorr(await must(supabase.from('corrections').select('*').eq('log_id', sel)) as Corr[])
    setVideos(await must(supabase.from('technique_videos').select('*').eq('log_id', sel).gt('expires_at', new Date().toISOString()).order('created_at')) as TechVideo[])
  }, [sel])

  async function openStudio(v: TechVideo) {
    const src = await signedUrl(v.path)
    if (!src) return toast('No se pudo abrir el vídeo')
    setStudio({ v, src })
  }
  const videoCard = (v: TechVideo) => (
    <div key={v.id} className="stack" style={{ ['--gap' as string]: '8px', background: 'var(--bg)', borderRadius: 14, padding: 10 }}>
      <VideoBox path={v.path} />
      <button className="btn sm" onClick={() => openStudio(v)}><Icon name="edit" size={16} /> Corregir en vídeo</button>
    </div>
  )
  useEffect(() => { loadLog(); setEditing(null) }, [loadLog])

  async function save(exId: string) {
    if (!text.trim()) return toast('Escribe la corrección')
    await must(supabase.from('corrections').insert({ log_id: sel, exercise_id: exId, coach_id: profile!.id, body: text.trim() }))
    const who = logs?.find((l) => l.id === sel)?.profiles.full_name.split(' ')[0]
    toast(`Corrección guardada. ${who ?? 'El cliente'} recibirá una notificación.`)
    setEditing(null); setText(''); loadLog(); loadLogs()
  }

  /** Corrección rápida: técnica correcta, sin escribir nada. Sin exId, para todos los ejercicios que aún no tienen corrección. */
  const [quick, setQuick] = useState(false)
  async function quickOk(exIds: string[]) {
    const log = logs?.find((l) => l.id === sel)
    if (!exIds.length || !sel || !log) return
    setQuick(true)
    try {
      const rows = await must(supabase.from('corrections').insert(exIds.map((id) => ({ log_id: sel, exercise_id: id, coach_id: profile!.id, body: QUICK_OK }))).select('id, exercise_id')) as { id: string; exercise_id: string }[]
      // También al chat del cliente: su vídeo con el mensaje debajo (o solo texto si ese ejercicio no tenía vídeo)
      const exName = (id: string) => byEx.get(id)?.[0]?.exercises.name ?? 'Ejercicio'
      const noVideo: { id: string; exercise_id: string }[] = []
      for (const r of rows) {
        const v = [...videos].reverse().find((x) => x.exercise_id === r.exercise_id)
        if (!v) { noVideo.push(r); continue }
        const ext = (v.path.split('.').pop() || 'mp4').replace(/[^\w]/g, '')
        const path = await copyMedia(v.path, `correccion/${log.athlete_id}/${Date.now()}/video.${ext}`).catch(() => v.path)
        await must(supabase.from('messages').insert({ athlete_id: log.athlete_id, sender_id: profile!.id, kind: 'video', media_path: path, body: `${QUICK_OK} · ${exName(r.exercise_id)}`, correction_id: r.id }))
      }
      if (noVideo.length) {
        await must(supabase.from('messages').insert({ athlete_id: log.athlete_id, sender_id: profile!.id, kind: 'text',
          body: `👌 ¡Técnica correcta en ${noVideo.map((r) => exName(r.exercise_id)).join(', ')}! Sigue así.`, correction_id: noVideo[0]!.id }))
      }
      toast(`👌 Enviado al chat de ${log.profiles.full_name.split(' ')[0]}.`)
      setEditing(null); loadLog(); loadLogs()
    } catch (e) { toast((e as Error).message) } finally { setQuick(false) }
  }

  /** Quita el entreno de Correcciones: borra sus vídeos de técnica y sus correcciones (las series del cliente no se tocan). */
  async function removeLog(l: Log) {
    if (!window.confirm(`¿Eliminar los vídeos y correcciones de «${l.workouts?.name ?? 'Entrenamiento'}» de ${l.profiles.full_name}? No se puede deshacer.`)) return false
    try {
      const vs = await must(supabase.from('technique_videos').select('id, path').eq('log_id', l.id)) as { id: string; path: string }[]
      const cs = await must(supabase.from('corrections').select('id, video_path').eq('log_id', l.id)) as { id: string; video_path: string | null }[]
      await must(supabase.from('corrections').delete().eq('log_id', l.id))
      await must(supabase.from('technique_videos').delete().eq('log_id', l.id))
      await Promise.all([...vs.map((v) => v.path), ...cs.flatMap((c) => (c.video_path ? [c.video_path] : []))].map((p) => removeMedia(p).catch(() => {})))
      setLogs((all) => all?.filter((x) => x.id !== l.id) ?? null)
      if (sel === l.id) setParams(client ? { cliente: client } : {})
      if (!onlyPending) loadClients()
      toast('Eliminado')
      return true
    } catch (e) { toast((e as Error).message); return false }
  }

  if (!logs) return <Loading />
  // Pendientes: entrenos con vídeos de técnica (de un ejercicio) que aún no tienen corrección
  // Todos: entrenos con vídeos o con correcciones (cualquier otro entreno se abre desde la ficha del cliente)
  const visible = logs.filter((l) => l.id === sel || (onlyPending
    ? !l.corrections.length && !!l.technique_videos?.some((v) => v.exercise_id)
    : l.corrections.length > 0 || !!l.technique_videos?.length))
  const cur = logs.find((l) => l.id === sel)
  const byEx = new Map<string, SetLog[]>()
  sets.forEach((s) => byEx.set(s.exercise_id, [...(byEx.get(s.exercise_id) ?? []), s]))

  return (
    <div className="stack enter" style={{ ['--gap' as string]: '18px' }}>
      <div className="row between wrap">
        <h1 className="display h1">Correcciones</h1>
        <div className="seg"><button aria-pressed={onlyPending} onClick={() => { setOnlyPending(true); setParams({}) }}>Pendientes</button><button aria-pressed={!onlyPending} onClick={() => { setOnlyPending(false); setParams({}) }}>Todos</button></div>
      </div>
      <div className="row wrap" style={{ alignItems: 'flex-start', ['--gap' as string]: '18px' }}>
        <div className={`stack ${sel ? 'hide-mobile' : ''}`} style={{ flex: '1 1 260px', ['--gap' as string]: '8px' }}>
          {!onlyPending && !client && !sel ? (
            <>
              {!clients ? <Loading /> : clients.length === 0 ? <div className="card empty">Aún no tienes clientes.</div> : clients.map((c) => (
                <button key={c.id} className="row between press" onClick={() => setParams({ cliente: c.id })}
                  style={{ width: '100%', textAlign: 'left', borderRadius: 16, padding: 14, background: '#fff', color: 'var(--ink)', ['--gap' as string]: '10px' }}>
                  <span className="stack" style={{ ['--gap' as string]: '2px', minWidth: 0 }}>
                    <strong style={{ fontSize: 14 }}>{c.name}</strong>
                    <span className="small mute">{c.corrections} {c.corrections === 1 ? 'corrección' : 'correcciones'}{c.videos ? ` · 🎥 ${c.videos} ${c.videos === 1 ? 'vídeo' : 'vídeos'}` : ''}</span>
                  </span>
                  <span className="mute" aria-hidden="true">›</span>
                </button>
              ))}
            </>
          ) : (<>
          {!onlyPending && client && (
            <div className="row between" style={{ ['--gap' as string]: '8px' }}>
              <button className="back-link press" onClick={() => setParams({})}><Icon name="back" size={18} />Todos los clientes</button>
              <span className="small" style={{ fontWeight: 700 }}>{clients?.find((c) => c.id === client)?.name ?? ''} · {logs.reduce((a, l) => a + l.corrections.length, 0)} correcciones</span>
            </div>
          )}
          {visible.length === 0 && <div className="card empty">{onlyPending ? 'No hay vídeos de técnica pendientes. ¡Bien!' : 'Este cliente aún no tiene vídeos ni correcciones.'}</div>}
          {visible.map((l) => (
            <SwipeRow key={l.id} onDelete={() => removeLog(l)}>
            <button className="stack press" onClick={() => setParams(client ? { cliente: client, log: l.id } : { log: l.id })}
              style={{ width: '100%', textAlign: 'left', borderRadius: 16, padding: 14, ['--gap' as string]: '4px', background: l.id === sel ? 'var(--blue)' : '#fff', color: l.id === sel ? '#fff' : 'var(--ink)' }}>
              <span className="row between"><strong style={{ fontSize: 14 }}>{l.profiles.full_name}</strong><span className="tiny" style={{ fontWeight: 700 }}>{l.corrections.length ? 'Corregido' : l.technique_videos?.some((v) => v.exercise_id) ? 'Pendiente' : ''}</span></span>
              <span className="small" style={{ opacity: .75 }}>{l.workouts?.name ?? 'Entrenamiento'} · {shortDate(l.performed_at)}{l.technique_videos?.length ? ` · 🎥 ${l.technique_videos.length} vídeo${l.technique_videos.length > 1 ? 's' : ''}` : ''}</span>
            </button>
            </SwipeRow>
          ))}
          {visible.length > 0 && <span className="tiny mute" style={{ textAlign: 'center' }}>Desliza a la izquierda para eliminar</span>}
          </>)}
        </div>
        {cur && (
          <div className="stack" style={{ flex: '3 1 420px', minWidth: 0, ['--gap' as string]: '12px' }} key={sel}>
            <button className="back-link press hide-desktop" onClick={() => setParams(client ? { cliente: client } : {})}><Icon name="back" size={18} />Volver</button>
            <div className="stack" style={{ ['--gap' as string]: '2px' }}><strong style={{ fontSize: 18 }}>{cur.profiles.full_name} · {cur.workouts?.name ?? 'Entrenamiento'}</strong>
              <span className="small mute">{cap(longDate(cur.performed_at))}</span></div>
            {(() => {
              const left = [...byEx.keys()].filter((id) => !corr.some((x) => x.exercise_id === id))
              return left.length > 1 && (
                <button className="btn" disabled={quick} onClick={() => quickOk(left)} style={{ alignSelf: 'flex-start', background: '#16A34A' }}>
                  👌 Todo correcto ({left.length} ejercicios)
                </button>
              )
            })()}
            {byEx.size === 0 && <div className="card empty small">Este entreno no tiene series registradas.</div>}
            {[...byEx.entries()].map(([exId, list]) => {
              const c = corr.filter((x) => x.exercise_id === exId)
              return (
                <section key={exId} className="card stack enter">
                  <div className="row between wrap">
                    <strong>{list[0]!.exercises.name}</strong>
                    {editing !== exId && (
                      <span className="row" style={{ ['--gap' as string]: '6px' }}>
                        {!c.some((x) => x.body === QUICK_OK) && <button className="btn sm" disabled={quick} onClick={() => quickOk([exId])} style={{ background: '#16A34A' }}>👌 Correcta</button>}
                        <button className="btn sm ghost" onClick={() => { setEditing(exId); setText('') }}>{c.length ? 'Añadir corrección' : 'Corregir'}</button>
                      </span>
                    )}
                  </div>
                  <div className="row wrap" style={{ ['--gap' as string]: '6px' }}>
                    {list.map((s) => <span key={s.id} className="small" style={{ background: 'var(--bg)', borderRadius: 10, padding: '8px 10px' }}>S{s.set_number}: {num(s.weight)} kg × {s.reps ?? '—'}{s.rir != null ? ` · RIR ${num(s.rir)}` : ''}</span>)}
                  </div>
                  {list[0]!.notes && <span className="small mute">Nota del cliente: “{list[0]!.notes}”</span>}
                  {videos.filter((v) => v.exercise_id === exId).map(videoCard)}
                  {c.map((x) => (
                    <div key={x.id} className="small stack" style={{ ['--gap' as string]: '8px', background: 'var(--blue-soft)', color: 'var(--blue-deep)', padding: '10px 12px', borderRadius: 12 }}>
                      <span>Tu corrección: {x.body} {x.seen_at && <em className="tiny">· vista</em>}</span>
                      {x.video_path && <VideoBox path={x.video_path} />}
                    </div>
                  ))}
                  {editing === exId && (
                    <div className="stack pop">
                      <label className="label" htmlFor={'c-' + exId}>Corrección para el cliente</label>
                      <textarea id={'c-' + exId} className="input" rows={3} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
                      <div className="row" style={{ justifyContent: 'flex-end' }}>
                        <button className="btn sm ghost" onClick={() => setEditing(null)}>Cancelar</button>
                        <button className="btn sm" onClick={() => save(exId)}>Guardar y notificar</button>
                      </div>
                    </div>
                  )}
                </section>
              )
            })}
            {videos.some((v) => !v.exercise_id || !byEx.has(v.exercise_id)) && (
              <section className="card stack enter">
                <strong>Vídeos sin ejercicio asignado</strong>
                <span className="small mute">Se subieron antes de que cada vídeo tuviera que ir con su ejercicio.</span>
                {videos.filter((v) => !v.exercise_id || !byEx.has(v.exercise_id)).map(videoCard)}
              </section>
            )}
          </div>
        )}
      </div>
      {studio && cur && (
        <CorrectionStudio src={studio.src} videoPath={studio.v.path} videoId={studio.v.id} athleteId={cur.athlete_id} logId={cur.id} coachId={profile!.id}
          exercises={[...byEx.entries()].map(([id, l]) => ({ id, name: l[0]!.exercises.name }))} defaultExercise={studio.v.exercise_id}
          onClose={() => setStudio(null)} onSaved={() => { setStudio(null); loadLog(); loadLogs() }} />
      )}
    </div>
  )
}

/** Fila que se desliza a la izquierda para mostrar una X roja de eliminar (también con el ratón). */
function SwipeRow({ children, onDelete }: { children: React.ReactNode; onDelete: () => Promise<boolean> }) {
  const W = 76
  const [x, setX] = useState(0)
  const [busy, setBusy] = useState(false)
  const drag = useRef<{ x0: number; y0: number; base: number; on: boolean } | null>(null)
  const moved = useRef(false)
  return (
    <div style={{ position: 'relative', borderRadius: 16, overflow: 'hidden', touchAction: 'pan-y' }}
      onPointerDown={(e) => { drag.current = { x0: e.clientX, y0: e.clientY, base: x, on: false }; moved.current = false }}
      onPointerMove={(e) => {
        const d = drag.current; if (!d) return
        const dx = e.clientX - d.x0, dy = e.clientY - d.y0
        if (!d.on) { if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) { d.on = true; moved.current = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } else if (Math.abs(dy) > 8) { drag.current = null; return } else return }
        setX(Math.max(-W * 1.4, Math.min(0, d.base + dx)))
      }}
      onPointerUp={() => { const d = drag.current; drag.current = null; if (d?.on) setX((v) => (v < -W / 2 ? -W : 0)) }}
      onPointerCancel={() => { drag.current = null; setX((v) => (v < -W / 2 ? -W : 0)) }}
      onClickCapture={(e) => { if ((e.target as HTMLElement).closest('[data-swipe-del]')) return; if (moved.current) { e.preventDefault(); e.stopPropagation(); moved.current = false } else if (x !== 0) { e.preventDefault(); e.stopPropagation(); setX(0) } }}>
      <button data-swipe-del aria-label="Eliminar" disabled={busy} onClick={async (e) => { e.stopPropagation(); setBusy(true); const ok = await onDelete(); setBusy(false); if (!ok) setX(0) }}
        style={{ position: 'absolute', top: 0, right: 0, bottom: 0, width: W, background: '#DC2626', color: '#fff', display: 'grid', placeItems: 'center', fontSize: 26, fontWeight: 700, opacity: x < 0 ? 1 : 0 }}>
        {busy ? '…' : '✕'}
      </button>
      <div style={{ transform: `translateX(${x}px)`, transition: drag.current?.on ? 'none' : 'transform .25s var(--ease)', position: 'relative' }}>{children}</div>
    </div>
  )
}
