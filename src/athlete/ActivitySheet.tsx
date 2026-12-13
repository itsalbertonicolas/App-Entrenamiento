import { useState } from 'react'
import { must, supabase } from '../lib/supabase'
import { iso } from '../lib/format'
import { Icon } from '../ui/Icon'
import { useToast } from '../ui/Toast'

export const ACTIVITY_TYPES = [
  ['Caminar', '🚶'], ['Correr', '🏃'], ['Bicicleta', '🚴'], ['Natación', '🏊'], ['Senderismo', '🥾'],
  ['Pádel / Tenis', '🎾'], ['Fútbol', '⚽'], ['Clase dirigida', '🤸'], ['Yoga / Movilidad', '🧘'], ['Otro', '✨'],
] as const
const WITH_DISTANCE = ['Caminar', 'Correr', 'Bicicleta', 'Natación', 'Senderismo']
export const activityIcon = (kind: string) => ACTIVITY_TYPES.find(([k]) => k === kind)?.[1] ?? '✨'
const FEEL = ['😫', '😕', '😐', '🙂', '💪']

/** Ventana "Registrar actividad". */
export default function ActivitySheet({ athleteId, date, onClose }: { athleteId: string; date?: string; onClose: () => void }) {
  const toast = useToast()
  const [kind, setKind] = useState('')
  const [other, setOther] = useState('')
  const [f, setF] = useState({ date: date && date <= iso(new Date()) ? date : iso(new Date()), duration: '', intensity: 'moderada', distance: '', calories: '', hr: '', notes: '' })
  const [feeling, setFeeling] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const n = (v: string) => (v.trim() ? Number(v.replace(',', '.')) : null)

  async function save() {
    const k = kind === 'Otro' ? other.trim() || 'Otro' : kind
    if (!kind) return toast('Elige el tipo de actividad')
    const dur = n(f.duration)
    if (!dur || dur <= 0) return toast('Indica la duración en minutos')
    setBusy(true)
    try {
      await must(supabase.from('activities').insert({
        athlete_id: athleteId, date: f.date, kind: k, duration_min: Math.round(dur), intensity: f.intensity,
        distance_km: WITH_DISTANCE.includes(kind) ? n(f.distance) : null, calories: n(f.calories), avg_hr: n(f.hr), feeling, notes: f.notes.trim() || null,
      }))
      window.dispatchEvent(new Event('actividad-guardada'))
      toast('Actividad registrada'); onClose()
    } catch { toast('No se pudo guardar. Inténtalo de nuevo.') } finally { setBusy(false) }
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal sheet stack" role="dialog" aria-label="Registrar actividad" onClick={(e) => e.stopPropagation()} style={{ ['--gap' as string]: '16px' }}>
        <div className="row between">
          <h2 className="display" style={{ fontSize: 22 }}>Registrar actividad</h2>
          <button className="avatar press" style={{ width: 36, height: 36, background: 'var(--line-2)', color: 'var(--ink)' }} onClick={onClose} aria-label="Cerrar"><Icon name="x" size={18} /></button>
        </div>

        <div className="field"><span className="label">Tipo de actividad</span>
          <div className="grid" style={{ ['--cols' as string]: 5, gap: 6 }}>
            {ACTIVITY_TYPES.map(([k, e]) => (
              <button key={k} className="press stack" aria-pressed={kind === k} onClick={() => setKind(k)}
                style={{ ['--gap' as string]: '2px', alignItems: 'center', padding: '8px 2px', borderRadius: 14, border: '1.5px solid', borderColor: kind === k ? 'var(--blue)' : 'var(--line)', background: kind === k ? 'var(--blue-soft)' : '#fff' }}>
                <span style={{ fontSize: 22 }}>{e}</span><span style={{ fontSize: 10, fontWeight: 600, lineHeight: 1.1, textAlign: 'center' }}>{k}</span>
              </button>
            ))}
          </div>
          {kind === 'Otro' && <input className="input pop" placeholder="¿Qué actividad?" value={other} onChange={(e) => setOther(e.target.value)} />}
        </div>

        <div className="grid">
          <div className="field"><label htmlFor="ac-d">Fecha</label><input id="ac-d" type="date" className="input" value={f.date} max={iso(new Date())} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
          <div className="field"><label htmlFor="ac-t">Duración (min)</label><input id="ac-t" className="input" inputMode="numeric" placeholder="45" value={f.duration} onChange={(e) => setF({ ...f, duration: e.target.value })} /></div>
        </div>
        <div className="row wrap" style={{ ['--gap' as string]: '6px', marginTop: -8 }}>
          {[15, 30, 45, 60, 90].map((m) => <button key={m} className="chip" style={{ padding: '6px 12px' }} aria-pressed={f.duration === String(m)} onClick={() => setF({ ...f, duration: String(m) })}>{m} min</button>)}
        </div>

        <div className="field"><span className="label">Intensidad</span>
          <div className="seg" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)' }}>
            {(['suave', 'moderada', 'intensa'] as const).map((i) => <button key={i} aria-pressed={f.intensity === i} onClick={() => setF({ ...f, intensity: i })}>{i[0]!.toUpperCase() + i.slice(1)}</button>)}
          </div>
        </div>

        <div className="grid" style={{ ['--cols' as string]: WITH_DISTANCE.includes(kind) ? 3 : 2 }}>
          {WITH_DISTANCE.includes(kind) && <div className="field pop"><label htmlFor="ac-km">Distancia (km)</label><input id="ac-km" className="input" inputMode="decimal" value={f.distance} onChange={(e) => setF({ ...f, distance: e.target.value })} /></div>}
          <div className="field"><label htmlFor="ac-kc">Calorías</label><input id="ac-kc" className="input" inputMode="numeric" placeholder="Opcional" value={f.calories} onChange={(e) => setF({ ...f, calories: e.target.value })} /></div>
          <div className="field"><label htmlFor="ac-hr">Pulso medio</label><input id="ac-hr" className="input" inputMode="numeric" placeholder="Opcional" value={f.hr} onChange={(e) => setF({ ...f, hr: e.target.value })} /></div>
        </div>

        <div className="field"><span className="label">¿Cómo te has sentido?</span>
          <div className="row between">
            {FEEL.map((e, i) => (
              <button key={i} className="press" aria-pressed={feeling === i + 1} aria-label={`Sensación ${i + 1} de 5`} onClick={() => setFeeling(feeling === i + 1 ? null : i + 1)}
                style={{ width: 52, height: 52, borderRadius: 16, fontSize: 24, background: feeling === i + 1 ? 'var(--blue-soft)' : 'var(--bg)', border: '1.5px solid', borderColor: feeling === i + 1 ? 'var(--blue)' : 'transparent' }}>{e}</button>
            ))}
          </div>
        </div>

        <div className="field"><label htmlFor="ac-n">Notas</label><textarea id="ac-n" className="input" rows={2} placeholder="Ruta, ritmo, molestias…" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>

        <button className="btn block" onClick={save} disabled={busy}>{busy ? 'Guardando…' : 'Guardar actividad'}</button>
      </div>
    </div>
  )
}
