import { useState } from 'react'
import { must, supabase } from '../lib/supabase'
import { iso } from '../lib/format'
import { Icon } from '../ui/Icon'
import { useToast } from '../ui/Toast'

export const ACTIVITY_TYPES = ['Cardio', 'Deporte', 'Clase dirigida', 'Movilidad / Yoga', 'Otro'] as const
const HINT: Record<string, string> = { Cardio: 'Correr, bici, caminar, senderismo, natación…', Deporte: 'Pádel, tenis, fútbol…' }

/** Color de la sensación: 1 rojo → 10 verde, con degradado. */
export const feelColor = (n: number) => `hsl(${Math.round(((n - 1) / 9) * 125)}, 72%, 45%)`

/** Ventana "Registrar actividad". Se guarda en el día de hoy o en el día elegido en la agenda. */
export default function ActivitySheet({ athleteId, date, onClose }: { athleteId: string; date?: string; onClose: () => void }) {
  const toast = useToast()
  const [kind, setKind] = useState('')
  const [other, setOther] = useState('')
  const [duration, setDuration] = useState('')
  const [feeling, setFeeling] = useState<number | null>(null)
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const day = date ?? iso(new Date())

  async function save() {
    if (!kind) return toast('Elige el tipo de actividad')
    const dur = Number(duration.replace(',', '.'))
    if (!dur || dur <= 0) return toast('Indica la duración en minutos')
    setBusy(true)
    try {
      await must(supabase.from('activities').insert({
        athlete_id: athleteId, date: day, kind: kind === 'Otro' ? other.trim() || 'Otro' : kind,
        duration_min: Math.round(dur), feeling, notes: notes.trim() || null,
      }))
      window.dispatchEvent(new Event('actividad-guardada'))
      toast('Actividad registrada'); onClose()
    } catch { toast('No se pudo guardar. Inténtalo de nuevo.') } finally { setBusy(false) }
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal sheet stack" role="dialog" aria-label="Registrar actividad" onClick={(e) => e.stopPropagation()} style={{ ['--gap' as string]: '18px' }}>
        <div className="row between">
          <h2 className="display" style={{ fontSize: 22 }}>Registrar actividad</h2>
          <button className="avatar press" style={{ width: 36, height: 36, background: 'var(--line-2)', color: 'var(--ink)' }} onClick={onClose} aria-label="Cerrar"><Icon name="x" size={18} /></button>
        </div>

        <div className="field"><span className="label">Tipo de actividad</span>
          <div className="row wrap" style={{ ['--gap' as string]: '8px' }}>
            {ACTIVITY_TYPES.map((k) => <button key={k} className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{k}</button>)}
          </div>
          {HINT[kind] && <span className="small mute pop">{HINT[kind]}</span>}
          {kind === 'Otro' && <input className="input pop" style={{ textAlign: "center" }} placeholder="¿Qué actividad?" value={other} onChange={(e) => setOther(e.target.value)} />}
        </div>

        <div className="field"><label htmlFor="ac-t">Duración (minutos)</label>
          <input id="ac-t" className="input" inputMode="numeric" placeholder="Ej.: 45" value={duration} onChange={(e) => setDuration(e.target.value)} />
          <div className="row wrap" style={{ ['--gap' as string]: '6px' }}>
            {[15, 30, 45, 60, 90].map((m) => <button key={m} className="chip" style={{ padding: '6px 12px' }} aria-pressed={duration === String(m)} onClick={() => setDuration(String(m))}>{m}</button>)}
          </div>
        </div>

        <div className="field"><span className="label">¿Cómo te has sentido? (1 a 10)</span>
          <div className="grid" style={{ ['--cols' as string]: 10, gap: 4 }}>
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => {
              const on = feeling === n, c = feelColor(n)
              return (
                <button key={n} className="press" aria-pressed={on} aria-label={`${n} de 10`} onClick={() => setFeeling(on ? null : n)}
                  style={{ height: 44, borderRadius: 12, fontWeight: 700, fontSize: 15, color: on ? '#fff' : c, background: on ? c : `color-mix(in srgb, ${c} 14%, white)`, border: `1.5px solid ${on ? c : 'transparent'}`, transform: on ? 'scale(1.08)' : 'none', transition: 'all .2s var(--ease)' }}>{n}</button>
              )
            })}
          </div>
        </div>

        <div className="field"><label htmlFor="ac-n">Notas (opcional)</label><textarea id="ac-n" className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>

        <button className="btn block" style={{ height: 54, fontSize: 16 }} onClick={save} disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
      </div>
    </div>
  )
}
