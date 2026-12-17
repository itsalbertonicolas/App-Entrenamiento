import { Suspense, useState } from 'react'
import { NavLink, Outlet, Link, useLocation, useSearchParams } from 'react-router-dom'
import ActivitySheet from './ActivitySheet'
import { Icon } from '../ui/Icon'
import { useSession } from '../lib/session'
import { Avatar } from '../ui/bits'
import { useUnread } from '../lib/notify'
import Tour, { tourPending } from '../ui/Tour'

export default function AthleteShell() {
  const { profile } = useSession()
  const unread = useUnread(profile?.id)
  const loc = useLocation()
  const [params] = useSearchParams()
  const [adding, setAdding] = useState(false)
  const [tour, setTour] = useState(tourPending)
  if (!profile) return null
  const showFab = loc.pathname === '/' || loc.pathname === '/agenda'
  return (
    <div className="app-shell">
      <div className="shell-scroll"><div className={'shell-inner' + (showFab ? ' with-fab' : '')}>
      <header className="row between" style={{ padding: '18px 20px 0' }}>
        <Link to="/perfil" className="row press" style={{ textDecoration: 'none', color: 'inherit' }} aria-label="Abrir perfil">
          <Avatar name={profile.full_name} path={profile.avatar_path} />
          <span className="stack" style={{ ['--gap' as string]: '0px' }}>
            <span className="small mute">Hola,</span>
            <span style={{ fontWeight: 600 }}>{profile.full_name.split(' ')[0] || 'deportista'}</span>
          </span>
        </Link>
        {profile.role === 'coach' && <Link to="/entrenador" className="btn sm ghost" style={{ textDecoration: 'none' }}>Panel de entrenador</Link>}
      </header>
      <Suspense fallback={<div style={{ minHeight: '60vh' }} />}><Outlet /></Suspense>
      </div></div>
      {showFab && <button data-tour="fab" className="fab pop" aria-label="Registrar actividad" onClick={() => setAdding(true)}><Icon name="plus" size={28} stroke={2.6} /></button>}
      {adding && <ActivitySheet athleteId={profile.id} date={loc.pathname === '/agenda' ? params.get('d') ?? undefined : undefined} onClose={() => setAdding(false)} />}
      <nav className="tabbar" aria-label="Secciones">
        <NavLink to="/" end><Icon name="home" /><span>Inicio</span></NavLink>
        <NavLink data-tour="agenda" to="/agenda"><Icon name="calendar" /><span>Agenda</span></NavLink>
        <NavLink data-tour="evolucion" to="/evolucion"><Icon name="chart" /><span>Evolución</span></NavLink>
        <NavLink data-tour="mensajes" to="/mensajes"><Icon name="chat" /><span>Mensajes</span>{unread > 0 && <span className="badge">{unread}</span>}</NavLink>
      </nav>
      {tour && loc.pathname === '/' && <Tour onClose={() => setTour(false)} />}
    </div>
  )
}
