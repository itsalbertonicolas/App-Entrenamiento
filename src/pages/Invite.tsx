import { useEffect, useState } from 'react'
import { Navigate, useParams, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useSession } from '../lib/session'
import Login from './Login'
import Intake from './Intake'

export default function Invite() {
  const { token = '' } = useParams()
  const [params] = useSearchParams()
  const { session, profile, refresh } = useSession()
  const [state, setState] = useState<'idle' | 'ok' | 'error'>('idle')
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!session || !profile || state !== 'idle') return
    if (profile.coach_id) { setState('ok'); return }
    supabase.rpc('accept_invitation', { p_token: token }).then(async ({ error }) => {
      if (error) { setErr(error.message); setState('error'); return }
      await refresh(); setState('ok')
    })
  }, [session, profile, token, state, refresh])

  if (!session) return params.get('entrar') ? <Login title="Entra en tu cuenta" inviteToken={token} startMode="in" /> : <Intake inviteToken={token} />
  if (state === 'ok') return <Navigate to="/bienvenida" replace />
  if (state === 'error') return <div className="phone page empty">{err}<br />Pide a tu entrenador un enlace nuevo.</div>
  return <div className="phone page empty">Uniéndote a tu entrenador…</div>
}
