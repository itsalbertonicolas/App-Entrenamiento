import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSession } from '../lib/session'
import { must, supabase, upload } from '../lib/supabase'
import { Avatar, Sheet, Switch } from '../ui/bits'
import { useToast } from '../ui/Toast'

const PREFS = [['entreno', 'Recordatorio de entreno'], ['mensajes', 'Mensajes'], ['correcciones', 'Correcciones'], ['revisiones', 'Revisiones']] as const

export default function Profile() {
  const { profile, refresh } = useSession()
  const nav = useNavigate()
  const toast = useToast()
  const [name, setName] = useState(profile?.full_name ?? '')
  const [pass, setPass] = useState('')
  const [perm, setPerm] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'denied')
  if (!profile) return null

  async function setPref(k: string, v: boolean | number) {
    await must(supabase.from('profiles').update({ notif_prefs: { ...profile!.notif_prefs, [k]: v } }).eq('id', profile!.id))
    refresh()
  }
  async function saveName() {
    await must(supabase.from('profiles').update({ full_name: name }).eq('id', profile!.id)); refresh(); toast('Guardado')
  }
  async function avatar(f?: File) {
    if (!f) return
    const path = `${profile!.id}/avatar-${Date.now()}.${f.name.split('.').pop() || 'jpg'}`
    await upload(path, f)
    await must(supabase.from('profiles').update({ avatar_path: path }).eq('id', profile!.id)); refresh()
  }
  async function changePass() {
    const { error } = await supabase.auth.updateUser({ password: pass })
    toast(error ? 'La contraseña debe tener al menos 8 caracteres' : 'Contraseña cambiada'); setPass('')
  }

  return (
    <Sheet onClose={() => nav(-1)}>
      <div className="stack" style={{ alignItems: 'center', ['--gap' as string]: '10px' }}>
        <label style={{ cursor: 'pointer' }} aria-label="Cambiar foto de perfil">
          <Avatar name={profile.full_name} path={profile.avatar_path} size={84} />
          <input type="file" accept="image/*" className="visually-hidden" onChange={(e) => avatar(e.target.files?.[0])} />
        </label>
        <span className="display" style={{ fontSize: 22 }}>{profile.full_name}</span>
      </div>
      <section className="card stack">
        <div className="field"><label htmlFor="pn">Nombre</label>
          <div className="row"><input id="pn" className="input" value={name} onChange={(e) => setName(e.target.value)} /><button className="btn sm" onClick={saveName}>Guardar</button></div></div>
        <div className="field"><label htmlFor="pp">Nueva contraseña</label>
          <div className="row"><input id="pp" className="input" type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} /><button className="btn sm" onClick={changePass} disabled={!pass}>Cambiar</button></div></div>
      </section>
      <section className="card" style={{ padding: '6px 16px' }}>
        <div className="small mute" style={{ padding: '12px 0 4px' }}>Notificaciones</div>
        {PREFS.map(([k, l]) => (
          <div key={k} className="list-row between"><span>{l}</span><Switch label={l} on={profile.notif_prefs?.[k] !== false} onChange={(v) => setPref(k, v)} /></div>
        ))}
        {profile.notif_prefs?.entreno !== false && (
          <div className="list-row between"><span className="small mute">Hora del recordatorio</span>
            <select className="input" aria-label="Hora del recordatorio" style={{ width: 110, height: 40 }} value={Number(profile.notif_prefs?.hora_entreno ?? 9)} onChange={(e) => setPref('hora_entreno', Number(e.target.value))}>
              {Array.from({ length: 17 }, (_, i) => i + 6).map((h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
            </select>
          </div>
        )}
        {perm !== 'granted' && 'Notification' in window && (
          <div className="list-row between"><span className="small mute">Avisos en el móvil desactivados</span>
            <button className="btn sm" onClick={async () => setPerm(await Notification.requestPermission())}>Activar</button></div>
        )}
      </section>
      <button className="btn white" style={{ color: '#C2410C' }} onClick={() => supabase.auth.signOut()}>Cerrar sesión</button>
    </Sheet>
  )
}
