import { startTour } from '../ui/Tour'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSession } from '../lib/session'
import { must, supabase, upload, signedUrl, removeMedia } from '../lib/supabase'
import { loadCustomSound, playBuffer, playImpacts, unlockAudio } from '../lib/sfx'
import { Avatar, Sheet, Switch } from '../ui/bits'
import { useToast } from '../ui/Toast'
import { Icon } from '../ui/Icon'
import { BUILD } from '../lib/updater'
import { deleteMyAccount, downloadMyData } from '../lib/account'
import { disablePush, enablePush, generateVapid, pushOn, pushSupported, serverKey } from '../lib/push'

const PREFS = [['entreno', 'Recordatorio de entreno'], ['mensajes', 'Mensajes'], ['correcciones', 'Correcciones'], ['revisiones', 'Revisiones']] as const

export default function Profile() {
  const { profile, refresh } = useSession()
  const nav = useNavigate()
  const toast = useToast()
  const [name, setName] = useState(profile?.full_name ?? '')
  const [pass, setPass] = useState('')
  const [soundBusy, setSoundBusy] = useState(false)
  const [push, setPush] = useState(pushOn)
  const [pushBusy, setPushBusy] = useState(false)
  if (!profile) return null

  const sound = typeof profile.notif_prefs?.sonido_record === 'string' ? profile.notif_prefs.sonido_record : null
  async function setPref(k: string, v: boolean | number | string | null) {
    await must(supabase.from('profiles').update({ notif_prefs: { ...profile!.notif_prefs, [k]: v } }).eq('id', profile!.id))
    refresh()
  }
  async function uploadSound(f?: File) {
    if (!f) return
    if (f.size > 3 * 1024 * 1024) return toast('El sonido pesa demasiado (máximo 3 MB)')
    setSoundBusy(true)
    try {
      const ext = (f.name.split('.').pop() || 'mp3').replace(/[^\w]/g, '').toLowerCase()
      const path = `${profile!.id}/sonido/record-${Date.now()}.${ext}`
      await upload(path, f)
      if (!(await loadCustomSound(path, signedUrl))) { await removeMedia(path); return toast('No se ha podido leer ese audio. Prueba con un mp3 o m4a.') }
      const old = sound
      await setPref('sonido_record', path)
      if (old) void removeMedia(old)
      toast('Sonido guardado')
    } catch (e) { toast((e as Error).message) } finally { setSoundBusy(false) }
  }
  async function testSound() {
    unlockAudio()
    const buf = sound ? await loadCustomSound(sound, signedUrl) : null
    if (buf) playBuffer(buf); else playImpacts([0], 0)
  }
  async function removeSound() {
    if (!sound) return
    await setPref('sonido_record', null); void removeMedia(sound); await loadCustomSound(null, signedUrl); toast('Vuelves al sonido de Doryoku')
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
      {profile.role === 'coach' && <PushSetup />}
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
        {pushSupported() || /iPhone|iPad/.test(navigator.userAgent) ? (
          <div className="list-row between" style={{ ['--gap' as string]: '12px' }}>
            <span className="stack" style={{ ['--gap' as string]: '2px' }}><span>Avisos con la app cerrada</span>
              <span className="tiny mute">{push ? 'Activados en este móvil' : 'Te llegan aunque no tengas la app abierta'}</span></span>
            <Switch label="Avisos con la app cerrada" on={push} onChange={async (v) => {
              if (pushBusy) return
              setPushBusy(true)
              try { if (v) { await enablePush(profile!.id); toast('Avisos activados en este móvil') } else { await disablePush(); toast('Avisos desactivados en este móvil') } setPush(v) }
              catch (e) { toast((e as Error).message) } finally { setPushBusy(false) }
            }} />
          </div>
        ) : null}
      </section>
      <section className="card stack" style={{ ['--gap' as string]: '10px' }}>
        <div className="stack" style={{ ['--gap' as string]: '2px' }}>
          <strong>Sonido de récord</strong>
          <span className="small mute">Suena cuando consigues un nuevo récord. Puedes subir el que quieras (mp3 o m4a, máx. 3 MB; suenan los 4 primeros segundos).</span>
        </div>
        <div className="list-row between" style={{ padding: 0 }}>
          <span style={{ fontWeight: 600 }}>{sound ? 'Tu sonido' : 'Sonido de Doryoku'}</span>
          <button className="btn sm ghost" onClick={testSound}>▶ Probar</button>
        </div>
        <div className="row" style={{ ['--gap' as string]: '8px' }}>
          <label className={'btn sm grow' + (soundBusy ? ' disabled' : '')} style={{ cursor: 'pointer', opacity: soundBusy ? .6 : 1 }}>
            {soundBusy ? 'Subiendo…' : sound ? 'Cambiar sonido' : 'Subir mi sonido'}
            <input type="file" accept="audio/*,.mp3,.m4a,.wav,.aac" className="visually-hidden" disabled={soundBusy} onChange={(e) => { void uploadSound(e.target.files?.[0]); e.target.value = '' }} />
          </label>
          {sound && <button className="btn sm ghost" onClick={removeSound}>Quitar</button>}
        </div>
      </section>
      {profile.role === 'client' && <button className="btn white" onClick={() => { startTour(); nav('/') }}>Ver otra vez el tour de la app</button>}
      {profile.role === 'client' && <MyData userId={profile.id} />}
      <button className="btn white" style={{ color: '#C2410C' }} onClick={() => supabase.auth.signOut()}>Cerrar sesión</button>
      <span className="tiny mute" style={{ textAlign: 'center' }}>Versión del {new Date(BUILD).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
    </Sheet>
  )
}

/** Solo para el entrenador, mientras el servidor no tenga claves: genera las claves de las notificaciones push en este navegador. */
function PushSetup() {
  const toast = useToast()
  const [ready, setReady] = useState<boolean | null>(null)
  const [keys, setKeys] = useState<{ publicKey: string; privateKey: string } | null>(null)
  useEffect(() => { serverKey().then((k) => setReady(!!k)) }, [])
  if (ready !== false) return null
  const copy = async (v: string) => { await navigator.clipboard.writeText(v); toast('Copiado') }
  return (
    <section className="card stack" style={{ ['--gap' as string]: '10px' }}>
      <div className="stack" style={{ ['--gap' as string]: '2px' }}>
        <strong>Configurar los avisos con la app cerrada</strong>
        <span className="small mute">Solo hay que hacerlo una vez. Las claves se crean en tu móvil y no se guardan en ningún sitio: pégalas en Cloudflare.</span>
      </div>
      {!keys ? <button className="btn" onClick={async () => setKeys(await generateVapid())}>Generar claves</button> : (
        <>
          <span className="small">En Cloudflare → Workers y Pages → app-entrenamiento → Configuración → Variables y secretos, añade dos <strong>secretos</strong> en Producción:</span>
          {([['VAPID_PUBLIC', keys.publicKey], ['VAPID_PRIVATE', keys.privateKey]] as const).map(([n, v]) => (
            <div key={n} className="stack" style={{ ['--gap' as string]: '4px' }}>
              <span className="tiny mute">{n}</span>
              <div className="row"><span className="grow small" style={{ background: 'var(--bg)', padding: '10px 12px', borderRadius: 12, fontFamily: 'ui-monospace, monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v}</span>
                <button className="btn sm" onClick={() => copy(v)}>Copiar</button></div>
            </div>
          ))}
          <span className="small mute">Después vuelve a desplegar la última versión (Despliegues → Reintentar) y este recuadro desaparecerá. Si cierras esta pantalla antes de copiarlas, genera unas nuevas.</span>
        </>
      )}
    </section>
  )
}

/** Descargar mis datos y borrar mi cuenta (solo clientes). */
function MyData({ userId }: { userId: string }) {
  const toast = useToast()
  const [ask, setAsk] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  async function download() {
    try { await downloadMyData(userId); toast('Descargando tus datos') } catch (e) { toast((e as Error).message) }
  }
  async function remove() {
    setBusy(true)
    try { await deleteMyAccount(); location.replace('/') } catch (e) { toast((e as Error).message); setBusy(false) }
  }
  return (
    <section className="card stack" style={{ ['--gap' as string]: '10px' }}>
      <strong>Tus datos</strong>
      <button className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={download}><Icon name="download" size={16} /> Descargar mis datos</button>
      {!ask ? <button className="small" style={{ color: '#DC2626', fontWeight: 600, alignSelf: 'flex-start' }} onClick={() => setAsk(true)}>Borrar mi cuenta</button> : (
        <div className="stack pop" style={{ ['--gap' as string]: '8px', background: '#FEF2F2', borderRadius: 14, padding: 12 }}>
          <span className="small" style={{ color: '#991B1B' }}>Se borrarán tu cuenta y todos tus datos: entrenos, medidas, fotos, vídeos y mensajes. <strong>No se puede deshacer.</strong> Si quieres conservar una copia, descárgala antes.</span>
          <input className="input" placeholder="Escribe BORRAR para confirmar" aria-label="Escribe BORRAR para confirmar" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row" style={{ ['--gap' as string]: '8px' }}>
            <button className="btn sm ghost grow" onClick={() => { setAsk(false); setText('') }} disabled={busy}>Cancelar</button>
            <button className="btn sm grow" style={{ background: '#DC2626' }} disabled={text.trim().toUpperCase() !== 'BORRAR' || busy} onClick={remove}>{busy ? 'Borrando…' : 'Borrar para siempre'}</button>
          </div>
        </div>
      )}
    </section>
  )
}
