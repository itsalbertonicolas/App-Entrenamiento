import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { must, supabase } from '../lib/supabase'
import { useSession } from '../lib/session'
import { iso } from '../lib/format'

const STEPS = ['Tú', 'Objetivo', 'Salud', 'Medidas'] as const

export default function Onboarding() {
  const { profile, refresh } = useSession()
  const nav = useNavigate()
  const [step, setStep] = useState(0)
  const [busy, setBusy] = useState(false)
  const [a, setA] = useState<Record<string, string>>({ nombre: profile?.full_name ?? '' })
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setA({ ...a, [k]: e.target.value })
  const n = (k: string) => (a[k] ? Number(String(a[k]).replace(',', '.')) : null)

  async function finish() {
    if (!profile) return
    setBusy(true)
    try {
      await must(supabase.from('intake_forms').upsert({ athlete_id: profile.id, answers: a }))
      await must(supabase.from('profiles').update({ full_name: a.nombre || profile.full_name, goal: a.objetivo || null }).eq('id', profile.id))
      if (a.peso || a.cintura) {
        await must(supabase.from('body_metrics').upsert({ athlete_id: profile.id, date: iso(new Date()), weight: n('peso'), waist: n('cintura'), hip: n('cadera'), chest: n('pecho'), arm: n('brazo'), thigh: n('muslo') }, { onConflict: 'athlete_id,date' }))
      }
      await refresh()
      nav('/', { replace: true })
    } finally { setBusy(false) }
  }

  const F = (k: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="field"><label htmlFor={k}>{label}</label><input id={k} className="input" value={a[k] ?? ''} onChange={set(k)} {...props} /></div>
  )
  const T = (k: string, label: string, ph = '') => (
    <div className="field"><label htmlFor={k}>{label}</label><textarea id={k} className="input" rows={3} placeholder={ph} value={a[k] ?? ''} onChange={set(k)} /></div>
  )

  return (
    <div className="phone page stack" style={{ ['--gap' as string]: '18px' }}>
      <div className="row" style={{ ['--gap' as string]: '6px' }}>
        {STEPS.map((s, i) => <div key={s} className="bar-track" style={{ height: 5 }}><div className="bar-fill" style={{ width: i <= step ? '100%' : '0%', background: 'var(--blue)' }} /></div>)}
      </div>
      <span className="mute small">Paso {step + 1} de {STEPS.length}</span>
      <h1 className="display h1" key={step + 't'}>{['Cuéntanos sobre ti', '¿Qué quieres conseguir?', 'Salud y experiencia', 'Tu punto de partida'][step]}</h1>
      <div className="stack enter" key={step}>
        {step === 0 && <>{F('nombre', 'Nombre y apellidos')}{F('nacimiento', 'Fecha de nacimiento', { type: 'date' })}{F('altura', 'Altura (cm)', { inputMode: 'decimal' })}{F('telefono', 'Teléfono', { type: 'tel' })}</>}
        {step === 1 && <>{T('objetivo', 'Objetivo principal', 'Ej.: ganar fuerza, perder grasa…')}{F('dias', '¿Cuántos días puedes entrenar a la semana?', { inputMode: 'numeric' })}{F('lugar', '¿Dónde entrenas? (gimnasio, casa…)')}</>}
        {step === 2 && <>{T('lesiones', 'Lesiones o molestias')}{T('experiencia', 'Experiencia entrenando')}{T('salud', 'Algo más que deba saber tu entrenador')}</>}
        {step === 3 && <div className="grid">{F('peso', 'Peso (kg)', { inputMode: 'decimal' })}{F('cintura', 'Cintura (cm)', { inputMode: 'decimal' })}{F('cadera', 'Cadera (cm)', { inputMode: 'decimal' })}{F('pecho', 'Pecho (cm)', { inputMode: 'decimal' })}{F('brazo', 'Brazo (cm)', { inputMode: 'decimal' })}{F('muslo', 'Muslo (cm)', { inputMode: 'decimal' })}</div>}
      </div>
      <div className="row">
        {step > 0 && <button className="btn ghost" onClick={() => setStep(step - 1)}>Atrás</button>}
        {step < STEPS.length - 1
          ? <button className="btn grow" onClick={() => setStep(step + 1)}>Siguiente</button>
          : <button className="btn grow" disabled={busy} onClick={finish}>{busy ? 'Guardando…' : 'Empezar'}</button>}
      </div>
    </div>
  )
}
