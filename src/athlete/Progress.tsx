import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { addDays, iso, num, shortDate, startOfWeek } from '../lib/format'
import { useRecords } from '../lib/training'
import { useSigned } from '../ui/bits'
import { Icon } from '../ui/Icon'

/* ---------------------------------------------------------------- Comparador de fotos */

type Photo = { id: string; date: string; angle: string; path: string }

/** Comparar dos fotos del mismo ángulo eligiendo las fechas. Se arrastra la línea para ver el antes y el después. */
export function PhotoCompare({ photos }: { photos: Photo[] }) {
  const angles = (['frontal', 'lateral', 'espalda'] as const).filter((a) => photos.filter((p) => p.angle === a).length >= 2)
  const [angle, setAngle] = useState<string>(angles[0] ?? 'frontal')
  const list = photos.filter((p) => p.angle === angle).sort((a, b) => a.date.localeCompare(b.date))
  const [aId, setA] = useState<string>('')
  const [bId, setB] = useState<string>('')
  const a = list.find((p) => p.id === aId) ?? list[0], b = list.find((p) => p.id === bId) ?? list.at(-1)
  const [pos, setPos] = useState(50)
  const srcA = useSigned(a?.path), srcB = useSigned(b?.path)
  if (!angles.length) return <span className="small mute">Para comparar necesitas al menos dos fotos del mismo ángulo en fechas distintas.</span>
  const days = a && b ? Math.round((new Date(b.date).getTime() - new Date(a.date).getTime()) / 864e5) : 0
  const pick = (v: string, set: (x: string) => void) => (
    <select className="input" style={{ height: 38 }} value={v} onChange={(e) => set(e.target.value)} aria-label="Fecha">
      {list.map((p) => <option key={p.id} value={p.id}>{shortDate(p.date)}</option>)}
    </select>
  )
  return (
    <div className="stack" style={{ ['--gap' as string]: '10px' }}>
      <div className="seg" style={{ alignSelf: 'flex-start' }}>
        {angles.map((x) => <button key={x} aria-pressed={angle === x} onClick={() => { setAngle(x); setA(''); setB('') }}>{x[0]!.toUpperCase() + x.slice(1)}</button>)}
      </div>
      <div className="grid" style={{ gap: 8 }}>
        <div className="field"><label>Antes</label>{pick(a?.id ?? '', setA)}</div>
        <div className="field"><label>Después</label>{pick(b?.id ?? '', setB)}</div>
      </div>
      <div style={{ position: 'relative', aspectRatio: '3/4', borderRadius: 18, overflow: 'hidden', background: 'var(--line-2)', touchAction: 'none', userSelect: 'none' }}
        onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); const r = e.currentTarget.getBoundingClientRect(); setPos(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100))) }}
        onPointerMove={(e) => { if (e.buttons !== 1) return; const r = e.currentTarget.getBoundingClientRect(); setPos(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100))) }}>
        {srcB && <img src={srcB} alt="Después" draggable={false} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />}
        {srcA && <img src={srcA} alt="Antes" draggable={false} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', clipPath: `inset(0 ${100 - pos}% 0 0)` }} />}
        <span style={{ position: 'absolute', top: 0, bottom: 0, left: `${pos}%`, width: 3, marginLeft: -1.5, background: '#fff', boxShadow: '0 0 8px rgba(0,0,0,.35)' }} />
        <span className="avatar" style={{ position: 'absolute', top: '50%', left: `${pos}%`, transform: 'translate(-50%,-50%)', width: 36, height: 36, background: '#fff', color: 'var(--ink)', boxShadow: '0 2px 10px rgba(0,0,0,.25)' }}>⇆</span>
        <span className="tiny" style={{ position: 'absolute', left: 8, top: 8, background: 'rgba(11,11,18,.6)', color: '#fff', padding: '3px 8px', borderRadius: 8 }}>{a && shortDate(a.date)}</span>
        <span className="tiny" style={{ position: 'absolute', right: 8, top: 8, background: 'rgba(11,11,18,.6)', color: '#fff', padding: '3px 8px', borderRadius: 8 }}>{b && shortDate(b.date)}</span>
      </div>
      {days > 0 && <span className="small mute" style={{ textAlign: 'center' }}>{days} días entre una foto y otra. Arrastra la línea para comparar.</span>}
    </div>
  )
}

/* ---------------------------------------------------------------- Informe mensual */

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

type Report = {
  planned: number; done: number; tasks: number; tasksDone: number; logs: number; rating: number | null
  w0: number | null; w1: number | null; waist0: number | null; waist1: number | null; steps: number | null; cardio: number; prs: number
}

/** Resumen del mes: entrenos, cumplimiento, récords, peso, medidas, pasos y actividad. */
export function MonthlyReport({ athleteId }: { athleteId: string }) {
  const now = new Date()
  const options = Array.from({ length: 6 }, (_, i) => new Date(now.getFullYear(), now.getMonth() - i, 1))
  const [sel, setSel] = useState(now.getDate() <= 7 ? 1 : 0)
  const m0 = options[sel]!, m1 = new Date(m0.getFullYear(), m0.getMonth() + 1, 1)
  const [r, setR] = useState<Report | null>(null)
  const recs = useRecords(athleteId)
  useEffect(() => {
    let live = true
    setR(null)
    const a = iso(m0), b = iso(m1)
    Promise.all([
      supabase.from('calendar_items').select('kind, done_at').eq('athlete_id', athleteId).gte('date', a).lt('date', b).not('kind', 'in', '(rest,message)'),
      supabase.from('workout_logs').select('rating').eq('athlete_id', athleteId).gte('performed_at', a).lt('performed_at', b),
      supabase.from('body_metrics').select('date, weight, waist, steps').eq('athlete_id', athleteId).gte('date', a).lt('date', b).order('date'),
      supabase.from('activities').select('duration_min').eq('athlete_id', athleteId).gte('date', a).lt('date', b),
    ]).then(([items, logs, met, act]) => {
      if (!live) return
      const it = items.data ?? [], ms = met.data ?? []
      const rated = (logs.data ?? []).filter((l) => l.rating != null)
      const w = ms.filter((x) => x.weight != null), wa = ms.filter((x) => x.waist != null), st = ms.filter((x) => x.steps != null)
      setR({
        planned: it.filter((i) => i.kind === 'workout').length, done: it.filter((i) => i.kind === 'workout' && i.done_at).length,
        tasks: it.length, tasksDone: it.filter((i) => i.done_at).length,
        logs: (logs.data ?? []).length, rating: rated.length ? rated.reduce((s, l) => s + l.rating!, 0) / rated.length : null,
        w0: w[0]?.weight ?? null, w1: w.at(-1)?.weight ?? null, waist0: wa[0]?.waist ?? null, waist1: wa.at(-1)?.waist ?? null,
        steps: st.length ? Math.round(st.reduce((s, x) => s + x.steps!, 0) / st.length) : null,
        cardio: (act.data ?? []).reduce((s, x) => s + x.duration_min, 0), prs: 0,
      })
    })
    return () => { live = false }
  }, [athleteId, sel]) // eslint-disable-line
  const prs = (recs ?? []).filter((x) => x.date >= iso(m0) && x.date < iso(m1))
  const pct = r && r.tasks ? Math.round((r.tasksDone / r.tasks) * 100) : null
  const diff = (x0: number | null, x1: number | null, unit: string) => x0 != null && x1 != null && x0 !== x1 ? `${x1 > x0 ? '+' : ''}${num(x1 - x0)} ${unit}` : null
  return (
    <section className="card stack" style={{ borderRadius: 24, ['--gap' as string]: '14px' }}>
      <div className="row between wrap">
        <span className="h2" style={{ fontSize: 17 }}>Informe de {MONTHS[m0.getMonth()]}</span>
        <select className="input" style={{ width: 170, height: 38 }} value={sel} onChange={(e) => setSel(Number(e.target.value))} aria-label="Mes">
          {options.map((d, i) => <option key={i} value={i}>{MONTHS[d.getMonth()]![0]!.toUpperCase() + MONTHS[d.getMonth()]!.slice(1)} {d.getFullYear()}</option>)}
        </select>
      </div>
      {!r ? <span className="small mute">Cargando…</span> : (
        <>
          <div className="grid" style={{ ['--cols' as string]: 2, gap: 10 }}>
            <Stat icon="dumbbell" label="Entrenos hechos" value={`${r.done} de ${r.planned}`} />
            <Stat icon="check" label="Cumplimiento" value={pct == null ? '—' : `${pct}%`} />
            <Stat icon="trophy" label="Récords nuevos" value={String(prs.length)} />
            <Stat icon="flame" label="Dureza media" value={r.rating == null ? '—' : `${num(r.rating)}/10`} />
            <Stat icon="trend" label="Peso" value={r.w1 == null ? '—' : `${num(r.w1)} kg`} note={diff(r.w0, r.w1, 'kg')} />
            <Stat icon="user" label="Cintura" value={r.waist1 == null ? '—' : `${num(r.waist1)} cm`} note={diff(r.waist0, r.waist1, 'cm')} />
            <Stat icon="play" label="Pasos al día" value={r.steps == null ? '—' : r.steps.toLocaleString('es-ES')} />
            <Stat icon="history" label="Otras actividades" value={r.cardio ? `${r.cardio} min` : '—'} />
          </div>
          {prs.length > 0 && <div className="stack" style={{ ['--gap' as string]: '4px' }}>
            <span className="tiny mute">Récords del mes</span>
            <span className="small">{prs.map((p) => p.name).join(' · ')}</span>
          </div>}
          <span className="small" style={{ background: 'var(--blue-soft)', color: 'var(--blue-deep)', borderRadius: 14, padding: '10px 12px', fontWeight: 600 }}>
            {pct == null ? 'Este mes no había tareas planificadas.' : pct >= 85 ? '¡Mes redondo! Has cumplido casi todo lo planificado.' : pct >= 60 ? 'Buen mes. Un poco más de constancia y será perfecto.' : 'Mes complicado. Habla con Alberto si necesitas ajustar el plan.'}
          </span>
        </>
      )}
    </section>
  )
}

function Stat({ icon, label, value, note }: { icon: string; label: string; value: string; note?: string | null }) {
  return (
    <div className="stack" style={{ ['--gap' as string]: '4px', background: 'var(--bg)', borderRadius: 16, padding: 12 }}>
      <span className="row tiny mute" style={{ ['--gap' as string]: '6px' }}><Icon name={icon} size={14} />{label}</span>
      <span className="display" style={{ fontSize: 19 }}>{value}</span>
      {note && <span className="tiny" style={{ color: 'var(--blue)', fontWeight: 600 }}>{note}</span>}
    </div>
  )
}

/* ---------------------------------------------------------------- Logros, insignias y retos */

type Badge = { id: string; icon: string; title: string; desc: string; got: boolean; progress?: string }
export type Challenge = { id: string; title: string; description: string | null; metric: 'entrenos' | 'pasos' | 'cardio'; target: number; start_date: string; end_date: string; athlete_ids: string[] }
const UNIT: Record<Challenge['metric'], string> = { entrenos: 'entrenos', pasos: 'pasos', cardio: 'min de actividad' }

/** Progreso de un reto para un cliente. */
export async function challengeProgress(athleteId: string, c: Challenge) {
  const end = iso(addDays(new Date(c.end_date + 'T12:00'), 1))
  if (c.metric === 'entrenos') {
    const { count } = await supabase.from('calendar_items').select('id', { count: 'exact', head: true }).eq('athlete_id', athleteId).eq('kind', 'workout').not('done_at', 'is', null).gte('date', c.start_date).lt('date', end)
    return count ?? 0
  }
  if (c.metric === 'pasos') {
    const { data } = await supabase.from('body_metrics').select('steps').eq('athlete_id', athleteId).gte('date', c.start_date).lt('date', end)
    return (data ?? []).reduce((s, x) => s + (x.steps ?? 0), 0)
  }
  const { data } = await supabase.from('activities').select('duration_min').eq('athlete_id', athleteId).gte('date', c.start_date).lt('date', end)
  return (data ?? []).reduce((s, x) => s + x.duration_min, 0)
}

/** Mejor racha: semanas seguidas con todos los entrenos planificados hechos. */
function bestStreak(items: { date: string; done_at: string | null }[]) {
  const weeks = new Map<string, { p: number; d: number }>()
  for (const i of items) { const k = iso(startOfWeek(new Date(i.date + 'T12:00'))); const w = weeks.get(k) ?? { p: 0, d: 0 }; w.p++; if (i.done_at) w.d++; weeks.set(k, w) }
  let best = 0, cur = 0
  for (const k of [...weeks.keys()].sort()) { const w = weeks.get(k)!; if (w.d === w.p) { cur++; best = Math.max(best, cur) } else cur = 0 }
  return best
}

export function Achievements({ athleteId }: { athleteId: string }) {
  const recs = useRecords(athleteId)
  const [d, setD] = useState<{ logs: number; streak: number; videos: number; photos: number; weights: number } | null>(null)
  const [chs, setChs] = useState<(Challenge & { value: number })[]>([])
  useEffect(() => {
    let live = true
    const today = iso(new Date())
    Promise.all([
      supabase.from('workout_logs').select('id', { count: 'exact', head: true }).eq('athlete_id', athleteId),
      supabase.from('calendar_items').select('date, done_at').eq('athlete_id', athleteId).eq('kind', 'workout').lte('date', today).order('date'),
      supabase.from('technique_videos').select('id', { count: 'exact', head: true }).eq('athlete_id', athleteId),
      supabase.from('progress_photos').select('id', { count: 'exact', head: true }).eq('athlete_id', athleteId),
      supabase.from('body_metrics').select('id', { count: 'exact', head: true }).eq('athlete_id', athleteId).not('weight', 'is', null),
    ]).then(([l, it, v, p, w]) => live && setD({ logs: l.count ?? 0, streak: bestStreak((it.data ?? []) as { date: string; done_at: string | null }[]), videos: v.count ?? 0, photos: p.count ?? 0, weights: w.count ?? 0 }))
    supabase.from('challenges').select('*').gte('end_date', iso(addDays(new Date(), -30))).order('end_date').then(async ({ data }) => {
      const list = await Promise.all(((data ?? []) as Challenge[]).filter((c) => !c.athlete_ids.length || c.athlete_ids.includes(athleteId)).map(async (c) => ({ ...c, value: await challengeProgress(athleteId, c) })))
      if (live) setChs(list)
    })
    return () => { live = false }
  }, [athleteId])
  const badges: Badge[] = useMemo(() => {
    if (!d) return []
    const n = recs?.length ?? 0
    const step = (id: string, icon: string, title: string, desc: string, have: number, need: number): Badge => ({ id, icon, title, desc, got: have >= need, progress: have >= need ? undefined : `${have}/${need}` })
    return [
      step('e1', 'dumbbell', 'Primer entreno', 'Completa tu primer entrenamiento', d.logs, 1),
      step('e10', 'dumbbell', '10 entrenos', 'Constancia de verdad', d.logs, 10),
      step('e25', 'dumbbell', '25 entrenos', 'Ya es un hábito', d.logs, 25),
      step('e50', 'dumbbell', '50 entrenos', 'Medio centenar', d.logs, 50),
      step('e100', 'star', '100 entrenos', 'Club de los 100', d.logs, 100),
      step('s2', 'flame', 'Racha de 2 semanas', 'Todo lo planificado, 2 semanas seguidas', d.streak, 2),
      step('s4', 'flame', 'Racha de 4 semanas', 'Un mes entero sin fallar', d.streak, 4),
      step('s8', 'flame', 'Racha de 8 semanas', 'Dos meses imparable', d.streak, 8),
      step('s12', 'flame', 'Racha de 12 semanas', 'Tres meses de esfuerzo constante', d.streak, 12),
      step('r1', 'trophy', 'Primer récord', 'Supera una marca personal', n, 1),
      step('r10', 'trophy', '10 récords', 'Más fuerte cada mes', n, 10),
      step('v1', 'camera', 'Técnica revisada', 'Sube tu primer vídeo de técnica', d.videos, 1),
      step('p3', 'camera', 'Primeras fotos', 'Sube tus fotos de progreso', d.photos, 3),
      step('w8', 'trend', 'Seguimiento', 'Registra tu peso 8 veces', d.weights, 8),
    ]
  }, [d, recs])
  const today = iso(new Date())
  const got = badges.filter((b) => b.got).length
  return (
    <div className="stack" style={{ ['--gap' as string]: '16px' }}>
      {chs.length > 0 && (
        <section className="card stack" style={{ borderRadius: 24 }}>
          <span className="h2" style={{ fontSize: 15 }}>Retos</span>
          {chs.map((c) => {
            const p = Math.min(100, Math.round((c.value / c.target) * 100)), done = c.value >= c.target, over = c.end_date < today
            return (
              <div key={c.id} className="stack" style={{ ['--gap' as string]: '6px', background: done ? 'linear-gradient(135deg,#FEF9C3,#FDE68A)' : 'var(--bg)', borderRadius: 16, padding: 12 }}>
                <div className="row between"><strong style={{ fontSize: 14 }}>{c.title}</strong><span className="tiny mute">{done ? '¡Conseguido!' : over ? 'Terminado' : `Hasta el ${shortDate(c.end_date)}`}</span></div>
                {c.description && <span className="small mute">{c.description}</span>}
                <span className="bar-track" style={{ flex: 'none' }}><span className="bar-fill" style={{ display: 'block', width: `${p}%`, background: done ? '#F59E0B' : 'var(--blue)' }} /></span>
                <span className="tiny" style={{ fontWeight: 600 }}>{c.value.toLocaleString('es-ES')} de {c.target.toLocaleString('es-ES')} {UNIT[c.metric]}</span>
              </div>
            )
          })}
        </section>
      )}
      <section className="card stack" style={{ borderRadius: 24 }}>
        <div className="row between"><span className="h2" style={{ fontSize: 15 }}>Insignias</span>{d && <span className="small mute">{got} de {badges.length}</span>}</div>
        {!d ? <span className="small mute">Cargando…</span> : (
          <div className="grid" style={{ ['--cols' as string]: 3, gap: 10 }}>
            {badges.map((b) => (
              <div key={b.id} className="stack" title={b.desc} style={{ alignItems: 'center', textAlign: 'center', ['--gap' as string]: '6px', opacity: b.got ? 1 : 0.45 }}>
                <span className="avatar" style={{ width: 54, height: 54, background: b.got ? 'linear-gradient(135deg,#FACC15,#F59E0B)' : 'var(--line-2)', color: b.got ? '#fff' : 'var(--mute-2)', boxShadow: b.got ? '0 6px 16px rgba(245,158,11,.35)' : 'none' }}><Icon name={b.icon} size={24} /></span>
                <span className="tiny" style={{ fontWeight: 700, lineHeight: 1.2 }}>{b.title}</span>
                <span className="tiny mute" style={{ lineHeight: 1.2 }}>{b.progress ?? b.desc}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
