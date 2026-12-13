import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useSession } from '../lib/session'
import { must, supabase, upload, type Metric } from '../lib/supabase'
import { iso, num, shortDate } from '../lib/format'
import { useMetrics } from './data'
import { LineChart, useSigned } from '../ui/bits'
import { useToast } from '../ui/Toast'

const SERIES = [
  { k: 'weight', label: 'Peso', unit: 'kg' },
  { k: 'waist', label: 'Cintura', unit: 'cm' },
  { k: 'hip', label: 'Cadera', unit: 'cm' },
  { k: 'chest', label: 'Pecho', unit: 'cm' },
  { k: 'arm', label: 'Brazo', unit: 'cm' },
  { k: 'thigh', label: 'Muslo', unit: 'cm' },
  { k: 'steps', label: 'Pasos', unit: '' },
] as const
type K = (typeof SERIES)[number]['k']

/** Gráficas y registro de progreso. Reutilizable por el entrenador pasando athleteId. */
export function EvolutionView({ athleteId, canEdit }: { athleteId: string; canEdit: boolean }) {
  const { metrics, reload } = useMetrics(athleteId)
  const [k, setK] = useState<K>('weight')
  const [form, setForm] = useState<Record<string, string>>({})
  const [photos, setPhotos] = useState<{ id: string; date: string; angle: string; path: string }[]>([])
  const [params] = useSearchParams()
  const revision = params.get('revision')
  const toast = useToast()

  const loadPhotos = async () => {
    const { data } = await supabase.from('progress_photos').select('*').eq('athlete_id', athleteId).order('date', { ascending: false })
    setPhotos(data ?? [])
  }
  useEffect(() => { loadPhotos() }, [athleteId]) // eslint-disable-line

  const s = SERIES.find((x) => x.k === k)!
  const vals = (metrics ?? []).filter((m) => m[k] != null)
  const first = vals[0]?.[k] as number | undefined, last = vals.at(-1)?.[k] as number | undefined
  const delta = first != null && last != null ? last - first : null

  async function save() {
    const row: Record<string, number | string> = { athlete_id: athleteId, date: iso(new Date()) }
    for (const x of SERIES) if (form[x.k]) row[x.k] = Number(form[x.k].replace(',', '.').replace(/\./g, x.k === 'steps' ? '' : '.'))
    if (Object.keys(row).length <= 2) return toast('Rellena al menos un dato')
    await must(supabase.from('body_metrics').upsert(row as never, { onConflict: 'athlete_id,date' }))
    if (revision) await supabase.from('calendar_items').update({ done_at: new Date().toISOString() }).eq('id', revision)
    setForm({}); reload(); toast(revision ? 'Revisión enviada a tu entrenador' : 'Guardado')
  }

  async function addPhoto(angle: string, file?: File) {
    if (!file) return
    const path = `${athleteId}/fotos/${Date.now()}-${angle}.${file.name.split('.').pop() || 'jpg'}`
    await upload(path, file)
    await must(supabase.from('progress_photos').insert({ athlete_id: athleteId, angle, path }))
    loadPhotos(); toast('Foto guardada')
  }

  const lastRow = (metrics ?? []).at(-1)
  return (
    <div className="stack" style={{ ['--gap' as string]: '16px' }}>
      {revision && <div className="card small pop" style={{ background: 'var(--blue-soft)', color: 'var(--blue-deep)' }}>Revisión: registra tu peso, medidas y fotos de hoy y pulsa Guardar.</div>}
      <div className="noscroll row" style={{ overflowX: 'auto', ['--gap' as string]: '6px', margin: '0 -20px', padding: '0 20px' }}>
        {SERIES.map((x) => <button key={x.k} className="chip" aria-pressed={k === x.k} onClick={() => setK(x.k)} style={{ flexShrink: 0 }}>{x.label}</button>)}
      </div>
      <section className="card stack" style={{ ['--gap' as string]: '6px', borderRadius: 24 }}>
        <span className="small mute">{s.label}</span>
        <span className="display" style={{ fontSize: 34 }}>{last != null ? `${k === 'steps' ? last.toLocaleString('es-ES') : num(last)} ${s.unit}` : '—'}</span>
        {delta != null && <span className="small" style={{ color: 'var(--blue)', fontWeight: 600 }}>{delta > 0 ? '+' : ''}{num(delta)} {s.unit} desde {shortDate(vals[0]!.date)}</span>}
        <div style={{ marginTop: 8 }} key={k}><LineChart values={vals.slice(-20).map((m) => m[k] as number)} /></div>
      </section>

      {canEdit && (
        <section className="card stack" style={{ borderRadius: 24 }}>
          <span className="h2" style={{ fontSize: 15 }}>Registrar hoy</span>
          <div className="grid">
            {SERIES.map((x) => (
              <div key={x.k} className="field"><label htmlFor={'m-' + x.k}>{x.label}{x.unit && ` (${x.unit})`}</label>
                <input id={'m-' + x.k} className="input" inputMode="decimal" value={form[x.k] ?? ''} onChange={(e) => setForm({ ...form, [x.k]: e.target.value })} /></div>
            ))}
          </div>
          <button className="btn dark" onClick={save}>Guardar</button>
        </section>
      )}

      <section className="card stack" style={{ borderRadius: 24, ['--gap' as string]: '4px' }}>
        <span className="h2" style={{ fontSize: 15, paddingBottom: 6 }}>Medidas corporales</span>
        {SERIES.filter((x) => x.k !== 'steps' && x.k !== 'weight').map((x) => {
          const v = (metrics ?? []).filter((m) => m[x.k as keyof Metric] != null)
          const a = v[0]?.[x.k as keyof Metric] as number | undefined, b = v.at(-1)?.[x.k as keyof Metric] as number | undefined
          return (
            <div key={x.k} className="row between" style={{ padding: '10px 0', borderTop: '1px solid var(--line-2)', fontSize: 14 }}>
              <span>{x.label}</span>
              <span className="row"><strong>{b != null ? `${num(b)} cm` : '—'}</strong>
                <span className="small" style={{ color: 'var(--blue)', fontWeight: 600, minWidth: 56, textAlign: 'right' }}>{a != null && b != null && v.length > 1 ? `${b - a > 0 ? '+' : ''}${num(b - a)} cm` : ''}</span></span>
            </div>
          )
        })}
        {!lastRow && <span className="small mute">Todavía no hay registros.</span>}
      </section>

      <section className="card stack" style={{ borderRadius: 24 }}>
        <span className="h2" style={{ fontSize: 15 }}>Fotos de progreso</span>
        {canEdit && (
          <div className="grid" style={{ ['--cols' as string]: 3, gap: 8 }}>
            {['frontal', 'lateral', 'espalda'].map((a) => (
              <label key={a} className="press" style={{ height: 64, borderRadius: 16, background: 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                + {a[0]!.toUpperCase() + a.slice(1)}
                <input type="file" accept="image/*" className="visually-hidden" onChange={(e) => addPhoto(a, e.target.files?.[0])} />
              </label>
            ))}
          </div>
        )}
        {photos.length === 0 ? <span className="small mute">Sin fotos todavía.</span> : (
          <div className="grid" style={{ ['--cols' as string]: 3, gap: 8 }}>
            {photos.slice(0, 12).map((p) => <Photo key={p.id} path={p.path} label={`${shortDate(p.date)} · ${p.angle}`} />)}
          </div>
        )}
      </section>
    </div>
  )
}

function Photo({ path, label }: { path: string; label: string }) {
  const src = useSigned(path)
  return (
    <a href={src} target="_blank" rel="noreferrer" style={{ aspectRatio: '3/4', borderRadius: 14, overflow: 'hidden', background: 'var(--blue-soft)', position: 'relative', display: 'block' }}>
      {src && <img src={src} alt={label} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
      <span className="tiny" style={{ position: 'absolute', left: 6, bottom: 6, background: 'rgba(11,11,18,.6)', color: '#fff', padding: '2px 6px', borderRadius: 6 }}>{label}</span>
    </a>
  )
}

export default function Evolution() {
  const { profile } = useSession()
  if (!profile) return null
  return (
    <main className="page stack" style={{ ['--gap' as string]: '16px' }}>
      <h1 className="display h1">Evolución</h1>
      <EvolutionView athleteId={profile.id} canEdit />
    </main>
  )
}
