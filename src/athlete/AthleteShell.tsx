import { NavLink, Outlet, Link } from 'react-router-dom'
import { Icon } from '../ui/Icon'
import { useSession } from '../lib/session'
import { Avatar } from '../ui/bits'
import { useUnread } from '../lib/notify'

export default function AthleteShell() {
  const { profile } = useSession()
  const unread = useUnread(profile?.id)
  if (!profile) return null
  return (
    <div className="app-shell">
      <div className="shell-scroll"><div className="shell-inner">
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
      <Outlet />
      </div></div>
      <nav className="tabbar" aria-label="Secciones">
        <NavLink to="/" end><Icon name="home" /><span>Inicio</span></NavLink>
        <NavLink to="/agenda"><Icon name="calendar" /><span>Agenda</span></NavLink>
        <NavLink to="/evolucion"><Icon name="chart" /><span>Evolución</span></NavLink>
        <NavLink to="/mensajes"><Icon name="chat" /><span>Mensajes</span>{unread > 0 && <span className="badge">{unread}</span>}</NavLink>
      </nav>
    </div>
  )
}
