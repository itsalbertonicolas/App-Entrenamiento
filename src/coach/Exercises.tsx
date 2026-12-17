import { useState } from 'react'
import { must, supabase, upload, removeMedia, type Exercise } from '../lib/supabase'
import { shrinkVideo, videoPoster } from '../lib/video'
import { ExerciseVideo } from '../shared/ExerciseVideo'
import { useSession } from '../lib/session'
import { youtubeId } from '../lib/format'
import { useList } from './data'
import { Icon } from '../ui/Icon'
import { Loading, useSeen, useSigned } from '../ui/bits'
import { useToast } from '../ui/Toast'

const EMPTY = { name: '', video_url: '', muscle_group: '', equipment: '', instructions: '', pr_reps: false }

/** Biblioteca de ejercicios: empieza vacía, los añade el entrenador. */
export default function Exercises() {
  const { profile } = useSession()
  const toast = useToast()
  const { rows, reload } = useList<Exercise>('exercises', '*', 'name')
  const [f, setF] = useState(EMPTY)
  const [editId, setEditId] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [alts, setAlts] = useState<string[]>([])
  const [vid, setVid] = useState<{ video_path: string | null; poster_path: string | null }>({ video_path: null, poster_path: null })
  const [busy, setBusy] = useState<string | null>(null)
  const [open, setOpen] = useState(false) // en el móvil el formulario se abre con «Nuevo» para ver antes la biblioteca
  const reset = () => { setF(EMPTY); setEditId(null); setAlts([]); setVid({ video_path: null, poster_path: null }) }

  async function pickVideo(file?: File) {
    if (!file) return
    if (file.size > 300 * 1024 * 1024) return toast('El vídeo pesa demasiado (máximo 300 MB)')
    try {
      setBusy('Preparando el vídeo… 0%')
      // Siempre se convierte a MP4 ligero (720p) con inicio rápido: estos vídeos los verán todos los clientes muchas veces
      const body = await shrinkVideo(file, (p) => setBusy(`Preparando el vídeo… ${p}%`), { always: true, bitrate: 1_400_000 })
      const poster = await videoPoster(body)
      const base = `${profile!.id}/recursos/ejercicio-${Date.now()}`
      const ext = body === file ? (file.name.split('.').pop() || 'mp4').replace(/[^\w]/g, '').toLowerCase() : body.type.includes('mp4') ? 'mp4' : 'webm'
      setBusy('Subiendo… 0%')
      const video_path = await upload(`${base}.${ext}`, body, (p) => setBusy(`Subiendo… ${p}%`))
      const poster_path = poster ? await upload(`${base}-poster.jpg`, poster) : null
      setVid({ video_path, poster_path })
      toast('Vídeo listo. Pulsa Guardar para quedártelo.')
    } catch (e) { toast((e as Error).message) } finally { setBusy(null) }
  }

  async function save() {
    if (!f.name.trim()) return toast('Ponle nombre al ejercicio')
    if (f.video_url && !youtubeId(f.video_url)) return toast('El enlace de YouTube no parece válido')
    const base = { ...Object.fromEntries(Object.entries(f).filter(([k]) => k !== 'pr_reps').map(([k, v]) => [k, String(v).trim() || null])), pr_reps: f.pr_reps }
    const extra = { alternatives: alts, video_path: vid.video_path, poster_path: vid.poster_path }
    const old = editId ? rows?.find((r) => r.id === editId) : null
    const write = (row: Record<string, unknown>) => editId ? supabase.from('exercises').update(row).eq('id', editId) : supabase.from('exercises').insert({ ...row, coach_id: profile!.id })
    const { error } = await write({ ...base, ...extra })
    if (error) {
      if (!/alternatives|video_path|poster_path/.test(error.message)) return toast(error.message)
      await must(write(base))
      toast('Guardado, pero falta actualizar la base de datos para guardar vídeos y alternativas.')
    } else toast(editId ? 'Ejercicio actualizado' : 'Ejercicio añadido')
    // Si se ha cambiado el vídeo, se borra el anterior
    if (old?.video_path && old.video_path !== vid.video_path) { removeMedia(old.video_path).catch(() => {}); if (old.poster_path) removeMedia(old.poster_path).catch(() => {}) }
    reset(); setOpen(false); reload()
  }
  async function remove(id: string) {
    const { error } = await supabase.from('exercises').delete().eq('id', id)
    if (error) return toast('No se puede borrar: se usa en algún entrenamiento o registro')
    // Libera el espacio del vídeo y su imagen
    const ex = rows?.find((r) => r.id === id)
    if (ex?.video_path) removeMedia(ex.video_path).catch(() => {})
    if (ex?.poster_path) removeMedia(ex.poster_path).catch(() => {})
    reload()
  }

  if (!rows) return <Loading />
  const list = rows.filter((r) => (r.name + ' ' + (r.muscle_group ?? '')).toLowerCase().includes(q.toLowerCase()))
  const fld = (k: Exclude<keyof typeof EMPTY, 'pr_reps'>, l: string, ph = '') => (
    <div className="field"><label htmlFor={'ex-' + k}>{l}</label>
      {k === 'instructions'
        ? <textarea id={'ex-' + k} className="input" rows={3} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
        : <input id={'ex-' + k} className="input" placeholder={ph} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />}
    </div>
  )

  return (
    <div className="stack enter" style={{ ['--gap' as string]: '18px' }}>
      <div className="row between"><h1 className="display h1">Ejercicios</h1>
        {!open && !editId && <button className="btn hide-desktop" onClick={() => setOpen(true)}><Icon name="plus" size={18} /> Nuevo</button>}</div>
      <div className="row wrap" style={{ alignItems: 'flex-start', ['--gap' as string]: '18px' }}>
        <section className={'card stack' + (open || editId ? ' pop' : ' hide-mobile')} style={{ flex: '1 1 300px' }}>
          <strong>{editId ? 'Editar ejercicio' : 'Añadir ejercicio'}</strong>
          {fld('name', 'Nombre')}
          <div className="field"><label>Vídeo propio</label>
            {vid.video_path && <ExerciseVideo ex={{ name: f.name, video_url: null, ...vid }} />}
            <div className="row" style={{ ['--gap' as string]: '8px' }}>
              <label className="btn sm ghost" style={{ cursor: busy ? 'wait' : 'pointer' }}>
                <Icon name="camera" size={16} /> {busy ?? (vid.video_path ? 'Cambiar vídeo' : 'Subir vídeo')}
                <input type="file" accept="video/*" className="visually-hidden" disabled={!!busy} onChange={(e) => { void pickVideo(e.target.files?.[0]); e.target.value = '' }} />
              </label>
              {vid.video_path && !busy && <button className="btn sm ghost" onClick={() => setVid({ video_path: null, poster_path: null })}>Quitar</button>}
            </div>
            <span className="tiny mute">Se reduce a 720p antes de subirlo para que cargue rápido. Si no subes vídeo, puedes usar un enlace de YouTube.</span>
          </div>
          {!vid.video_path && fld('video_url', 'Enlace de YouTube (privado u oculto)', 'https://youtu.be/…')}
          <div className="grid">{fld('muscle_group', 'Grupo muscular')}{fld('equipment', 'Material')}</div>
          {fld('instructions', 'Instrucciones')}
          <label className="row" style={{ ['--gap' as string]: '12px', alignItems: 'flex-start', cursor: 'pointer', background: 'var(--bg)', borderRadius: 14, padding: '12px 14px' }}>
            <input type="checkbox" checked={f.pr_reps} onChange={(e) => setF({ ...f, pr_reps: e.target.checked })} style={{ width: 20, height: 20, marginTop: 2, accentColor: 'var(--blue)', flexShrink: 0 }} />
            <span className="stack" style={{ ['--gap' as string]: '2px' }}>
              <span style={{ fontWeight: 600, fontSize: 14 }}>Récord también al subir repeticiones</span>
              <span className="small mute">Para ejercicios donde no es normal subir peso a menudo, como dominadas, sentadilla o flexiones. En el resto, el récord solo salta al subir el peso.</span>
            </span>
          </label>
          <div className="field"><label>Alternativas («máquina ocupada»)</label>
            {alts.length > 0 && <div className="row wrap" style={{ ['--gap' as string]: '6px' }}>{alts.map((a) => (
              <span key={a} className="pill row" style={{ background: 'var(--blue-soft)', color: 'var(--blue-deep)', ['--gap' as string]: '4px' }}>{rows.find((r) => r.id === a)?.name ?? 'Ejercicio'}
                <button aria-label="Quitar alternativa" onClick={() => setAlts(alts.filter((x) => x !== a))} style={{ display: 'inline-flex', color: 'inherit' }}><Icon name="x" size={12} /></button></span>))}</div>}
            <select className="input" aria-label="Añadir alternativa" value="" onChange={(e) => e.target.value && setAlts([...alts, e.target.value])}>
              <option value="">Añadir alternativa…</option>
              {rows.filter((r) => r.id !== editId && !alts.includes(r.id)).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
            <span className="tiny mute">El cliente verá un botón para cambiar a una de estas si la máquina está ocupada.</span>
          </div>
          <div className="row">{(editId || open) && <button className="btn ghost" onClick={() => { reset(); setOpen(false) }}>Cancelar</button>}<button className="btn grow" disabled={!!busy} onClick={save}>{editId ? 'Guardar cambios' : 'Añadir a la biblioteca'}</button></div>
        </section>
        <section className="stack" style={{ flex: '2 1 380px', minWidth: 0, ['--gap' as string]: '10px' }}>
          <input className="input" placeholder="Buscar ejercicio" aria-label="Buscar ejercicio" value={q} onChange={(e) => setQ(e.target.value)} />
          {rows.length === 0 && <div className="card empty"><strong>Tu biblioteca está vacía</strong><br />Añade tus ejercicios con su vídeo. Después podrás usarlos en tus entrenamientos.</div>}
          {list.map((x) => {
            const yt = youtubeId(x.video_url)
            return (
              <div key={x.id} className="card row pop" style={{ padding: 12 }}>
                {x.poster_path ? <Poster path={x.poster_path} /> : yt ? <img src={`https://i.ytimg.com/vi/${yt}/mqdefault.jpg`} alt="" style={{ width: 80, height: 54, objectFit: 'cover', borderRadius: 12, flexShrink: 0 }} />
                  : <span className="avatar" style={{ width: 54, height: 54, borderRadius: 12, background: 'var(--line-2)', color: 'var(--mute-2)' }}><Icon name="play" fill size={18} /></span>}
                <span className="stack grow" style={{ ['--gap' as string]: '2px' }}>
                  <strong style={{ fontSize: 14 }}>{x.name}</strong>
                  <span className="small mute">{[x.muscle_group, x.equipment].filter(Boolean).join(' · ') || 'Sin grupo'}{x.pr_reps ? ' · Récord por reps' : ''}{x.alternatives?.length ? ` · ${x.alternatives.length} ${x.alternatives.length === 1 ? 'alternativa' : 'alternativas'}` : ''}</span>
                </span>
                <button className="btn sm ghost" onClick={() => { setEditId(x.id); setAlts(x.alternatives ?? []); setVid({ video_path: x.video_path ?? null, poster_path: x.poster_path ?? null }); setF({ name: x.name, video_url: x.video_url ?? '', muscle_group: x.muscle_group ?? '', equipment: x.equipment ?? '', instructions: x.instructions ?? '', pr_reps: !!x.pr_reps }); document.querySelector('.shell-scroll')?.scrollTo({ top: 0, behavior: 'smooth' }) }} aria-label={`Editar ${x.name}`}><Icon name="edit" size={16} /></button>
                <button className="btn sm ghost" onClick={() => { if (confirm(`¿Borrar «${x.name}» de la biblioteca?`)) void remove(x.id) }} aria-label={`Borrar ${x.name}`}><Icon name="trash" size={16} /></button>
              </div>
            )
          })}
        </section>
      </div>
    </div>
  )
}

function Poster({ path }: { path: string }) {
  const [ref, seen] = useSeen<HTMLSpanElement>()
  const src = useSigned(seen ? path : null)
  return <span ref={ref} style={{ width: 80, height: 54, borderRadius: 12, flexShrink: 0, background: src ? `#111 url(${src}) center/cover` : 'var(--line-2)' }} />
}
