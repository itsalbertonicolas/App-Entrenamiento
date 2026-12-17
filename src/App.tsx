import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { SessionProvider, useSession } from './lib/session'
import { configured, supabase } from './lib/supabase'
import { ToastProvider, useToast } from './ui/Toast'
import { useLiveNotifications } from './lib/notify'
import { useScheduledMessages, useTrainingReminder } from './lib/reminder'
import { Loading } from './ui/bits'
import { refreshPush } from './lib/push'
import { useOfflineSync } from './lib/offline'
import Login from './pages/Login'
import Invite from './pages/Invite'
import AthleteShell from './athlete/AthleteShell'
import Home from './athlete/Home'
import Agenda from './athlete/Agenda'
import Messages from './athlete/Messages'

// Pantallas pesadas del cliente: se cargan aparte y se descargan en segundo plano nada más abrir la app,
// para que el primer arranque sea rápido y al tocarlas aparezcan al instante.
const loadSession = () => import('./athlete/WorkoutSession')
const loadLog = () => import('./athlete/LogView')
const loadEvolution = () => import('./athlete/Evolution')
const loadProfile = () => import('./athlete/Profile')
const WorkoutSession = lazy(loadSession)
const LogView = lazy(loadLog)
const Evolution = lazy(loadEvolution)
const Profile = lazy(loadProfile)
const Onboarding = lazy(() => import('./pages/Onboarding'))
const idle = (fn: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 3000 }) : setTimeout(fn, 1500))
idle(() => { void loadSession(); void loadLog(); void loadEvolution(); void loadProfile() })

// El panel del entrenador se carga aparte para que la app del cliente sea ligera.
const CoachShell = lazy(() => import('./coach/CoachShell'))
const More = lazy(() => import('./coach/CoachShell').then((m) => ({ default: m.More })))
const Dashboard = lazy(() => import('./coach/Dashboard'))
const Experto = lazy(() => import('./coach/Experto'))
const Clients = lazy(() => import('./coach/Clients'))
const ClientDetail = lazy(() => import('./coach/ClientDetail'))
const Corrections = lazy(() => import('./coach/Corrections'))
const Programs = lazy(() => import('./coach/Programs'))
const Workouts = lazy(() => import('./coach/Workouts'))
const Exercises = lazy(() => import('./coach/Exercises'))
const Resources = lazy(() => import('./coach/Resources'))
const CoachMessages = lazy(() => import('./coach/CoachMessages'))
const CoachChat = lazy(() => import('./coach/CoachMessages').then((m) => ({ default: m.CoachChat })))
const Business = lazy(() => import('./coach/Business'))
const Inbox = lazy(() => import('./coach/Inbox'))
const QuickReplies = lazy(() => import('./coach/QuickReplies'))
const Challenges = lazy(() => import('./coach/Challenges'))

function Gate({ children }: { children: ReactNode }) {
  const { session, profile, loading } = useSession()
  const loc = useLocation()
  const toast = useToast()
  useLiveNotifications(profile?.id, toast)
  useTrainingReminder(profile, toast)
  useScheduledMessages(profile?.id)
  useOfflineSync(profile?.id, toast)
  useEffect(() => { if (profile?.id) void refreshPush(profile.id) }, [profile?.id])
  if (loading) return <Loading />
  if (!session) return <Login />
  if (!profile) return (
    <div className="phone page empty" style={{ paddingTop: 80 }}>
      No se ha podido cargar tu perfil.<br /><br />
      <button className="btn" onClick={() => location.reload()}>Reintentar</button>{' '}
      <button className="btn ghost" onClick={() => supabase.auth.signOut()}>Cerrar sesión</button>
    </div>
  )
  if (profile.role === 'client' && !profile.coach_id && !loc.pathname.startsWith('/bienvenida'))
    return <div className="phone page empty" style={{ paddingTop: 80 }}>Tu cuenta aún no está vinculada a un entrenador.<br />Abre el enlace de invitación que te enviaron.</div>
  return <>{children}</>
}

function CoachOnly({ children }: { children: ReactNode }) {
  const { profile } = useSession()
  return profile?.role === 'coach' ? <>{children}</> : <Navigate to="/" replace />
}

export default function App() {
  if (!configured) return <div className="phone page empty" style={{ paddingTop: 80 }}>Falta configurar Supabase. Copia <code>.env.example</code> a <code>.env</code> y rellena los datos.</div>
  return (
    <BrowserRouter>
      <ToastProvider>
        <SessionProvider>
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route path="/invitacion/:token" element={<Invite />} />
              <Route path="*" element={<Gate><Routes>
                <Route path="/bienvenida" element={<Onboarding />} />
                <Route element={<AthleteShell />}>
                  <Route index element={<Home />} />
                  <Route path="agenda" element={<Agenda />} />
                  <Route path="evolucion" element={<Evolution />} />
                  <Route path="mensajes" element={<Messages />} />
                </Route>
                <Route path="/perfil" element={<Profile />} />
                <Route path="/entreno/:itemId" element={<WorkoutSession />} />
                <Route path="/registro/:logId" element={<LogView />} />
                <Route path="/entrenador" element={<CoachOnly><CoachShell /></CoachOnly>}>
                  <Route index element={<Dashboard />} />
                  <Route path="bandeja" element={<Inbox />} />
                  <Route path="experto" element={<Experto />} />
                  <Route path="clientes" element={<Clients />} />
                  <Route path="clientes/:id" element={<ClientDetail />} />
                  <Route path="correcciones" element={<Corrections />} />
                  <Route path="programas" element={<Programs />} />
                  <Route path="entrenamientos" element={<Workouts />} />
                  <Route path="ejercicios" element={<Exercises />} />
                  <Route path="recursos" element={<Resources />} />
                  <Route path="mensajes" element={<CoachMessages />} />
                  <Route path="mensajes/:id" element={<CoachChat />} />
                  <Route path="respuestas" element={<QuickReplies />} />
                  <Route path="retos" element={<Challenges />} />
                  <Route path="negocio" element={<Business />} />
                  <Route path="mas" element={<More />} />
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes></Gate>} />
            </Routes>
          </Suspense>
        </SessionProvider>
      </ToastProvider>
    </BrowserRouter>
  )
}
