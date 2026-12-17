import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate, useParams } from 'react-router-dom'
import { must, supabase, upload, removeMedia } from '../lib/supabase'
import { longDate, num, shortDate } from '../lib/format'
import { Loading, useSigned } from '../ui/bits'
import { shrinkVideo } from '../lib/video'
import { useToast } from '../ui/Toast'
import { Icon } from '../ui/Icon'
import { CorrectionView } from '../shared/CorrectionPlayer'
import { exerciseHistory, type Session } from '../lib/training'

type SetLog = { id: string; exercise_id: string; set_number: number; weight: number | null; reps: number | null; rir: number | null; notes: string | null; exercises: { name: string } }
type Corr = { id: string; exercise_id: string; body: string; created_at: string; seen_at: string | null; video_path: string | null }
export type TechVideo = { id: string; exercise_id: string | null; path: string; created_at: string; expires_at: string }

/** Entreno ya registrado, con las correcciones del entrenador. */
export default function LogView() {
  const { logId } = useParams()
  const nav = useNavigate()
  const [log, setLog] = useState<{ performed_at: string; athlete_id: string; rating: number | null; workouts: { name: string } | null } | null>(null)
  const [videos, setVideos] = useState<TechVideo[]>([])
  // Vídeos de técnica que se están subiendo: uno detrás de otro, cada uno ligado a su ejercicio
  const [jobs, setJobs] = useState<Job[]>([])
  const queue = useRef<{ job: Job; file: File }[]>([])
  const running = useRef(false)
  const toast = useToast()
  const loadVideos = async () => setVideos(await must(supabase.from('technique_videos').select('*').eq('log_id', logId!).gt('expires_at', new Date().toISOString()).order('created_at')) as TechVideo[])
  const [sets, setSets] = useState<SetLog[]>([])
  const [corr, setCorr] = useState<Corr[]>([])
  const [prev, setPrev] = useState<Map<string, Session> | null>(null)
  const [edit, setEdit] = useState<Record<string, { weight: string; reps: string; rir: string }> | null>(null)
  const [savingEdit, setSavingEdit] = useState(false)
  const startEdit = () => setEdit(Object.fromEntries(sets.map((x) => [x.id, { weight: x.weight != null ? String(x.weight).replace('.', ',') : '', reps: x.reps != null ? String(x.reps) : '', rir: x.rir != null ? String(x.rir).replace('.', ',') : '' }])))
  const toNum = (v: string) => { const n = Number(v.replace(',', '.')); return v.trim() === '' || Number.isNaN(n) ? null : n }
  async function saveEdit() {
    if (!edit) return
    setSavingEdit(true)
    try {
      const changed = sets.filter((x) => { const e = edit[x.id]!; return toNum(e.weight) !== x.weight || toNum(e.reps) !== x.reps || toNum(e.rir) !== x.rir })
      for (const x of changed) { const e = edit[x.id]!; await must(supabase.from('set_logs').update({ weight: toNum(e.weight), reps: toNum(e.reps), rir: toNum(e.rir) }).eq('id', x.id)) }
      setSets((all) => all.map((x) => { const e = edit[x.id]; return e ? { ...x, weight: toNum(e.weight), reps: toNum(e.reps), rir: toNum(e.rir) } : x }))
      setEdit(null); toast(changed.length ? 'Datos corregidos' : 'No había cambios')
    } catch (e) { toast((e as Error).message) } finally { setSavingEdit(false) }
  }

  useEffect(() => {
    (async () => {
      setLog(await must(supabase.from('workout_logs').select('performed_at, athlete_id, rating, workouts(name)').eq('id', logId!).single()) as never)
      const lg = await must(supabase.from('workout_logs').select('performed_at, athlete_id, rating, workouts(name)').eq('id', logId!).single()) as { performed_at: string; athlete_id: string }
      const ss = await must(supabase.from('set_logs').select('*, exercises!set_logs_exercise_id_fkey(name)').eq('log_id', logId!).order('set_number')) as SetLog[]
      setSets(ss)
      exerciseHistory(lg.athlete_id, [...new Set(ss.map((x) => x.exercise_id))]).then((h) => {
        const m = new Map<string, Session>()
        h.forEach((list, ex) => { const p = list.find((x) => x.logId !== logId && x.date <= lg.performed_at); if (p) m.set(ex, p) })
        setPrev(m)
      }).catch(() => setPrev(new Map()))
      const c = await must(supabase.from('corrections').select('*').eq('log_id', logId!)) as Corr[]
      setCorr(c)
      const unseen = c.filter((x) => !x.seen_at).map((x) => x.id)
      if (unseen.length) await supabase.from('corrections').update({ seen_at: new Date().toISOString() }).in('id', unseen)
      await loadVideos()
    })()
  }, [logId]) // eslint-disable-line

  const setJob = (id: string, patch: Partial<Job>) => setJobs((all) => all.map((j) => (j.id === id ? { ...j, ...patch } : j)))
  function addVideos(exId: string, files: FileList | null) {
    if (!files?.length || !log) return
    const list = [...files].filter((f) => f.type.startsWith('video/') || /\.(mov|mp4|m4v|webm|3gp)$/i.test(f.name))
    if (!list.length) return toast('Elige un vídeo')
    const added = list.map((file, i) => ({ job: { id: `${Date.now()}-${i}`, exId, label: 'En cola…' } as Job, file }))
    queue.current.push(...added)
    setJobs((all) => [...all, ...added.map((a) => a.job)])
    void runQueue()
  }
  async function runQueue() {
    if (running.current || !log) return
    running.current = true
    try {
      for (let next = queue.current.shift(); next; next = queue.current.shift()) {
        const { job, file } = next
        try {
          setJob(job.id, { label: 'Preparando el vídeo…' })
          const body = await shrinkVideo(file, (p) => setJob(job.id, { label: `Preparando el vídeo… ${p}%` }))
          setJob(job.id, { label: 'Subiendo…' })
          const ext = body === file ? ((file.name.split('.').pop() || 'mp4').replace(/[^\w]/g, '') || 'mp4') : body.type.includes('mp4') ? 'mp4' : 'webm'
          const path = `tecnica/${log.athlete_id}/${logId}/${Date.now()}.${ext}`
          await upload(path, body, (p) => setJob(job.id, { label: `Subiendo… ${p}%` }))
          const row = await must(supabase.from('technique_videos').insert({ log_id: logId, athlete_id: log.athlete_id, exercise_id: job.exId, path }).select('*').single()) as TechVideo
          setVideos((v) => [...v, row])
          setJobs((all) => all.filter((j) => j.id !== job.id))
          toast('Vídeo enviado. Tu entrenador podrá verlo.')
        } catch (e) {
          setJob(job.id, { label: (e as Error).message || 'No se pudo subir el vídeo', failed: true })
        }
      }
    } finally { running.current = false }
  }
  async function delVideo(v: TechVideo) {
    await must(supabase.from('technique_videos').delete().eq('id', v.id))
    await removeMedia(v.path); setVideos((x) => x.filter((y) => y.id !== v.id)); toast('Vídeo eliminado')
  }

  if (!log) return <div className="overlay"><Loading /></div>
  const byEx = new Map<string, SetLog[]>()
  sets.forEach((s) => byEx.set(s.exercise_id, [...(byEx.get(s.exercise_id) ?? []), s]))

  return (
    <div className="overlay sheet">
      <div className="overlay-inner page stack" style={{ ['--gap' as string]: '14px' }}>
        <button className="back-link press" onClick={() => nav(-1)}>Cerrar</button>
        <DoneHero name={log.workouts?.name ?? 'Entrenamiento'} date={longDate(log.performed_at)} rating={log.rating} sets={sets} seed={logId ?? ''} />
        <Progress byEx={byEx} prev={prev} />
        {byEx.size > 0 && (
          <div className="row between" style={{ marginTop: 6 }}>
            <span className="stack" style={{ ['--gap' as string]: '2px' }}>
              <span className="h2" style={{ fontSize: 16 }}>Resumen del entreno</span>
              {!edit && <span className="tiny mute">Pulsa «Revisar técnica» en un ejercicio para enviar vídeos a tu entrenador.</span>}
            </span>
            {edit ? <button className="btn sm ghost" onClick={() => setEdit(null)} disabled={savingEdit}>Cancelar</button>
              : <button className="btn sm ghost" style={{ flexShrink: 0, whiteSpace: 'nowrap' }} onClick={startEdit}><Icon name="edit" size={15} /> Editar datos</button>}
          </div>
        )}
        {[...byEx.entries()].map(([exId, list]) => {
          const c = corr.filter((x) => x.exercise_id === exId)
          return (
            <section key={exId} className="card stack enter">
              <span style={{ fontWeight: 600 }}>{list[0]!.exercises.name}</span>
              {c.map((x) => (
                <div key={x.id} className="small pop stack" style={{ ['--gap' as string]: '8px', background: 'var(--blue-soft)', color: 'var(--blue-deep)', borderRadius: 14, padding: '10px 12px', lineHeight: 1.4 }}>
                  <span><strong>Corrección:</strong> {x.body}</span>
                  {x.video_path && <VideoBox path={x.video_path} />}
                </div>
              ))}
              {edit ? (
                <div className="stack" style={{ ['--gap' as string]: '6px' }}>
                  <div className="row tiny mute" style={{ ['--gap' as string]: '8px', paddingLeft: 26 }}><span style={{ flex: 1, textAlign: 'center' }}>Kg</span><span style={{ flex: 1, textAlign: 'center' }}>Reps</span><span style={{ flex: 1, textAlign: 'center' }}>RIR</span></div>
                  {list.map((x, i) => (
                    <div key={x.id} className="row" style={{ ['--gap' as string]: '8px' }}>
                      <span style={{ width: 18, fontWeight: 700 }}>{i + 1}</span>
                      {(['weight', 'reps', 'rir'] as const).map((k) => (
                        <input key={k} className="input num" inputMode="decimal" aria-label={`Serie ${i + 1} ${k === 'weight' ? 'kg' : k}`} style={{ flex: 1, minWidth: 0, height: 44, textAlign: 'center', padding: 0 }}
                          value={edit[x.id]![k]} onChange={(ev) => setEdit({ ...edit, [x.id]: { ...edit[x.id]!, [k]: ev.target.value } })} />
                      ))}
                    </div>
                  ))}
                </div>
              ) : (
              <div className="row wrap" style={{ ['--gap' as string]: '6px' }}>
                {list.map((s, i) => (
                  <span key={s.id} className="row small" style={{ ['--gap' as string]: '6px', background: 'var(--bg)', borderRadius: 12, padding: '7px 10px' }}>
                    <span className="tiny mute" style={{ fontWeight: 700 }}>{i + 1}</span>
                    <strong className="num">{s.weight != null ? `${num(s.weight)} kg` : 'Peso corporal'} × {s.reps ?? '—'}</strong>
                    {s.rir != null && <span className="tiny" style={{ color: 'var(--blue-deep)', fontWeight: 700 }}>RIR {num(s.rir)}</span>}
                  </span>
                ))}
              </div>
              )}
              {list[0]!.notes && <span className="small mute">Tu nota: “{list[0]!.notes}”</span>}
              {!edit && <TechniqueBlock videos={videos.filter((v) => v.exercise_id === exId)} jobs={jobs.filter((j) => j.exId === exId)}
                onAdd={(f) => addVideos(exId, f)} onDelete={delVideo} onDismiss={(id) => setJobs((all) => all.filter((j) => j.id !== id))} />}
            </section>
          )
        })}

        {edit && <button className="btn block pop" style={{ height: 54, fontSize: 16, position: 'sticky', bottom: 'calc(12px + env(safe-area-inset-bottom))', zIndex: 3, boxShadow: '0 10px 24px -10px rgba(37,99,235,.6)' }} onClick={saveEdit} disabled={savingEdit}>{savingEdit ? 'Guardando…' : 'Guardar cambios'}</button>}

        {byEx.size === 0 && (
          <section className="card stack enter small mute" style={{ ['--gap' as string]: '6px' }}>
            <strong style={{ color: 'var(--ink)' }}>Vídeos de técnica</strong>
            <span>En este entreno no registraste ninguna serie, así que no hay ejercicios a los que asociar un vídeo. Los vídeos se envían desde cada ejercicio con «Revisar técnica».</span>
          </section>
        )}
        {(() => {
          const loose = videos.filter((v) => !v.exercise_id || !byEx.has(v.exercise_id))
          return loose.length > 0 && (
            <section className="card stack enter" style={{ ['--gap' as string]: '10px' }}>
              <strong>Vídeos sin ejercicio</strong>
              <span className="small mute">Estos vídeos no están asociados a ningún ejercicio. Puedes borrarlos y volver a enviarlos desde el ejercicio que toque.</span>
              {loose.map((v) => <VideoItem key={v.id} v={v} onDelete={delVideo} />)}
            </section>
          )
        })()}
      </div>
    </div>
  )
}

const PRAISE = ['¡Buen trabajo!', '¡Entreno completado!', '¡Muy bien hecho!', '¡Un día más cumplido!', '¡Así se hace!']
const volOf = (list: { weight: number | null; reps: number | null }[]) => {
  const w = list.some((x) => x.weight)
  return { kg: w, v: list.reduce((a, x) => a + (w ? (x.weight ?? 0) * (x.reps ?? 0) : (x.reps ?? 0)), 0) }
}
const fmtN = (n: number) => n >= 1000 ? `${num(n / 1000)} t` : `${Math.round(n)}`

function DoneHero({ name, date, rating, sets, seed }: { name: string; date: string; rating: number | null; sets: SetLog[]; seed: string }) {
  const title = PRAISE[[...seed].reduce((a, c) => a + c.charCodeAt(0), 0) % PRAISE.length]
  const kg = sets.reduce((a, x) => a + (x.weight ?? 0) * (x.reps ?? 0), 0)
  const reps = sets.reduce((a, x) => a + (x.reps ?? 0), 0)
  return (
    <section className="done-hero">
      <div className="done-check" aria-hidden="true">
        <svg viewBox="0 0 52 52" width="64" height="64"><circle cx="26" cy="26" r="24" /><path d="M15 27 l7 7 l15 -16" /></svg>
      </div>
      <h1 className="display" style={{ fontSize: 30, lineHeight: 1.1 }}>{title}</h1>
      <span style={{ opacity: .92, fontWeight: 600 }}>{name}</span>
      <span className="small" style={{ opacity: .8, textTransform: 'none' }}>{date.charAt(0).toUpperCase() + date.slice(1).toLowerCase()}</span>
      <div className="done-stats">
        <div><strong className="num">{sets.length}</strong><span>series</span></div>
        <div><strong className="num">{kg > 0 ? fmtN(kg) : reps}</strong><span>{kg > 0 ? (kg >= 1000 ? 'levantadas' : 'kg levantados') : 'repeticiones'}</span></div>
        <div><strong className="num">{rating ?? '—'}{rating != null && <small>/10</small>}</strong><span>tu nota</span></div>
      </div>
      {rating != null && <span className="small" style={{ opacity: .9 }}>{rating >= 9 ? 'Lo has dado todo. Descansa bien.' : rating >= 7 ? 'Un entreno exigente. ¡Bien aguantado!' : rating >= 4 ? 'Buen ritmo. A seguir sumando.' : 'Entreno suave, perfecto para recuperar.'}</span>}
    </section>
  )
}

function Progress({ byEx, prev }: { byEx: Map<string, SetLog[]>; prev: Map<string, Session> | null }) {
  if (!prev) return null
  const rows = [...byEx.entries()].flatMap(([ex, list]) => {
    const p = prev.get(ex); if (!p) return []
    const now = volOf(list), before = volOf(p.sets)
    const topNow = Math.max(0, ...list.map((x) => x.weight ?? 0)), topBefore = Math.max(0, ...p.sets.map((x) => x.weight ?? 0))
    const repsNow = list.reduce((a, x) => a + (x.reps ?? 0), 0), repsBefore = p.sets.reduce((a, x) => a + (x.reps ?? 0), 0)
    const pct = before.v > 0 && now.kg === before.kg ? Math.round(((now.v - before.v) / before.v) * 100) : null
    let msg = 'Igual que la última vez'
    if (topNow > topBefore) msg = `+${num(topNow - topBefore)} kg en tu serie más pesada`
    else if (pct != null && pct > 0) msg = now.kg ? `+${pct}% de peso total movido` : `+${repsNow - repsBefore} repeticiones`
    else if (repsNow > repsBefore) msg = `+${repsNow - repsBefore} repeticiones`
    else if (pct != null && pct < 0) msg = `Un ${-pct}% menos que la última vez`
    return [{ ex, name: list[0]!.exercises.name, pct, up: msg.startsWith('+'), msg, date: p.date }]
  })
  if (!rows.length) return null
  // Resumen general: ejercicios comparables
  let n = 0, b = 0
  ;[...byEx.entries()].forEach(([ex, list]) => { const p = prev.get(ex); if (!p) return; const a = volOf(list), c = volOf(p.sets); if (a.kg === c.kg && a.kg) { n += a.v; b += c.v } })
  const total = b > 0 ? Math.round(((n - b) / b) * 100) : null
  const ups = rows.filter((r) => r.up).length
  return (
    <section className="card stack enter" style={{ ['--gap' as string]: '12px' }}>
      <span className="h2" style={{ fontSize: 16 }}>Comparado con la última vez</span>
      {total != null && total > 0 ? (
        <div className="prog-banner"><Icon name="trend" size={22} /><span>Has levantado un <strong>{total}% más</strong> que la última vez</span></div>
      ) : ups > 0 ? (
        <div className="prog-banner"><Icon name="trend" size={22} /><span>Has mejorado en <strong>{ups} de {rows.length}</strong> {rows.length === 1 ? 'ejercicio' : 'ejercicios'}</span></div>
      ) : (
        <div className="prog-banner calm"><span>Mantener el nivel también es progresar. ¡La constancia es la clave!</span></div>
      )}
      {rows.map((r) => (
        <div key={r.ex} className="row between" style={{ ['--gap' as string]: '10px' }}>
          <span className="stack" style={{ ['--gap' as string]: '1px', minWidth: 0 }}>
            <span style={{ fontWeight: 600, fontSize: 14 }}>{r.name}</span>
            <span className="tiny mute">{r.msg}</span>
          </span>
          <span className={'prog-pill' + (r.up ? ' up' : '')}>{r.up ? '▲' : r.pct != null && r.pct < 0 ? '▼' : '='}{r.pct != null && r.pct !== 0 ? ` ${Math.abs(r.pct)}%` : ''}</span>
        </div>
      ))}
    </section>
  )
}

type Job = { id: string; exId: string; label: string; failed?: boolean }

/** Debajo de cada ejercicio: sus vídeos de técnica y el botón para enviar más (se pueden elegir varios a la vez). */
function TechniqueBlock({ videos, jobs, onAdd, onDelete, onDismiss }: { videos: TechVideo[]; jobs: Job[]; onAdd: (f: FileList | null) => void; onDelete: (v: TechVideo) => void; onDismiss: (id: string) => void }) {
  return (
    <div className="stack" style={{ ['--gap' as string]: '8px', borderTop: '1px solid var(--line-2)', paddingTop: 10 }}>
      {videos.map((v) => <VideoItem key={v.id} v={v} onDelete={onDelete} />)}
      {jobs.map((j) => (
        <div key={j.id} className="row between small" style={{ ['--gap' as string]: '8px', background: j.failed ? '#FEF2F2' : 'var(--bg)', color: j.failed ? '#B91C1C' : undefined, borderRadius: 12, padding: '8px 10px' }}>
          <span>{j.failed ? `No se pudo enviar: ${j.label}` : j.label}</span>
          {j.failed && <button className="tiny" style={{ fontWeight: 700 }} onClick={() => onDismiss(j.id)}>Cerrar</button>}
        </div>
      ))}
      {jobs.some((j) => !j.failed && j.label.startsWith('Preparando')) && <span className="tiny mute">No cierres la app mientras se envía el vídeo.</span>}
      <label className="btn sm ghost" style={{ cursor: 'pointer', alignSelf: 'flex-start' }}>
        <Icon name="camera" size={16} /> Revisar técnica
        <input type="file" accept="video/*" multiple className="visually-hidden" onChange={(e) => { onAdd(e.target.files); e.target.value = '' }} />
      </label>
    </div>
  )
}

function VideoItem({ v, onDelete }: { v: TechVideo; onDelete: (v: TechVideo) => void }) {
  return (
    <div className="stack" style={{ ['--gap' as string]: '6px' }}>
      <div className="row between">
        <span className="tiny mute">Vídeo de técnica · se borra el {shortDate(v.expires_at)}</span>
        <button aria-label="Eliminar vídeo" className="mute" onClick={() => { if (confirm('¿Borrar este vídeo?')) onDelete(v) }} style={{ padding: 4 }}><Icon name="trash" size={16} /></button>
      </div>
      <VideoBox path={v.path} />
    </div>
  )
}

/** Vista previa pequeña (como en Mensajes); al tocarla se abre a pantalla completa. */
export function VideoBox({ path }: { path: string }) {
  const [open, setOpen] = useState(false)
  const isCorr = path.endsWith('.json')
  return (
    <>
      <button className="chat-thumb press" onClick={() => setOpen(true)} aria-label={isCorr ? 'Ver corrección' : 'Ver vídeo'} style={{ maxWidth: 240, height: 150 }}>
        {!isCorr && <Thumb path={path} />}
        <span className="chat-thumb-play"><Icon name="play" fill size={22} /></span>
        <span className="chat-thumb-tag">⤢ Ampliar</span>
      </button>
      {open && createPortal(
        <div className="media-viewer" role="dialog" aria-label="Vídeo">
          <button className="media-close press" onClick={() => setOpen(false)} aria-label="Cerrar"><Icon name="x" size={22} /></button>
          <div className="media-body">{isCorr ? <CorrectionView path={path} /> : <PlainVideo path={path} big />}</div>
        </div>, document.body)}
    </>
  )
}

function Thumb({ path }: { path: string }) {
  const src = useSigned(path)
  return src ? <video src={src + '#t=0.1'} muted playsInline preload="metadata" /> : null
}

function PlainVideo({ path, big }: { path: string; big?: boolean }) {
  const src = useSigned(path)
  const [gone, setGone] = useState(false)
  if (gone) return <div className="small mute">Este vídeo ya ha caducado y se ha borrado.</div>
  return src ? <video onError={() => setGone(true)} controls autoPlay={big} playsInline preload="metadata" src={src} style={{ width: '100%', borderRadius: 14, background: '#000', display: 'block', maxHeight: '80dvh' }} /> : <div className="small mute">Cargando vídeo…</div>
}
