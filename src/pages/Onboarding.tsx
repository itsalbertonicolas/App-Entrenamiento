import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { must, supabase } from '../lib/supabase'
import { useSession } from '../lib/session'
import { iso } from '../lib/format'
import Intake, { clearIntake, loadIntake, type Answers } from './Intake'
import { startTour } from '../ui/Tour'

// Tras crear la cuenta: guarda el cuestionario de bienvenida (o lo pide si aún no está) y lanza el tour guiado.
export default function Onboarding() {
  const { profile, refresh } = useSession()
  const nav = useNavigate()
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const started = useRef(false)

  async function finish(a: Answers) {
    if (!profile || started.current) return
    started.current = true
    setSaving(true); setErr('')
    try {
      const num = (v?: string) => (v ? Number(String(v).replace(',', '.')) || null : null)
      await must(supabase.from('intake_forms').upsert({ athlete_id: profile.id, answers: a }))
      await must(supabase.from('profiles').update({ full_name: a.nombre || profile.full_name, goal: a.objetivo || null }).eq('id', profile.id))
      if (a.peso) await must(supabase.from('body_metrics').upsert({ athlete_id: profile.id, date: iso(new Date()), weight: num(a.peso) }, { onConflict: 'athlete_id,date' }))
      clearIntake()
      startTour()
      await refresh()
      nav('/', { replace: true })
    } catch (e) {
      started.current = false
      setErr(e instanceof Error ? e.message : 'No se ha podido guardar.')
      setSaving(false)
    }
  }

  const saved = loadIntake()
  useEffect(() => { if (saved?.done && profile) void finish(saved.answers) }, [profile?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (saving || saved?.done) return (
    <div className="onb"><div className="onb-mid">
      <h1 className="onb-q">{err ? 'Algo ha fallado' : 'Preparando tu cuenta…'}</h1>
      {err && <><p className="onb-sub">{err}</p><button className="onb-cta" onClick={() => { const s = loadIntake(); if (s) void finish(s.answers) }}>Reintentar</button></>}
    </div></div>
  )
  return <Intake onComplete={finish} />
}
