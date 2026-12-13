import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useSession } from '../lib/session'
import { supabase, signedUrl } from '../lib/supabase'
import { DAYS, addDays, iso, num } from '../lib/format'
import { useMetrics, useWeek, weekAdherence, thisWeek } from './data'
import { LineChart, Ring } from '../ui/bits'
import { Icon } from '../ui/Icon'

type Res = { id: string; title: string; kind: 'pdf' | 'video' | 'file'; url: string | null; path: string | null }

export default function Home() {
  const { profile } = useSession()
  const [ws] = useState(thisWeek)
  const { items } = useWeek(profile?.id, ws)
  const { metrics } = useMetrics(profile?.id)
  const [res, setRes] = useState<Res[]>([])

  useEffect(() => {
    if (!profile) return
    supabase.from('resource_assignments').select('resources(id,title,kind,url,path)').eq('athlete_id', profile.id).order('assigned_at', { ascending: false })
      .then(({ data }) => setRes(((data ?? []) as unknown as { resources: Res }[]).map((r) => r.resources).filter(Boolean)))
  }, [profile])

  const adh = weekAdherence(items ?? [])
  const today = iso(new Date())
  const weights = (metrics ?? []).filter((m) => m.weight != null)
  const lastW = weights.at(-1)?.weight
  const diffW = weights.length > 1 ? (weights.at(-1)!.weight! - weights[0]!.weight!) : null
  const weekSteps = (metrics ?? []).filter((m) => m.steps != null && m.date >= iso(ws))
  const avgSteps = weekSteps.length ? Math.round(weekSteps.reduce((s, m) => s + m.steps!, 0) / weekSteps.length) : null
  const remaining = (items ?? []).filter((i) => i.kind === 'workout' && !i.done_at && i.date >= today)

  async function open(r: Res) {
    const url = r.path ? await signedUrl(r.path) : r.url
    if (url) window.open(url, '_blank', 'noopener')
  }

  return (
    <main className="page stack" style={{ ['--gap' as string]: '18px' }}>
      <section className="card stack enter" style={{ ['--gap' as string]: '18px', borderRadius: 26 }}>
        <div className="row" style={{ ['--gap' as string]: '18px' }}>
          <Ring pct={adh.pct} label={`Cumplimiento semanal ${Math.round(adh.pct)}%`} />
          <div className="stack" style={{ ['--gap' as string]: '4px' }}>
            <h1 className="display" style={{ fontSize: 22 }}>Tu semana</h1>
            <span className="small mute" style={{ lineHeight: 1.4 }}>
              {adh.planned === 0 ? 'Tu entrenador aún no te ha asignado tareas esta semana.'
                : `${adh.done} de ${adh.planned} tareas hechas.` + (remaining.length ? ` Te quedan ${remaining.length} entrenos.` : ' ¡Semana completa!')}
            </span>
          </div>
        </div>
        <div className="grid" style={{ ['--cols' as string]: 7, gap: 6 }}>
          {DAYS.map((l, i) => {
            const d = iso(addDays(ws, i))
            const di = (items ?? []).filter((x) => x.date === d && x.kind !== 'rest')
            const done = di.length > 0 && di.every((x) => x.done_at)
            const planned = di.length > 0
            return (
              <Link key={l} to={`/agenda?d=${d}`} className="stack press" style={{ ['--gap' as string]: '6px', alignItems: 'center', textDecoration: 'none', color: 'var(--ink)' }}>
                <span className="tiny mute">{l}</span>
                <span style={{ width: 34, height: 34, borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 600,
                  background: done ? '#16A34A' : d === today ? 'var(--blue-soft)' : 'transparent', border: planned && !done ? '1.5px dashed var(--blue)' : d === today ? '1.5px solid var(--blue)' : '1.5px solid transparent',
                  color: done ? '#fff' : planned ? 'var(--blue)' : 'var(--mute-2)' }}>{done ? <Icon name="check" size={18} /> : addDays(ws, i).getDate()}</span>
              </Link>
            )
          })}
        </div>
      </section>

      <section className="grid enter-2" style={{ ['--cols' as string]: 3 }}>
        <Stat label="Entrenos" value={`${(items ?? []).filter((i) => i.kind === 'workout' && i.done_at).length}/${(items ?? []).filter((i) => i.kind === 'workout').length}`} />
        <Stat label="Pasos/día" value={avgSteps ? avgSteps.toLocaleString('es-ES') : '—'} />
        <Stat label="Peso" value={num(lastW)} />
      </section>

      <Link to="/evolucion" className="card stack press enter-3" style={{ textDecoration: 'none', color: 'inherit', ['--gap' as string]: '8px' }}>
        <div className="row between"><span className="h2" style={{ fontSize: 15 }}>Tu evolución</span><span className="small" style={{ color: 'var(--blue)', fontWeight: 600 }}>Ver todo</span></div>
        <LineChart values={weights.slice(-12).map((m) => m.weight!)} height={70} />
        {diffW != null && <span className="small mute">{diffW > 0 ? '+' : ''}{num(diffW)} kg desde tu primer registro</span>}
      </Link>

      <section className="stack enter-3">
        <h2 className="h2" style={{ fontSize: 15 }}>De tu entrenador</h2>
        {res.length === 0 && <div className="card empty small">Aquí aparecerán los vídeos y documentos que te comparta tu entrenador.</div>}
        {res.map((r) => (
          <button key={r.id} className="card row press" style={{ padding: 14, textAlign: 'left' }} onClick={() => open(r)}>
            <span className="avatar" style={{ width: 44, height: 44, borderRadius: 14, background: r.kind === 'video' ? 'var(--blue-soft)' : 'var(--ink)', color: r.kind === 'video' ? 'var(--blue)' : '#fff', fontSize: 11 }}>
              {r.kind === 'video' ? <Icon name="play" fill size={20} /> : r.kind === 'pdf' ? 'PDF' : <Icon name="file" size={20} />}
            </span>
            <span className="stack grow" style={{ ['--gap' as string]: '2px' }}>
              <span style={{ fontWeight: 600, fontSize: 14 }}>{r.title}</span>
              <span className="small mute">{r.kind === 'video' ? 'Vídeo' : r.kind === 'pdf' ? 'Documento PDF' : 'Archivo'}</span>
            </span>
          </button>
        ))}
      </section>
    </main>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card stack" style={{ padding: 14, ['--gap' as string]: '6px', borderRadius: 20 }}>
      <span className="tiny mute">{label}</span>
      <span className="display" style={{ fontSize: 22 }}>{value}</span>
    </div>
  )
}
