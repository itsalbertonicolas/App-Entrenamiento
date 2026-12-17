import { useState } from 'react'
import { must, supabase, upload, removeMedia } from '../lib/supabase'
import { useSession } from '../lib/session'
import { useClients, useList } from './data'
import { Icon } from '../ui/Icon'
import { Loading } from '../ui/bits'
import { useToast } from '../ui/Toast'

type Res = { id: string; title: string; kind: 'pdf' | 'video' | 'file'; url: string | null; path: string | null; resource_assignments: { athlete_id: string }[] }

/** PDFs y vídeos informativos que se comparten con los clientes. */
export default function Resources() {
  const { profile } = useSession()
  const toast = useToast()
  const { rows, reload } = useList<Res>('resources', '*, resource_assignments(athlete_id)', 'created_at')
  const { clients } = useClients()
  const [f, setF] = useState({ title: '', url: '' })
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState<string | null>(null)

  async function create() {
    if (!f.title.trim()) return toast('Ponle un título')
    if (!file && !f.url.trim()) return toast('Sube un archivo o pega un enlace')
    setBusy(true)
    try {
      let path: string | null = null
      if (file) path = await upload(`${profile!.id}/recursos/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`, file)
      const kind = file ? (file.type === 'application/pdf' ? 'pdf' : file.type.startsWith('video') ? 'video' : 'file') : 'video'
      await must(supabase.from('resources').insert({ coach_id: profile!.id, title: f.title.trim(), kind, url: f.url.trim() || null, path }))
      setF({ title: '', url: '' }); setFile(null); toast('Recurso creado'); reload()
    } catch (e) { toast((e as Error).message) } finally { setBusy(false) }
  }
  async function toggle(r: Res, athlete: string) {
    const on = r.resource_assignments.some((a) => a.athlete_id === athlete)
    if (on) await must(supabase.from('resource_assignments').delete().eq('resource_id', r.id).eq('athlete_id', athlete))
    else await must(supabase.from('resource_assignments').insert({ resource_id: r.id, athlete_id: athlete }))
    reload()
  }
  async function remove(r: Res) {
    if (r.path) await removeMedia(r.path)
    await must(supabase.from('resources').delete().eq('id', r.id)); reload()
  }

  if (!rows) return <Loading />
  return (
    <div className="stack enter" style={{ ['--gap' as string]: '18px' }}>
      <h1 className="display h1">Recursos</h1>
      <section className="card stack" style={{ maxWidth: 640 }}>
        <strong>Nuevo recurso</strong>
        <div className="field"><label htmlFor="r-t">Título</label><input id="r-t" className="input" placeholder="Ej.: Cómo tomarte las medidas" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
        <div className="field"><label htmlFor="r-u">Enlace de vídeo (YouTube)</label><input id="r-u" className="input" placeholder="https://youtu.be/…" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} disabled={!!file} /></div>
        <label className="btn ghost" style={{ cursor: 'pointer' }}><Icon name="file" size={18} />{file ? file.name : 'o sube un PDF o archivo'}
          <input type="file" className="visually-hidden" accept="application/pdf,video/*,image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
        <button className="btn" onClick={create} disabled={busy}>{busy ? 'Subiendo…' : 'Crear'}</button>
      </section>
      {rows.length === 0 && <div className="card empty">Aún no hay recursos.</div>}
      {rows.map((r) => (
        <section key={r.id} className="card stack">
          <div className="row">
            <span className="avatar" style={{ width: 40, height: 40, borderRadius: 12, background: r.kind === 'pdf' ? 'var(--ink)' : 'var(--blue-soft)', color: r.kind === 'pdf' ? '#fff' : 'var(--blue)', fontSize: 10 }}>{r.kind === 'pdf' ? 'PDF' : <Icon name={r.kind === 'video' ? 'play' : 'file'} size={18} />}</span>
            <span className="stack grow" style={{ ['--gap' as string]: '2px' }}><strong style={{ fontSize: 14 }}>{r.title}</strong><span className="small mute">Compartido con {r.resource_assignments.length}</span></span>
            <button className="btn sm" onClick={() => setOpen(open === r.id ? null : r.id)}>Compartir</button>
            <button className="btn sm ghost" aria-label="Borrar" onClick={() => { if (confirm(`¿Borrar «${r.title}»? Tus clientes dejarán de verlo.`)) void remove(r) }}><Icon name="trash" size={14} /></button>
          </div>
          {open === r.id && (
            <div className="row wrap pop" style={{ ['--gap' as string]: '6px' }}>
              {(clients ?? []).filter((c) => !c.isMe && c.status !== 'baja').map((c) => (
                <button key={c.id} className="chip" aria-pressed={r.resource_assignments.some((a) => a.athlete_id === c.id)} onClick={() => toggle(r, c.id)}>{c.full_name}</button>
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  )
}
