import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { must, supabase, upload, removeMedia } from '../lib/supabase'
import { longDate, num, shortDate } from '../lib/format'
import { Loading, useSigned } from '../ui/bits'
import { shrinkVideo } from '../lib/video'
import { useToast } from '../ui/Toast'
import { Icon } from '../ui/Icon'
import { CorrectionView } from '../shared/CorrectionPlayer'
import { hardColor } from '../lib/training'

type SetLog = { id: string; exercise_id: string; set_number: number; weight: number | null; reps: number | null; rir: number | null; notes: string | null; exercises: { name: string } }
type Corr = { id: string; exercise_id: string; body: string; created_at: string; seen_at: string | null; video_path: string | null }
export type TechVideo = { id: string; exercise_id: string | null; path: string; created_at: string; expires_at: string }

/** Entreno ya registrado, con las correcciones del entrenador. */
export default function LogView() {
  const { logId } = useParams()
  const nav = useNavigate()
  const [log, setLog] = useState<{ performed_at: string; athlete_id: string; rating: number | null; workouts: { name: string } | null } | null>(null)
  const [videos, setVideos] = useState<TechVideo[]>([])
  const [vEx, setVEx] = useState<string>('')
  const [busy, setBusy] = useState<string | null>(null)
  const toast = useToast()
  const loadVideos = async () => setVideos(await must(supabase.from('technique_videos').select('*').eq('log_id', logId!).gt('expires_at', new Date().toISOString()).order('created_at')) as TechVideo[])
  const [sets, setSets] = useState<SetLog[]>([])
  const [corr, setCorr] = useState<Corr[]>([])

  useEffect(() => {
    (async () => {
      setLog(await must(supabase.from('workout_logs').select('performed_at, athlete_id, rating, workouts(name)').eq('id', logId!).single()) as never)
      setSets(await must(supabase.from('set_logs').select('*, exercises(name)').eq('log_id', logId!).order('set_number')) as SetLog[])
      const c = await must(supabase.from('corrections').select('*').eq('log_id', logId!)) as Corr[]
      setCorr(c)
      const unseen = c.filter((x) => !x.seen_at).map((x) => x.id)
      if (unseen.length) await supabase.from('corrections').update({ seen_at: new Date().toISOString() }).in('id', unseen)
      await loadVideos()
    })()
  }, [logId]) // eslint-disable-line

  async function addVideo(file?: File) {
    if (!file || !log) return
    try {
      setBusy('Preparando el vídeo… 0%')
      const body = await shrinkVideo(file, (p) => setBusy(`Preparando el vídeo… ${p}%`))
      setBusy('Subiendo… 0%')
      const ext = body === file ? (file.name.split('.').pop() || 'mp4').replace(/[^\w]/g, '') : body.type.includes('mp4') ? 'mp4' : 'webm'
      const path = `tecnica/${log.athlete_id}/${logId}/${Date.now()}.${ext}`
      await upload(path, body, (p) => setBusy(`Subiendo… ${p}%`))
      await must(supabase.from('technique_videos').insert({ log_id: logId, athlete_id: log.athlete_id, exercise_id: vEx || null, path }))
      toast('Vídeo añadido. Tu entrenador podrá verlo.'); await loadVideos()
    } catch (e) { toast((e as Error).message) } finally { setBusy(null) }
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
        <button className="mute" style={{ alignSelf: 'flex-start' }} onClick={() => nav(-1)}>Cerrar</button>
        <h1 className="display h1">{log.workouts?.name ?? 'Entrenamiento'}</h1>
        <span className="small mute" style={{ textTransform: 'capitalize' }}>{longDate(log.performed_at)}</span>
        {log.rating != null && <span className="pill" style={{ alignSelf: 'flex-start', background: `color-mix(in srgb, ${hardColor(log.rating)} 16%, white)`, color: hardColor(log.rating), fontWeight: 700 }}>Dureza {log.rating}/10</span>}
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
              <div className="row wrap" style={{ ['--gap' as string]: '6px' }}>
                {list.map((s) => <span key={s.id} className="small" style={{ background: 'var(--bg)', borderRadius: 10, padding: '7px 10px' }}>{num(s.weight)} kg × {s.reps ?? '—'}{s.rir != null ? ` · RIR ${num(s.rir)}` : ''}</span>)}
              </div>
              {list[0]!.notes && <span className="small mute">Tu nota: “{list[0]!.notes}”</span>}
            </section>
          )
        })}

        <section className="card stack enter" style={{ ['--gap' as string]: '12px' }}>
          <span className="h2" style={{ fontSize: 16 }}>Añadir vídeos</span>
          <span className="small mute">Sube vídeos de tu técnica para que tu entrenador los corrija. Se borran solos a los 14 días.</span>
          {byEx.size > 0 && (
            <div className="row wrap" style={{ ['--gap' as string]: '6px' }}>
              {[...byEx.entries()].map(([exId, list]) => <button key={exId} className="chip" aria-pressed={vEx === exId} onClick={() => setVEx(vEx === exId ? '' : exId)}>{list[0]!.exercises.name}</button>)}
            </div>
          )}
          <label className={'btn block' + (busy ? ' disabled' : '')} style={{ cursor: busy ? 'default' : 'pointer', opacity: busy ? .6 : 1 }}>
            <Icon name="camera" size={18} /> {busy ?? (vEx ? 'Añadir vídeo de este ejercicio' : 'Añadir vídeo')}
            <input type="file" accept="video/*" className="visually-hidden" disabled={!!busy} onChange={(e) => { addVideo(e.target.files?.[0]); e.target.value = '' }} />
          </label>
          {busy?.startsWith('Preparando') && <span className="tiny mute">No cierres la app mientras se prepara el vídeo.</span>}
          {videos.map((v) => (
            <div key={v.id} className="stack" style={{ ['--gap' as string]: '6px' }}>
              <div className="row between">
                <span className="small" style={{ fontWeight: 600 }}>{sets.find((s) => s.exercise_id === v.exercise_id)?.exercises.name ?? 'Vídeo'}</span>
                <span className="row" style={{ ['--gap' as string]: '6px' }}>
                  <span className="tiny mute">Se borra el {shortDate(v.expires_at)}</span>
                  <button aria-label="Eliminar vídeo" className="mute" onClick={() => delVideo(v)} style={{ padding: 4 }}><Icon name="trash" size={16} /></button>
                </span>
              </div>
              <VideoBox path={v.path} />
            </div>
          ))}
        </section>
      </div>
    </div>
  )
}

export function VideoBox({ path }: { path: string }) {
  if (path.endsWith('.json')) return <CorrectionView path={path} />
  return <PlainVideo path={path} />
}

function PlainVideo({ path }: { path: string }) {
  const src = useSigned(path)
  const [gone, setGone] = useState(false)
  if (gone) return <div className="small mute">Este vídeo ya ha caducado y se ha borrado.</div>
  return src ? <video onError={() => setGone(true)} controls playsInline preload="metadata" src={src} style={{ width: '100%', borderRadius: 14, background: '#000', display: 'block', maxHeight: '60vh' }} /> : <div className="small mute">Cargando vídeo…</div>
}
