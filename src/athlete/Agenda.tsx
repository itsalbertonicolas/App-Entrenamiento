import { useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useSession } from '../lib/session'
import { must, signedUrl, supabase, type CalendarItem } from '../lib/supabase'
import FormSheet from './FormSheet'
import { DAYS, addDays, iso, longDate, startOfWeek, cap } from '../lib/format'
import { KIND_LABEL, useActivities, useWeek } from './data'
import { feelColor } from './ActivitySheet'
import { Icon } from '../ui/Icon'
import { useToast } from '../ui/Toast'

export default function Agenda() {
  const { profile } = useSession()
  const [params, setParams] = useSearchParams()
  const sel = params.get('d') ?? iso(new Date())
  const ws = useMemo(() => startOfWeek(new Date(sel + 'T12:00')), [sel])
  const { items, reload } = useWeek(profile?.id, ws)
  const toast = useToast()
  const { activities, reload: reloadAct } = useActivities(profile?.id, ws)
  const day = (items ?? []).filter((i) => i.date === sel)
  const dayAct = (activities ?? []).filter((a) => a.date === sel)
  const [dir, setDir] = useState<'' | 'l' | 'r'>('')
  const touch = useRef<{ x: number; y: number } | null>(null)
  const [form, setForm] = useState<CalendarItem | null>(null)

  async function openResource(t: CalendarItem) {
    const r = t.resources
    const url = r?.path ? await signedUrl(r.path) : r?.url
    if (url) window.open(url, '_blank', 'noopener')
    else toast('Este archivo ya no está disponible')
    if (!t.done_at) { await supabase.from('calendar_items').update({ done_at: new Date().toISOString() }).eq('id', t.id); reload() }
  }

  async function removeAct(id: string) {
    await must(supabase.from('activities').delete().eq('id', id))
    toast('Actividad borrada'); reloadAct()
  }

  async function toggle(id: string, done: boolean) {
    await must(supabase.from('calendar_items').update({ done_at: done ? null : new Date().toISOString() }).eq('id', id))
    if (!done) toast('¡Hecho!')
    reload()
  }

  const go = (d: Date) => setParams({ d: iso(d) }, { replace: true })
  // Cambiar de semana: con las flechas o deslizando el dedo, siempre con animación.
  const week = (n: number) => { setDir(n > 0 ? 'l' : 'r'); go(addDays(new Date(sel + 'T12:00'), n * 7)) }
  const onStart = (e: React.TouchEvent) => { touch.current = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY } }
  const onEnd = (e: React.TouchEvent) => {
    const t = touch.current; touch.current = null
    if (!t) return
    const dx = e.changedTouches[0]!.clientX - t.x, dy = e.changedTouches[0]!.clientY - t.y
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) week(dx < 0 ? 1 : -1)
  }

  return (
    <main className="page stack" style={{ ['--gap' as string]: '18px', minHeight: '70dvh' }} onTouchStart={onStart} onTouchEnd={onEnd}>
      <div className="row between">
        <h1 className="display h1">Agenda</h1>
        <div className="row" style={{ ['--gap' as string]: '4px' }}>
          <button className="btn sm ghost" aria-label="Semana anterior" onClick={() => week(-1)}><Icon name="back" size={18} /></button>
          <button className="btn sm ghost" onClick={() => { const t = new Date(); setDir(t < ws ? 'r' : t > addDays(ws, 6) ? 'l' : ''); go(t) }}>Hoy</button>
          <button className="btn sm ghost" aria-label="Semana siguiente" onClick={() => week(1)}><Icon name="next" size={18} /></button>
        </div>
      </div>
      <div style={{ overflow: 'hidden', margin: '-4px', padding: '4px' }}>
      <div key={iso(ws)} className={'grid ' + (dir === 'l' ? 'slide-l' : dir === 'r' ? 'slide-r' : '')} style={{ ['--cols' as string]: 7, gap: 6 }}>
        {DAYS.map((l, i) => {
          const d = addDays(ws, i), k = iso(d), on = k === sel
          const has = (items ?? []).some((x) => x.date === k && x.kind !== 'rest') || (activities ?? []).some((a) => a.date === k)
          return (
            <button key={k} className="press stack" aria-pressed={on} onClick={() => go(d)}
              style={{ ['--gap' as string]: '4px', alignItems: 'center', padding: '10px 0', borderRadius: 16, background: on ? 'var(--blue)' : '#fff', color: on ? '#fff' : 'var(--ink)' }}>
              <span className="tiny" style={{ opacity: .7 }}>{l}</span>
              <span style={{ fontSize: 16, fontWeight: 600 }}>{d.getDate()}</span>
              <span style={{ width: 5, height: 5, borderRadius: '50%', background: has ? 'var(--blue-2)' : 'transparent' }} />
            </button>
          )
        })}
      </div>
      </div>
      <span className="small mute" style={{ fontWeight: 500 }}>{cap(longDate(sel + 'T12:00'))}</span>
      <div key={sel} className={dir === 'l' ? 'slide-l stack' : dir === 'r' ? 'slide-r stack' : 'stack'} style={{ ['--gap' as string]: '12px' }}>
      {items && activities && day.length === 0 && dayAct.length === 0 && <div className="card empty">Nada programado. Día de descanso.<br />Pulsa <strong style={{ color: 'var(--blue)' }}>+</strong> para registrar una actividad.</div>}
      {day.map((t, idx) => {
        const isW = t.kind === 'workout'
        const strong = isW && !t.done_at
        const body = (
          <>
            <span className="avatar" style={{ width: 46, height: 46, borderRadius: 15, fontSize: 11, background: strong ? 'rgba(255,255,255,.18)' : t.done_at ? 'var(--blue)' : 'var(--line-2)', color: strong || t.done_at ? '#fff' : 'var(--ink)' }}>
              {t.done_at ? <Icon name="check" size={20} stroke={2.6} /> : <Icon name={isW ? 'dumbbell' : ICON[t.kind] ?? 'check'} size={20} />}
            </span>
            <span className="stack grow" style={{ ['--gap' as string]: '3px' }}>
              <span style={{ fontWeight: 600, fontSize: 15 }}>{t.workouts?.name ?? t.resources?.title ?? t.title ?? KIND_LABEL[t.kind]}</span>
              <span className="small" style={{ opacity: .75 }}>{KIND_LABEL[t.kind]}{t.done_at ? ' · hecho' : ''}</span>
              {t.kind === 'cardio' && t.details && <span className="small" style={{ opacity: .75 }}>{t.details}</span>}
            </span>
            <span className="small" style={{ fontWeight: 600 }}>{isW ? (t.done_at ? 'Ver' : 'Empezar') : t.kind === 'form' ? (t.done_at ? 'Ver' : 'Responder') : t.kind === 'video' || t.kind === 'document' ? 'Abrir' : t.done_at ? 'Deshacer' : 'Marcar'}</span>
          </>
        )
        const style = { borderRadius: 22, padding: 18, textDecoration: 'none', textAlign: 'left' as const, background: strong ? 'var(--blue)' : '#fff', color: strong ? '#fff' : 'var(--ink)', animationDelay: `${idx * 60}ms` }
        if (isW) return <Link key={t.id} to={`/entreno/${t.id}`} className="row press enter" style={style}>{body}</Link>
        if (t.kind === 'checkin' && !t.done_at) return (
          <div key={t.id} className="stack enter" style={{ ['--gap' as string]: '6px' }}>
            <Link to={`/evolucion?revision=${t.id}`} className="row press" style={style}>{body}</Link>
          </div>
        )
        if (t.kind === 'form') return <button key={t.id} className="row press enter" style={style} onClick={() => setForm(t)}>{body}</button>
        if (t.kind === 'video' || t.kind === 'document') return <button key={t.id} className="row press enter" style={style} onClick={() => openResource(t)}>{body}</button>
        return <button key={t.id} className="row press enter" style={style} onClick={() => toggle(t.id, !!t.done_at)}>{body}</button>
      })}
      {dayAct.length > 0 && <span className="small mute" style={{ fontWeight: 600, paddingTop: 4 }}>Actividades registradas</span>}
      {dayAct.map((a) => (
        <div key={a.id} className="row enter" style={{ borderRadius: 22, padding: 16, background: '#fff' }}>
          <span className="avatar" style={{ width: 46, height: 46, borderRadius: 15, fontSize: 16, background: a.feeling ? feelColor(a.feeling) : 'var(--blue-soft)', color: a.feeling ? '#fff' : 'var(--blue)' }}>{a.feeling ?? <Icon name="check" size={20} />}</span>
          <span className="stack grow" style={{ ['--gap' as string]: '3px' }}>
            <span style={{ fontWeight: 600, fontSize: 15 }}>{a.kind}</span>
            <span className="small mute">{`${a.duration_min} min`}{a.feeling ? ` · Sensación ${a.feeling}/10` : ''}</span>
            {a.notes && <span className="small" style={{ color: 'var(--mute)' }}>{a.notes}</span>}
          </span>
          <button className="mute" aria-label="Borrar actividad" onClick={() => { if (confirm('¿Borrar esta actividad?')) void removeAct(a.id) }} style={{ padding: 6 }}><Icon name="trash" size={18} /></button>
        </div>
      ))}
      </div>
      {form && <FormSheet item={form} onClose={() => setForm(null)} onDone={() => { setForm(null); reload() }} />}
    </main>
  )
}

const ICON: Record<string, string> = { checkin: 'chart', form: 'edit', video: 'play', document: 'file', cardio: 'flame' }
