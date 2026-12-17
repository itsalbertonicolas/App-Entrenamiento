import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useSession } from '../lib/session'
import { must, supabase, upload, type Metric, removeMedia } from '../lib/supabase'
import { iso, num, shortDate } from '../lib/format'
import { useMetrics } from './data'
import { useSigned } from '../ui/bits'
import { useToast } from '../ui/Toast'
import { TrendChart } from '../ui/TrendChart'
import { Achievements, MonthlyReport, PhotoCompare } from './Progress'
import { Icon } from '../ui/Icon'
import { bestSet, exerciseHistory, fmtSet, useRecords, type Session } from '../lib/training'
import { Sheet } from '../ui/bits'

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
  const [photos, setPhotos] = useState<{ id: string; date: string; angle: string; path: string }[]>([])
  const [params] = useSearchParams()
  const revision = params.get('revision')
  const toast = useToast()
  type Tab = 'peso' | 'fotos' | 'medidas' | 'pasos' | 'records' | 'informe' | 'logros'
  const [tab, setTab] = useState<Tab>((['informe', 'logros', 'fotos', 'records'] as string[]).includes(params.get('tab') ?? '') ? params.get('tab') as Tab : 'peso')
  const [compare, setCompare] = useState(false)

  const loadPhotos = async () => {
    const { data } = await supabase.from('progress_photos').select('*').eq('athlete_id', athleteId).order('date', { ascending: false })
    setPhotos(data ?? [])
  }
  useEffect(() => { loadPhotos() }, [athleteId]) // eslint-disable-line

  async function save(keys: readonly K[], f: Record<string, string>, clear: () => void) {
    const row: Record<string, number | string> = { athlete_id: athleteId, date: iso(new Date()) }
    for (const k of keys) if (f[k]) row[k] = Number(f[k].replace(k === 'steps' ? /[.,]/g : ',', k === 'steps' ? '' : '.'))
    if (Object.keys(row).length <= 2) return toast('Rellena al menos un dato')
    await must(supabase.from('body_metrics').upsert(row as never, { onConflict: 'athlete_id,date' }))
    if (revision) await supabase.from('calendar_items').update({ done_at: new Date().toISOString() }).eq('id', revision)
    clear(); reload(); toast(revision ? 'Revisión enviada a tu entrenador' : 'Guardado')
  }

  async function addPhoto(angle: string, file?: File) {
    if (!file) return
    const path = `${athleteId}/fotos/${Date.now()}-${angle}.${file.name.split('.').pop() || 'jpg'}`
    await upload(path, file)
    await must(supabase.from('progress_photos').insert({ athlete_id: athleteId, angle, path }))
    loadPhotos(); toast('Foto guardada')
  }

  async function removePhoto(id: string, path: string) {
    await must(supabase.from('progress_photos').delete().eq('id', id))
    await removeMedia(path)
    setPhotos((ph) => ph.filter((x) => x.id !== id)); toast('Foto eliminada')
  }

  return (
    <div className="stack" style={{ ['--gap' as string]: '16px' }}>
      {revision && <div className="card small pop" style={{ background: 'var(--blue-soft)', color: 'var(--blue-deep)' }}>Revisión: registra tu peso, fotos y medidas de hoy.</div>}

      {/* Las pestañas no caben todas: se deslizan, con un difuminado que indica que hay más a la derecha */}
      <div className="seg evo-tabs more-right" role="tablist" onScroll={(e) => { const t = e.currentTarget; t.classList.toggle('more-right', t.scrollLeft + t.clientWidth < t.scrollWidth - 4) }}>
        {([['peso', 'Peso'], ['fotos', 'Fotos'], ['medidas', 'Medidas'], ['pasos', 'Pasos'], ['records', 'Récords'], ['informe', 'Informe'], ['logros', 'Logros']] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} aria-pressed={tab === k} onClick={(e) => { setTab(k); e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }) }}>{l}</button>
        ))}
      </div>

      <div key={tab} className="enter">
      {tab === 'peso' && <MetricCard title="Peso" keys={['weight']} metrics={metrics} canEdit={canEdit} onSave={save} />}

      {tab === 'fotos' && <section className="card stack" style={{ borderRadius: 24 }}>
        <span className="h2" style={{ fontSize: 15 }}>Fotos</span>
        <span className="small mute">Hazte las fotos con la misma luz y postura que el ejemplo.</span>
        <div className="grid" style={{ ['--cols' as string]: 3, gap: 8 }}>
          {(['frontal', 'lateral', 'espalda'] as const).map((a) => {
            const inner = (
              <>
                <Mannequin pose={a} />
                <span className="tiny" style={{ position: 'absolute', left: 0, right: 0, bottom: 6, textAlign: 'center', fontWeight: 700, color: 'var(--blue-deep)' }}>
                  {canEdit ? '+ ' : ''}{a[0]!.toUpperCase() + a.slice(1)}
                </span>
              </>
            )
            const st = { aspectRatio: '3/4', borderRadius: 16, background: 'var(--blue-soft)', position: 'relative' as const, overflow: 'hidden', display: 'block', cursor: canEdit ? 'pointer' : 'default' }
            return canEdit
              ? <label key={a} className="press" style={st}>{inner}<input type="file" accept="image/*" className="visually-hidden" onChange={(e) => addPhoto(a, e.target.files?.[0])} /></label>
              : <div key={a} style={st}>{inner}</div>
          })}
        </div>
        {photos.length > 1 && <button className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setCompare(!compare)}>{compare ? 'Ver todas las fotos' : 'Comparar fotos'}</button>}
        {compare && <PhotoCompare photos={photos} />}
        {photos.length > 0 && !compare && <span className="small mute" style={{ paddingTop: 4 }}>Fotos subidas</span>}
        {photos.length > 0 && !compare && (
          <div className="grid" style={{ ['--cols' as string]: 3, gap: 8 }}>
            {photos.map((p) => <Photo key={p.id} path={p.path} label={`${shortDate(p.date)} · ${p.angle}`} onDelete={canEdit ? () => removePhoto(p.id, p.path) : undefined} />)}
          </div>
        )}
      </section>}

      {tab === 'medidas' && <MetricCard title="Medidas" keys={['waist', 'hip', 'chest', 'arm', 'thigh']} metrics={metrics} canEdit={canEdit} onSave={save} list />}

      {tab === 'pasos' && <MetricCard title="Pasos" keys={['steps']} metrics={metrics} canEdit={canEdit} onSave={save} />}

      {tab === 'records' && <Records athleteId={athleteId} />}
      {tab === 'informe' && <MonthlyReport athleteId={athleteId} />}
      {tab === 'logros' && <Achievements athleteId={athleteId} />}
      </div>
    </div>
  )
}

/** Tarjeta de un bloque (peso, medidas o pasos): valor actual, gráfica y registro de hoy. */
function MetricCard({ title, keys, metrics, canEdit, onSave, list }: {
  title: string; keys: readonly K[]; metrics: Metric[] | null; canEdit: boolean; list?: boolean
  onSave: (keys: readonly K[], f: Record<string, string>, clear: () => void) => Promise<unknown>
}) {
  const [k, setK] = useState<K>(keys[0]!)
  const [form, setForm] = useState<Record<string, string>>({})
  const [range, setRange] = useState<number>(90)
  const s = SERIES.find((x) => x.k === k)!
  const all = (metrics ?? []).filter((m) => m[k] != null)
  const since = iso(new Date(Date.now() - range * 864e5))
  const vals = range ? all.filter((m) => m.date >= since) : all
  const first = vals[0]?.[k] as number | undefined, last = vals.at(-1)?.[k] as number | undefined
  const delta = first != null && last != null && vals.length > 1 ? last - first : null
  const fmt = (v: number) => (k === 'steps' ? v.toLocaleString('es-ES') : num(v))
  return (
    <section className="card stack" style={{ ['--gap' as string]: '10px', borderRadius: 24 }}>
      <span className="h2" style={{ fontSize: 15 }}>{title}</span>
      {keys.length > 1 && (
        <div className="row wrap" style={{ ['--gap' as string]: '6px' }}>
          {keys.map((x) => <button key={x} className="chip" aria-pressed={k === x} onClick={() => setK(x)}>{SERIES.find((y) => y.k === x)!.label}</button>)}
        </div>
      )}
      <div className="stack" style={{ ['--gap' as string]: '2px' }}>
        <span className="display" style={{ fontSize: 32 }}>{last != null ? `${fmt(last)} ${s.unit}` : '—'}</span>
        {delta != null && <span className="small" style={{ color: 'var(--blue)', fontWeight: 600 }}>{delta > 0 ? '+' : ''}{fmt(delta)} {s.unit} desde {shortDate(vals[0]!.date)}</span>}
      </div>
      <div className="seg" style={{ alignSelf: 'flex-start' }}>
        {([[30, '1 mes'], [90, '3 meses'], [180, '6 meses'], [0, 'Todo']] as const).map(([d, l]) => <button key={d} aria-pressed={range === d} onClick={() => setRange(d)}>{l}</button>)}
      </div>
      <div key={k + range}><TrendChart points={vals.map((m) => ({ date: m.date, v: m[k] as number }))} unit={s.unit} fmt={fmt} /></div>
      {list && (
        <div className="stack" style={{ ['--gap' as string]: '0px' }}>
          {keys.map((x) => {
            const v = (metrics ?? []).filter((m) => m[x] != null)
            const a = v[0]?.[x] as number | undefined, b = v.at(-1)?.[x] as number | undefined
            return (
              <div key={x} className="row between" style={{ padding: '10px 0', borderTop: '1px solid var(--line-2)', fontSize: 14 }}>
                <span>{SERIES.find((y) => y.k === x)!.label}</span>
                <span className="row"><strong>{b != null ? `${num(b)} cm` : '—'}</strong>
                  <span className="small" style={{ color: 'var(--blue)', fontWeight: 600, minWidth: 56, textAlign: 'right' }}>{a != null && b != null && v.length > 1 ? `${b - a > 0 ? '+' : ''}${num(b - a)} cm` : ''}</span></span>
              </div>
            )
          })}
        </div>
      )}
      {canEdit && (
        <div className="stack" style={{ ['--gap' as string]: '10px', paddingTop: 6, borderTop: '1px solid var(--line-2)' }}>
          <span className="small mute">Registrar hoy</span>
          <div className="grid" style={{ ['--cols' as string]: keys.length > 1 ? 2 : 1 }}>
            {keys.map((x) => {
              const d = SERIES.find((y) => y.k === x)!
              return (
                <div key={x} className="field"><label htmlFor={'m-' + x}>{d.label}{d.unit && ` (${d.unit})`}</label>
                  <input id={'m-' + x} className="input" inputMode="decimal" value={form[x] ?? ''} onChange={(e) => setForm({ ...form, [x]: e.target.value })} /></div>
              )
            })}
          </div>
          <button className="btn" onClick={() => onSave(keys, form, () => setForm({}))}>Guardar</button>
        </div>
      )}
    </section>
  )
}

/** Silueta de ejemplo para cada tipo de foto. */
function Mannequin({ pose }: { pose: 'frontal' | 'lateral' | 'espalda' }) {
  const c = '#9DB6F5', d = '#7C9CEB'
  return (
    <svg viewBox="0 0 60 80" style={{ position: 'absolute', inset: '6px 0 18px', width: '100%', height: 'calc(100% - 24px)' }} aria-hidden>
      {pose === 'lateral' ? (
        <g fill={c} stroke={c} strokeLinecap="round" strokeLinejoin="round">
          <circle cx="30" cy="9.5" r="5.8" stroke="none" />
          <path d="M28 15v4" strokeWidth="4" />
          <path d="M26 19.5q4-1.5 8 0.5q1.5 6 0.5 12q-0.8 5 0.5 12h-10q1.2-6 0-12q-1-7 1-12.5z" stroke="none" />
          <path d="M29.5 21.5q1.2 9 0.3 20" fill="none" stroke={d} strokeWidth="4.5" />
          <path d="M28 44l-0.8 32M32 44l1.2 32" fill="none" strokeWidth="6" />
          <path d="M27 77h4M33 77h4.5" fill="none" stroke={d} strokeWidth="2.5" />
        </g>
      ) : (
        <g fill={c} stroke={c} strokeLinecap="round" strokeLinejoin="round">
          <circle cx="30" cy="9.5" r="5.8" stroke="none" />
          <path d="M30 15v4" strokeWidth="4.5" />
          <path d="M21 19.5q9-2.5 18 0q1 7-1.5 13q-1.2 5.5 0 11.5h-15q1.2-6 0-11.5q-2.5-6-1.5-13z" stroke="none" />
          <path d="M20.5 21.5q-3 7-3.2 12.5t-0.3 10M39.5 21.5q3 7 3.2 12.5t0.3 10" fill="none" stroke={d} strokeWidth="4.2" />
          <path d="M26.5 44l-0.6 32M33.5 44l0.6 32" fill="none" strokeWidth="6.2" />
          <path d="M23.5 77h3.5M33.5 77h3.5" fill="none" stroke={d} strokeWidth="2.5" />
          {pose === 'espalda' && <path d="M30 21.5v20" fill="none" stroke={d} strokeWidth="1" />}
          {pose === 'espalda' && <path d="M25 24q2.5 3 0 7M35 24q-2.5 3 0 7" fill="none" stroke={d} strokeWidth="0.9" />}
        </g>
      )}
    </svg>
  )
}

function Photo({ path, label, onDelete }: { path: string; label: string; onDelete?: () => void }) {
  const src = useSigned(path)
  const [ask, setAsk] = useState(false)
  return (
    <div style={{ aspectRatio: '3/4', borderRadius: 14, overflow: 'hidden', background: 'var(--blue-soft)', position: 'relative' }}>
      <a href={src} target="_blank" rel="noreferrer" style={{ position: 'absolute', inset: 0 }}>
        {src && <img src={src} alt={label} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
      </a>
      <span className="tiny" style={{ position: 'absolute', left: 6, bottom: 6, background: 'rgba(11,11,18,.6)', color: '#fff', padding: '2px 6px', borderRadius: 6, pointerEvents: 'none' }}>{label}</span>
      {onDelete && (ask
        ? <div className="pop" style={{ position: 'absolute', inset: 0, background: 'rgba(11,11,18,.55)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            <button className="btn sm" style={{ background: '#DC2626' }} onClick={onDelete}>Eliminar</button>
            <button className="btn sm white" onClick={() => setAsk(false)}>Cancelar</button>
          </div>
        : <button aria-label="Eliminar foto" onClick={() => setAsk(true)} style={{ position: 'absolute', top: 6, right: 6, width: 30, height: 30, borderRadius: '50%', background: 'rgba(255,255,255,.92)', color: 'var(--ink)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="trash" size={15} /></button>)}
    </div>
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

function Records({ athleteId }: { athleteId: string }) {
  const recs = useRecords(athleteId)
  const [sel, setSel] = useState<{ name: string; sessions: Session[] | null } | null>(null)
  async function open(id: string, name: string) {
    setSel({ name, sessions: null })
    const h = await exerciseHistory(athleteId, [id])
    setSel({ name, sessions: h.get(id) ?? [] })
  }
  if (!recs) return <div className="card empty small">Cargando…</div>
  if (!recs.length) return <div className="card empty small">Aquí aparecerán tus mejores marcas en cada ejercicio cuando registres entrenos.</div>
  const recent = Date.now() - 14 * 864e5
  return (
    <section className="card stack" style={{ borderRadius: 24, ['--gap' as string]: '2px', padding: '8px 16px' }}>
      {recs.map((r) => (
        <button key={r.exerciseId} className="row press" onClick={() => open(r.exerciseId, r.name)} aria-label={`Ver progreso de ${r.name}`} style={{ width: '100%', textAlign: 'left', padding: '12px 0', borderBottom: '1px solid var(--line-2)', ['--gap' as string]: '12px' }}>
          <span className="avatar" style={{ width: 40, height: 40, borderRadius: 12, background: new Date(r.date).getTime() > recent ? 'linear-gradient(135deg,#FACC15,#F59E0B)' : 'var(--blue-soft)', color: new Date(r.date).getTime() > recent ? '#fff' : 'var(--blue)', flexShrink: 0 }}>
            <Icon name="trophy" size={19} />
          </span>
          <span className="stack grow" style={{ ['--gap' as string]: '2px', minWidth: 0 }}>
            <span style={{ fontWeight: 600, fontSize: 14 }}>{r.name}</span>
            <span className="tiny mute">{shortDate(r.date)} · {r.sessions} {r.sessions === 1 ? 'sesión' : 'sesiones'}</span>
          </span>
          <span className="display" style={{ fontSize: 16, whiteSpace: 'nowrap' }}>{fmtSet({ ...r.best, rir: null })}</span>
        </button>
      ))}
      <span className="tiny mute" style={{ padding: '10px 0 4px' }}>Toca un ejercicio para ver cómo han subido tus cargas.</span>
      {sel && <LoadSheet name={sel.name} sessions={sel.sessions} onClose={() => setSel(null)} />}
    </section>
  )
}

/** Progreso de cargas de un ejercicio: peso máximo y 1RM estimado por sesión. */
function LoadSheet({ name, sessions, onClose }: { name: string; sessions: Session[] | null; onClose: () => void }) {
  const [mode, setMode] = useState<'peso' | 'rm'>('peso')
  const pts = (sessions ?? []).map((x) => {
    const b = bestSet(x.sets)
    // 1RM estimado (Epley) con la mejor serie de la sesión
    const rm = Math.max(0, ...x.sets.filter((s) => s.weight != null && s.reps).map((s) => s.weight! * (1 + s.reps! / 30)))
    return { date: x.date, v: mode === 'peso' ? b?.weight ?? NaN : rm ? Math.round(rm * 2) / 2 : NaN }
  }).filter((p) => !isNaN(p.v)).reverse()
  const kg = (v: number) => `${String(v).replace('.', ',')} kg`
  const diff = pts.length >= 2 ? pts.at(-1)!.v - pts[0]!.v : 0
  return (
    <Sheet title={name} onClose={onClose}>
      {!sessions ? <div className="empty small">Cargando…</div> : (
        <div className="stack" style={{ ['--gap' as string]: '14px' }}>
          <div className="seg">
            <button aria-pressed={mode === 'peso'} onClick={() => setMode('peso')}>Peso máximo</button>
            <button aria-pressed={mode === 'rm'} onClick={() => setMode('rm')}>1RM estimado</button>
          </div>
          {pts.length >= 2 && <span className="small" style={{ fontWeight: 600, color: diff >= 0 ? 'var(--blue)' : 'var(--warn-deep)' }}>{diff >= 0 ? '+' : ''}{kg(Math.round(diff * 10) / 10)} desde {shortDate(pts[0]!.date)}</span>}
          <TrendChart points={pts} unit="kg" fmt={kg} />
          {mode === 'rm' && <span className="tiny mute">El 1RM estimado es el peso que podrías levantar una vez, calculado a partir de tu mejor serie (fórmula de Epley). Es orientativo.</span>}
          <div className="stack" style={{ ['--gap' as string]: '6px' }}>
            {sessions.slice(0, 10).map((x) => (
              <div key={x.logId} className="row between small" style={{ padding: '8px 0', borderTop: '1px solid var(--line-2)' }}>
                <span>{shortDate(x.date)}</span><span className="mute">{x.sets.map((s) => fmtSet({ ...s, rir: null })).join(' · ')}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Sheet>
  )
}
