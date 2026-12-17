import { NavLink, Outlet, Link, useLocation, useOutletContext } from 'react-router-dom'
import { Icon } from '../ui/Icon'
import { useSession } from '../lib/session'
import { Avatar } from '../ui/bits'
import { Suspense, useEffect, useState } from 'react'
import type { Inbox } from './inbox'
import { supabase } from '../lib/supabase'
import { useUnread } from '../lib/notify'
import { useInbox } from './inbox'

/** Entrenos de los últimos 14 días con vídeos de técnica sin corregir. Se recalcula al cambiar de pantalla y al volver a la app. */
function usePendingCorrections() {
  const [n, setN] = useState(0)
  const { pathname } = useLocation()
  useEffect(() => {
    let live = true
    const load = () => supabase.from('workout_logs').select('id, corrections(id), technique_videos(exercise_id)').gte('performed_at', new Date(Date.now() - 14 * 864e5).toISOString())
      .then(({ data }) => { if (live) setN((data ?? []).filter((l) => !(l.corrections as unknown[]).length && (l.technique_videos as { exercise_id: string | null }[]).some((v) => v.exercise_id)).length) })
    void load()
    const onVis = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', onVis)
    const t = setInterval(load, 60_000)
    return () => { live = false; document.removeEventListener('visibilitychange', onVis); clearInterval(t) }
  }, [pathname])
  return n
}

export const COACH_LINKS = [
  ['', 'Panel', 'grid'], ['bandeja', 'Bandeja', 'bell'], ['experto', 'Experto', 'chat'], ['clientes', 'Clientes', 'users'], ['correcciones', 'Correcciones', 'edit'], ['programas', 'Programas', 'calendar'],
  ['entrenamientos', 'Entrenamientos', 'dumbbell'], ['ejercicios', 'Ejercicios', 'play'], ['recursos', 'Recursos', 'file'],
  ['mensajes', 'Mensajes', 'chat'], ['retos', 'Retos', 'trophy'], ['negocio', 'Negocio', 'euro'],
] as const

export default function CoachShell() {
  const { profile } = useSession()
  const pending = usePendingCorrections()
  const unread = useUnread(profile?.id)
  const { inbox, reload } = useInbox()
  // Las demás pantallas del panel se descargan en segundo plano: al tocarlas aparecen sin esperar
  useEffect(() => {
    const t = setTimeout(() => {
      void import('./Dashboard'); void import('./Clients'); void import('./ClientDetail'); void import('./Corrections'); void import('./Programs')
      void import('./CoachMessages'); void import('./Inbox'); void import('./Experto'); void import('./Workouts'); void import('./Exercises')
      void import('./Resources'); void import('./Business'); void import('./Challenges'); void import('./QuickReplies')
    }, 1200)
    return () => clearTimeout(t)
  }, [])
  if (!profile) return null
  const badge = (k: string) => (k === 'correcciones' ? pending : k === 'mensajes' ? unread : k === 'bandeja' ? inbox?.total ?? 0 : 0)
  return (
    <div className="coach">
      <aside className="coach-side">
        <div className="row" style={{ padding: '0 8px 22px' }}>
          <Avatar name={profile.full_name} path={profile.avatar_path} size={36} />
          <span className="stack" style={{ ['--gap' as string]: '0px' }}><strong style={{ fontSize: 14 }}>{profile.full_name}</strong><span className="small" style={{ color: '#A9AFBF' }}>Entrenador</span></span>
        </div>
        {COACH_LINKS.map(([k, l]) => (
          <NavLink key={k} to={`/entrenador/${k}`} end={k === ''}>
            <span>{l}</span>{badge(k) > 0 && <span className="pill" style={{ background: 'var(--blue-2)', color: '#fff' }}>{badge(k)}</span>}
          </NavLink>
        ))}
        <span className="grow" />
        <Link to="/" style={{ background: 'var(--ink-2)', color: '#fff', padding: 14, borderRadius: 14, lineHeight: 1.4 }}>
          <span className="stack" style={{ ['--gap' as string]: '0px' }}><strong>Mi entreno</strong><span className="small" style={{ color: '#A9AFBF' }}>Abrir la app como deportista</span></span>
        </Link>
      </aside>
      <main className="coach-main shell-scroll"><div className="coach-inner">
        <div className="row between hide-desktop" style={{ marginBottom: 12 }}>
          <Link to="/perfil" className="row" style={{ textDecoration: 'none', color: 'inherit' }}>
            <Avatar name={profile.full_name} path={profile.avatar_path} size={40} />
            <span className="stack" style={{ ['--gap' as string]: '0px' }}><strong>{profile.full_name.split(' ')[0]}</strong><span className="small mute">Entrenador</span></span>
          </Link>
          <Link to="/" className="btn sm" style={{ textDecoration: 'none' }}>Mi entreno</Link>
        </div>
        <Suspense fallback={<div style={{ minHeight: '60vh' }} />}><Outlet context={{ inbox, reload, unread }} /></Suspense>
      </div></main>
      <nav className="tabbar coach-tabs" aria-label="Secciones">
        <NavLink to="/entrenador" end><Icon name="grid" /><span>Panel</span>{(inbox?.total ?? 0) > 0 && <span className="badge">{inbox!.total}</span>}</NavLink>
        <NavLink to="/entrenador/experto"><Icon name="chat" /><span>Experto</span></NavLink>
        <NavLink to="/entrenador/clientes"><Icon name="users" /><span>Clientes</span></NavLink>
        <NavLink to="/entrenador/correcciones"><Icon name="edit" /><span>Corregir</span>{pending > 0 && <span className="badge">{pending}</span>}</NavLink>
        <NavLink to="/entrenador/programas"><Icon name="calendar" /><span>Programas</span></NavLink>
        <NavLink to="/entrenador/mas"><Icon name="more" /><span>Más</span>{unread > 0 && <span className="badge">{unread}</span>}</NavLink>
      </nav>
    </div>
  )
}

export function More() {
  const { inbox, unread } = useOutletContext<{ inbox: Inbox | null; unread: number }>() ?? { inbox: null, unread: 0 }
  const count = (k: string) => (k === 'mensajes' ? unread : k === 'bandeja' ? inbox?.total ?? 0 : 0)
  return (
    <div className="stack enter">
      <h1 className="display h1">Más</h1>
      <div className="card ios-list">
        {COACH_LINKS.filter(([k]) => ['bandeja', 'entrenamientos', 'ejercicios', 'recursos', 'mensajes', 'retos', 'negocio'].includes(k)).map(([k, l, i]) => (
          <Link key={k} to={`/entrenador/${k}`} className="row press" style={{ textDecoration: 'none', color: 'inherit' }}>
            <span className="avatar" style={{ width: 36, height: 36, borderRadius: 10, background: 'var(--blue-soft)', color: 'var(--blue)' }}><Icon name={i} size={19} /></span>
            <strong className="grow" style={{ fontWeight: 600 }}>{l}</strong>
            {count(k) > 0 && <span className="pill" style={{ background: 'var(--warn)', color: '#fff' }}>{count(k)}</span>}
            <Icon name="next" size={18} />
          </Link>
        ))}
      </div>
    </div>
  )
}
