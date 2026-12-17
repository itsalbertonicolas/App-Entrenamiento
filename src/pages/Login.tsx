import { useState } from 'react'
import { supabase } from '../lib/supabase'

export default function Login({ title = 'Entra en tu cuenta', inviteToken, startMode }: { title?: string; inviteToken?: string; startMode?: 'in' | 'up' }) {
  const [mode, setMode] = useState<'in' | 'up'>(startMode ?? (inviteToken ? 'up' : 'in'))
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [pass, setPass] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setMsg('')
    const res = mode === 'in'
      ? await supabase.auth.signInWithPassword({ email, password: pass })
      : await supabase.auth.signUp({ email, password: pass, options: { data: { full_name: name }, emailRedirectTo: location.href } })
    setBusy(false)
    if (res.error) return setMsg(traducir(res.error.message))
    if (mode === 'up' && !res.data.session) setMsg('Te hemos enviado un correo para confirmar tu cuenta. Ábrelo desde este dispositivo.')
  }

  async function forgot() {
    if (!email) return setMsg('Escribe tu correo primero.')
    await supabase.auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/perfil' })
    setMsg('Si el correo existe, te llegará un enlace para cambiar la contraseña.')
  }

  return (
    <div className="phone page stack" style={{ ['--gap' as string]: '20px', paddingTop: 64 }}>
      <div className="stack enter" style={{ ['--gap' as string]: '8px' }}>
        <div className="row" style={{ ['--gap' as string]: '12px' }}>
          <img src="/icon-192.png" alt="" width={52} height={52} style={{ borderRadius: 16, display: 'block' }} />
          <span className="stack" style={{ ['--gap' as string]: '0px' }}><strong style={{ fontSize: 17, letterSpacing: '.04em' }}>DORYOKU</strong><span className="small mute">努力 · esfuerzo constante</span></span>
        </div>
        <h1 className="display" style={{ fontSize: 32 }}>{title}</h1>
        {inviteToken && mode === 'up' && <p className="mute" style={{ margin: 0 }}>Tu entrenador te ha invitado. Crea tu cuenta para empezar.</p>}
      </div>
      <form className="stack enter-2" onSubmit={submit}>
        {mode === 'up' && (
          <div className="field"><label htmlFor="n">Nombre y apellidos</label>
            <input id="n" className="input" required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div>
        )}
        <div className="field"><label htmlFor="e">Correo</label>
          <input id="e" className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></div>
        <div className="field"><label htmlFor="p">Contraseña</label>
          <input id="p" className="input" type="password" required minLength={8} value={pass} onChange={(e) => setPass(e.target.value)} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} /></div>
        <button className="btn block" disabled={busy}>{busy ? 'Un momento…' : mode === 'in' ? 'Entrar' : 'Crear cuenta'}</button>
        {msg && <p className="small pop" style={{ margin: 0, color: 'var(--blue-deep)' }}>{msg}</p>}
      </form>
      <div className="row between small enter-3">
        <button className="mute" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
          {mode === 'in' ? '¿No tienes cuenta? Créala' : '¿Ya tienes cuenta? Entra'}
        </button>
        {mode === 'in' && <button className="mute" onClick={forgot}>He olvidado la contraseña</button>}
      </div>
    </div>
  )
}

function traducir(m: string) {
  if (/Invalid login/i.test(m)) return 'Correo o contraseña incorrectos.'
  if (/already registered/i.test(m)) return 'Ya existe una cuenta con ese correo. Entra con tu contraseña.'
  if (/Password should/i.test(m)) return 'La contraseña debe tener al menos 8 caracteres.'
  return m
}
