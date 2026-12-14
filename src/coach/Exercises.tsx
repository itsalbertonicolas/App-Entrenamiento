import { useState } from 'react'
import { must, supabase, type Exercise } from '../lib/supabase'
import { useSession } from '../lib/session'
import { youtubeId } from '../lib/format'
import { useList } from './data'
import { Icon } from '../ui/Icon'
import { Loading } from '../ui/bits'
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

  async function save() {
    if (!f.name.trim()) return toast('Ponle nombre al ejercicio')
    if (f.video_url && !youtubeId(f.video_url)) return toast('El enlace de YouTube no parece válido')
    const row = { ...Object.fromEntries(Object.entries(f).filter(([k]) => k !== 'pr_reps').map(([k, v]) => [k, String(v).trim() || null])), pr_reps: f.pr_reps }
    if (editId) await must(supabase.from('exercises').update(row).eq('id', editId))
    else await must(supabase.from('exercises').insert({ ...row, coach_id: profile!.id }))
    toast(editId ? 'Ejercicio actualizado' : 'Ejercicio añadido'); setF(EMPTY); setEditId(null); reload()
  }
  async function remove(id: string) {
    const { error } = await supabase.from('exercises').delete().eq('id', id)
    if (error) return toast('No se puede borrar: se usa en algún entrenamiento o registro')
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
      <h1 className="display h1">Biblioteca de ejercicios</h1>
      <div className="row wrap" style={{ alignItems: 'flex-start', ['--gap' as string]: '18px' }}>
        <section className="card stack" style={{ flex: '1 1 300px' }}>
          <strong>{editId ? 'Editar ejercicio' : 'Añadir ejercicio'}</strong>
          {fld('name', 'Nombre')}{fld('video_url', 'Enlace de YouTube (privado u oculto)', 'https://youtu.be/…')}
          <div className="grid">{fld('muscle_group', 'Grupo muscular')}{fld('equipment', 'Material')}</div>
          {fld('instructions', 'Instrucciones')}
          <label className="row" style={{ ['--gap' as string]: '12px', alignItems: 'flex-start', cursor: 'pointer', background: 'var(--bg)', borderRadius: 14, padding: '12px 14px' }}>
            <input type="checkbox" checked={f.pr_reps} onChange={(e) => setF({ ...f, pr_reps: e.target.checked })} style={{ width: 20, height: 20, marginTop: 2, accentColor: 'var(--blue)', flexShrink: 0 }} />
            <span className="stack" style={{ ['--gap' as string]: '2px' }}>
              <span style={{ fontWeight: 600, fontSize: 14 }}>Récord también al subir repeticiones</span>
              <span className="small mute">Para ejercicios donde no es normal subir peso a menudo, como dominadas, sentadilla o flexiones. En el resto, el récord solo salta al subir el peso.</span>
            </span>
          </label>
          <div className="row">{editId && <button className="btn ghost" onClick={() => { setEditId(null); setF(EMPTY) }}>Cancelar</button>}<button className="btn grow" onClick={save}>{editId ? 'Guardar cambios' : 'Añadir a la biblioteca'}</button></div>
        </section>
        <section className="stack" style={{ flex: '2 1 380px', minWidth: 0, ['--gap' as string]: '10px' }}>
          <input className="input" placeholder="Buscar ejercicio" aria-label="Buscar ejercicio" value={q} onChange={(e) => setQ(e.target.value)} />
          {rows.length === 0 && <div className="card empty"><strong>Tu biblioteca está vacía</strong><br />Añade tus ejercicios con su vídeo. Después podrás usarlos en tus entrenamientos.</div>}
          {list.map((x) => {
            const yt = youtubeId(x.video_url)
            return (
              <div key={x.id} className="card row pop" style={{ padding: 12 }}>
                {yt ? <img src={`https://i.ytimg.com/vi/${yt}/mqdefault.jpg`} alt="" style={{ width: 80, height: 54, objectFit: 'cover', borderRadius: 12, flexShrink: 0 }} />
                  : <span className="avatar" style={{ width: 54, height: 54, borderRadius: 12, background: 'var(--line-2)', color: 'var(--mute-2)' }}><Icon name="play" fill size={18} /></span>}
                <span className="stack grow" style={{ ['--gap' as string]: '2px' }}>
                  <strong style={{ fontSize: 14 }}>{x.name}</strong>
                  <span className="small mute">{[x.muscle_group, x.equipment].filter(Boolean).join(' · ') || 'Sin grupo'}{x.pr_reps ? ' · Récord por reps' : ''}</span>
                </span>
                <button className="btn sm ghost" onClick={() => { setEditId(x.id); setF({ name: x.name, video_url: x.video_url ?? '', muscle_group: x.muscle_group ?? '', equipment: x.equipment ?? '', instructions: x.instructions ?? '', pr_reps: !!x.pr_reps }); document.querySelector('.shell-scroll')?.scrollTo({ top: 0, behavior: 'smooth' }) }} aria-label={`Editar ${x.name}`}><Icon name="edit" size={16} /></button>
                <button className="btn sm ghost" onClick={() => remove(x.id)} aria-label={`Borrar ${x.name}`}><Icon name="trash" size={16} /></button>
              </div>
            )
          })}
        </section>
      </div>
    </div>
  )
}
